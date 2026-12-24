// The same rules, codes and paths as the engine's src/engine/graph_check.cpp. Change both together.
import { isOutputPort, lookUp, streamKind, type Catalog, type PortKind, type SettingSpec } from './catalog.ts';
import {
  modSources,
  type Edge,
  type Graph,
  type GraphNode,
  type Problem,
  type Scope,
  type SettingValue,
} from './graph.ts';

export const maxGraphNodes = 4096;
const maxSubgraphDepth = 4;

// The feedback loop runs in 32-sample steps. The lowest supported sample rate makes 32 samples last
// longest, so a delay that is long enough there is long enough everywhere.
const feedbackStepSamples = 32;
const lowestSampleRate = 44100;

/** Checks ports, loops, subgraphs and streams. Every field of the graph has to be valid already. */
export function checkConnections(graph: Graph, catalog: Catalog): Problem[] {
  const problems: Problem[] = [];
  const fail = (code: string, path: string, message: string) => void problems.push({ code, path, message });
  const subgraphs = graph.subgraphs ?? [];
  const scopes: { scope: Scope; path: string; inSubgraph: boolean }[] = [
    { scope: graph.graph, path: 'graph', inSubgraph: false },
    ...subgraphs.map((scope, index) => ({ scope, path: `subgraphs[${index}]`, inSubgraph: true })),
  ];

  for (const { scope, path, inSubgraph } of scopes) checkScope(scope, path, inSubgraph);
  checkNesting();
  checkVoices();
  checkModulation();
  for (const { scope, path } of scopes) checkFeedback(scope, path);
  checkStreams();
  return problems;

  // ---- Ports and cycles

  function findPortKind(
    nodes: Map<string, GraphNode>,
    end: string,
    isInput: boolean,
    inSubgraph: boolean,
  ): PortKind | undefined {
    const [id, port] = splitEnd(end);
    if (inSubgraph && id === 'sub_in' && !isInput)
      return port === 'out' ? 'audio' : port === 'midiOut' ? 'midi' : undefined;
    if (inSubgraph && id === 'sub_out' && isInput) return port === 'in' ? 'audio' : undefined;

    const node = nodes.get(id);
    if (!node) return undefined;
    const block = catalog.blocks[node.type]!;
    const kind = lookUp(block.ports, port);
    if (kind === undefined || isOutputPort(port) === isInput) return undefined;

    const minCount = lookUp(block.portMinCounts, port);
    if (minCount !== undefined && block.countSetting !== undefined) {
      const count = findConst(node, block.countSetting) ?? block.settings[block.countSetting]!.default;
      if (minCount > Number(count)) return undefined;
    }
    // A bus node only has the port that matches its bus.
    if (node.type === 'busIn' || node.type === 'busOut') {
      const direction = node.type === 'busIn' ? 'in' : 'out';
      const bus = graph.buses.find((item) => item.direction === direction && item.id === findConst(node, 'bus'));
      if (bus?.kind !== kind) return undefined;
    }
    return kind;
  }

  function checkScope({ nodes, edges }: Scope, path: string, inSubgraph: boolean): void {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    edges.forEach((edge, index) => {
      const at = `${path}.edges[${index}]`;
      const from = findPortKind(byId, edge.from, false, inSubgraph);
      const to = findPortKind(byId, edge.to, true, inSubgraph);
      if (!from) fail('E_PORT', `${at}.from`, `No such output: ${edge.from}`);
      if (!to) fail('E_PORT', `${at}.to`, `No such input: ${edge.to}`);
      if (from && to && from !== to) fail('E_PORT', at, 'Audio and MIDI ports cannot be connected');
      // Sources run before the MIDI blocks, so they would never hear them.
      const sender = byId.get(splitEnd(edge.from)[0]);
      const target = byId.get(splitEnd(edge.to)[0]);
      if (from === 'midi' && to === 'midi' && sender && target && isMidiBlock(sender) && isModSource(target))
        fail('E_PORT', at, 'Modulation sources only take MIDI from an input');
    });
    if (hasCycle(nodes, edges)) fail('E_CYCLE', `${path}.edges`, 'Loops are only possible with a feedback node');
  }

  // ---- Subgraphs

  function checkNesting(): void {
    // `nodes` counts every nested subgraph as if it were copied into place.
    const known = new Map<string, { depth: number; nodes: number }>();
    const open = new Set<string>();
    let isRecursive = false;

    const measure = (nodes: GraphNode[], path: string) => {
      const total = { depth: 0, nodes: nodes.length };
      nodes.forEach((node, index) => {
        if (!usesSubgraph(node)) return;
        const id = String(findConst(node, 'subgraph'));
        const found = subgraphs.findIndex((subgraph) => subgraph.id === id);
        if (found < 0)
          return fail('E_PARAM_REF', `${path}.nodes[${index}].settings.subgraph`, `No such subgraph: ${id}`);
        if (open.has(id)) {
          isRecursive = true;
          return;
        }
        let size = known.get(id);
        if (!size) {
          open.add(id);
          const inner = measure(subgraphs[found]!.nodes, `subgraphs[${found}]`);
          open.delete(id);
          size = { depth: inner.depth + 1, nodes: inner.nodes };
          known.set(id, size);
        }
        total.depth = Math.max(total.depth, size.depth);
        total.nodes += size.nodes;
      });
      return total;
    };

    const top = measure(graph.graph.nodes, 'graph');
    // Subgraphs that nothing reaches still have to be valid.
    let deepest = top.depth;
    subgraphs.forEach(({ id, nodes }, index) => {
      if (known.has(id)) return;
      open.add(id);
      const size = measure(nodes, `subgraphs[${index}]`);
      open.delete(id);
      known.set(id, { depth: size.depth + 1, nodes: size.nodes });
      deepest = Math.max(deepest, size.depth + 1);
    });

    if (isRecursive) fail('E_NESTING', 'subgraphs', 'A subgraph contains itself');
    else if (deepest > maxSubgraphDepth) fail('E_NESTING', 'subgraphs', 'Subgraphs are nested more than 4 deep');
    if (top.nodes > maxGraphNodes)
      fail('E_SCHEMA', 'graph', 'More than 4096 nodes once every subgraph is copied into place');
  }

  // ---- Voices

  // Whether the block changes the MIDI of the whole plugin.
  function isMidiBlock({ type }: GraphNode): boolean {
    return type !== 'busIn' && lookUp(catalog.blocks[type]!.ports, 'midiOut') !== undefined;
  }

  function isModSource({ type }: GraphNode): boolean {
    return catalog.blocks[type]!.modSource !== undefined;
  }

  // Adds the subgraphs that the nodes run, at any depth. Those of voices nodes only count when asked for.
  function collectSubgraphs(nodes: GraphNode[], ofVoices: boolean, found = new Set<string>()): Set<string> {
    for (const node of nodes) {
      if (!usesSubgraph(node) || (node.type === 'voices') !== ofVoices) continue;
      const subgraph = subgraphs.find(({ id }) => id === findConst(node, 'subgraph'));
      if (!subgraph || found.has(subgraph.id)) continue;
      found.add(subgraph.id);
      collectSubgraphs(subgraph.nodes, false, found);
    }
    return found;
  }

  function checkVoices(): void {
    const inside = collectSubgraphs(graph.graph.nodes, true);
    const outside = collectSubgraphs(graph.graph.nodes, false);

    const check = (nodes: GraphNode[], path: string, isTop: boolean, isOutside: boolean, isInside: boolean) =>
      nodes.forEach((node, index) => {
        const at = `${path}.nodes[${index}]`;
        if (isOutside && needsVoice(node)) fail('E_VOICES', at, `${node.type} only works inside voices`);
        if (isInside && isMidiBlock(node)) fail('E_VOICES', at, `${node.type} cannot be inside voices`);
        if (node.type !== 'voices') return;
        if (!isTop) fail('E_VOICES', at, 'voices cannot be inside a subgraph');
        else if (graph.plugin.kind !== 'instrument') fail('E_VOICES', at, 'Only an instrument can have voices');
        const number = (name: string) =>
          Number(findConst(node, name) ?? catalog.blocks['voices']!.settings[name]!.default);
        if (number('unison') > number('count'))
          fail('E_RANGE', `${at}.settings.unison`, 'Must not be larger than count');
      });
    check(graph.graph.nodes, 'graph', true, true, false);
    subgraphs.forEach(({ id, nodes }, index) =>
      check(nodes, `subgraphs[${index}]`, false, outside.has(id), inside.has(id)),
    );

    // The screen could not tell the voices apart.
    (graph.streams ?? []).forEach((stream, index) => {
      if (subgraphs.some(({ id, nodes }) => inside.has(id) && nodes.some((node) => node.id === stream.node)))
        fail('E_VOICES', `streams[${index}].node`, 'Nodes inside voices cannot have a stream');
    });
  }

  // ---- Modulation

  // The sources that a subgraph takes from the graphs around it.
  function outerSources(id: string, known: Map<string, Set<string>>): Set<string> {
    const done = known.get(id);
    if (done) return done;
    const names = new Set<string>();
    known.set(id, names); // A subgraph inside itself is reported elsewhere.
    const nodes = subgraphs.find((subgraph) => subgraph.id === id)?.nodes ?? [];
    for (const node of nodes) {
      for (const setting of Object.values(node.settings))
        for (const { source } of modSources(setting)) names.add(source);
      if (usesSubgraph(node)) for (const name of outerSources(String(findConst(node, 'subgraph')), known)) names.add(name);
    }
    for (const node of nodes) names.delete(node.id);
    return names;
  }

  function checkModulation(): void {
    // For every scope its nodes, and the scopes that hold a copy of it.
    const isSource = scopes.map(
      ({ scope }) => new Map(scope.nodes.map(({ id, type }) => [id, catalog.blocks[type]!.modSource !== undefined])),
    );
    const users = scopes.map(() => new Set<number>());
    scopes.forEach(({ scope }, index) => {
      for (const node of scope.nodes) {
        if (!usesSubgraph(node)) continue;
        const found = subgraphs.findIndex(({ id }) => id === findConst(node, 'subgraph'));
        if (found >= 0) users[found + 1]!.add(index); // The top-level graph comes first.
      }
    });
    // Whether every copy of the scope finds the source in itself or around it.
    const isInReach = (from: number, id: string): boolean => {
      const seen = new Set([from]);
      for (const scope of seen) {
        const found = isSource[scope]!.get(id);
        if (found === true) continue;
        if (found === false || users[scope]!.size === 0) return false;
        for (const user of users[scope]!) seen.add(user);
      }
      return true;
    };

    const known = new Map<string, Set<string>>();
    scopes.forEach(({ scope: { nodes, edges }, path }, scope) => {
      const links = [...edges];
      nodes.forEach((node, index) => {
        const link = (source: string) => links.push({ from: `${source}:`, to: `${node.id}:` });
        for (const [name, setting] of Object.entries(node.settings)) {
          const sources = modSources(setting);
          sources.forEach(({ source }, position) => {
            link(source);
            if (isInReach(scope, source)) return;
            const at = `${path}.nodes[${index}].settings.${name}.mod`;
            fail(
              'E_PARAM_REF',
              sources.length > 1 ? `${at}[${position}].source` : at,
              `No such modulation source in this graph or around it: ${source}`,
            );
          });
        }
        if (usesSubgraph(node)) outerSources(String(findConst(node, 'subgraph')), known).forEach(link);
      });
      if (links.length > edges.length && !hasCycle(nodes, edges) && hasCycle(nodes, links))
        fail('E_MOD_CYCLE', path, 'A modulation source depends on what it modulates');
    });
  }

  // The furthest the sources can move the setting, as a share of its range.
  function largestAmount(setting: SettingValue): number {
    let sum = 0;
    for (const { amount } of modSources(setting)) {
      if (typeof amount === 'number') {
        sum += Math.abs(amount);
        continue;
      }
      const parameter = graph.parameters.find(({ id }) => id === amount.param);
      if (parameter && 'min' in parameter)
        sum += Math.min(Math.max(Math.abs(parameter.min), Math.abs(parameter.max)), 1);
    }
    return sum;
  }

  // ---- Feedback

  // The shortest delay the setting can take, in samples at the lowest sample rate.
  function shortestDelay(node: GraphNode, name: string): number {
    const spec = catalog.blocks[node.type]!.settings[name]!;
    const setting = lookUp(node.settings, name);
    const smallest = (source: SettingValue): number => {
      if ('const' in source) return Number(source.const);
      const parameter = 'param' in source && graph.parameters.find(({ id }) => id === source.param);
      // Beats have no lower limit.
      if (!parameter || !('min' in parameter)) return spec.min ?? 0;
      // The engine clamps parameters to the setting's range.
      return Math.max(parameter.unit === 's' ? parameter.min * 1000 : parameter.min, spec.min ?? 0);
    };
    let value = Number(spec.default);
    if (setting) {
      // Even 1/64t lasts longer than one step at any tempo a host offers.
      if ('beats' in setting) return feedbackStepSamples;
      value =
        'mod' in setting
          ? fromShare(spec, toShare(spec, smallest(setting.base)) - largestAmount(setting))
          : smallest(setting);
    }
    return spec.unit === 'samples' ? value : (value * lowestSampleRate) / 1000;
  }

  function delaysOneStep(node: GraphNode): boolean {
    const names = lookUp({ delay: ['time', 'timeRight'], comb: ['delay'], delaySamples: ['samples'] }, node.type);
    return names !== undefined && names.every((name) => shortestDelay(node, name) >= feedbackStepSamples);
  }

  // True when the subgraph has a long enough delay and no path from sub_in to sub_out avoids one.
  function guaranteesDelay({ nodes, edges }: Scope): boolean {
    const delays = new Set(nodes.filter(delaysOneStep).map(({ id }) => id));
    if (delays.size === 0) return false;
    const targets = targetsByNode(edges);
    const seen = new Set(['sub_in']);
    for (const id of seen) {
      if (id === 'sub_out') return false;
      for (const target of targets.get(id) ?? []) if (!delays.has(target)) seen.add(target);
    }
    return true;
  }

  function checkFeedback({ nodes }: Scope, path: string): void {
    nodes.forEach((node, index) => {
      if (node.type !== 'feedback') return;
      const subgraph = subgraphs.find(({ id }) => id === findConst(node, 'subgraph'));
      if (subgraph && !guaranteesDelay(subgraph))
        fail(
          'E_FEEDBACK_DELAY',
          `${path}.nodes[${index}]`,
          'Every path through a feedback subgraph needs a delay of at least 32 samples',
        );
    });
  }

  // ---- Streams

  function checkStreams(): void {
    const nodes = new Map(scopes.flatMap(({ scope }) => scope.nodes).map((node) => [node.id, node]));
    (graph.streams ?? []).forEach((stream, index) => {
      const at = `streams[${index}]`;
      const node = nodes.get(stream.node);
      if (!node) return fail('E_PARAM_REF', `${at}.node`, `No such node: ${stream.node}`);
      const block = catalog.blocks[node.type]!;
      // Meters and correlation can send their value as a source too.
      const isValue = stream.kind === 'modValue' && block.modSource !== undefined;
      if (!isValue && streamKind(node.type, block) !== stream.kind)
        return fail('E_SCHEMA', `${at}.kind`, `${node.type} does not produce this kind of stream`);
      if (stream.kind !== 'spectrum') return;
      // A parameter may pick the size, and then the default counts.
      const size = String(findConst(node, 'fftSize') ?? catalog.blocks[node.type]!.settings['fftSize']!.default);
      if (String(stream.size) !== size)
        fail('E_SCHEMA', `${at}.size`, `Must equal the analyzer's fftSize, ${size}`);
    });
  }
}

export function splitEnd(end: string): [node: string, port: string] {
  const colon = end.indexOf(':');
  return [end.slice(0, colon), end.slice(colon + 1)];
}

function findConst(node: GraphNode, name: string) {
  const setting = lookUp(node.settings, name);
  return setting && 'const' in setting ? setting.const : undefined;
}

function usesSubgraph({ type }: GraphNode): boolean {
  return type === 'oversample' || type === 'feedback' || type === 'voices';
}

// Whether the block needs the note of a voice.
function needsVoice({ type }: GraphNode): boolean {
  return ['voice', 'oscillator', 'wavetable', 'fm', 'sampler'].includes(type);
}

// Where a value lies in the setting's range, from 0 to 1 on its scale.
function toShare({ min = 0, max = 1, scale }: SettingSpec, value: number): number {
  const inside = Math.min(Math.max(value, min), max);
  return scale?.kind === 'log' ? Math.log(inside / min) / Math.log(max / min) : (inside - min) / (max - min);
}

function fromShare({ min = 0, max = 1, scale }: SettingSpec, share: number): number {
  if (share <= 0) return min;
  if (share >= 1) return max;
  return scale?.kind === 'log' ? min * (max / min) ** share : min + (max - min) * share;
}

function targetsByNode(edges: Edge[]): Map<string, string[]> {
  const targets = new Map<string, string[]>();
  for (const { from, to } of edges) {
    const [id] = splitEnd(from);
    const list = targets.get(id) ?? [];
    list.push(splitEnd(to)[0]);
    targets.set(id, list);
  }
  return targets;
}

// Removes nodes without unprocessed inputs until none are left. A loop never runs out of inputs.
function hasCycle(nodes: GraphNode[], edges: Edge[]): boolean {
  const inputs = new Map(nodes.map(({ id }) => [id, 0]));
  const inside = edges.filter(({ from, to }) => inputs.has(splitEnd(from)[0]) && inputs.has(splitEnd(to)[0]));
  const targets = targetsByNode(inside);
  for (const { to } of inside) inputs.set(splitEnd(to)[0], inputs.get(splitEnd(to)[0])! + 1);
  const ready = [...inputs].filter(([, count]) => count === 0).map(([id]) => id);
  let done = 0;
  for (let id = ready.pop(); id !== undefined; id = ready.pop()) {
    ++done;
    for (const target of targets.get(id) ?? []) {
      const left = inputs.get(target)! - 1;
      inputs.set(target, left);
      if (left === 0) ready.push(target);
    }
  }
  return done !== nodes.length;
}
