import type {
  BlockNode,
  BranchNode,
  BusDeclaration,
  NestedNode,
  Node,
  ParameterDeclaration,
  PluginDeclaration,
  SettingInput,
  SettingInputs,
} from '../../core/index.ts';
import { isAnalysisBlock, lookUp, streamKind, type Catalog, type SettingSpec } from './catalog.ts';
import { checkGraph, makeAuType } from './check.ts';
import { splitEnd } from './connections.ts';
import {
  modSources,
  type Bus,
  type Graph,
  type GraphNode,
  type ModSource,
  type Parameter,
  type ParameterScale,
  type PluginInfo,
  type Problem,
  type Scope,
  type SettingValue,
  type Stream,
} from './graph.ts';
import { makeClassId, makePluginCode } from './identifiers.ts';
import { assignHostIds, type Lock } from './lock.ts';

export interface CompileResult {
  graph: Graph;
  /** The lock file for the next build. Only to be written when there are no problems. */
  lock: Lock;
  /** The graph must not be used when there are any. */
  problems: Problem[];
  warnings: string[];
  /** The part of the declaration that a place in the graph, such as `graph.nodes[2]`, was made from. */
  sources: Map<string, object>;
}

type FlatNode = BlockNode | BranchNode | NestedNode;

/** Where modulation sources go: the top-level graph, or the outermost scope of a voice. */
interface Home {
  readonly scope: Scope;
  /** The ids of nodes that are placed, or that a setting names as its source. */
  readonly ids: Map<Node, string>;
  readonly placed: Set<Node>;
}

const makeHome = (scope: Scope): Home => ({ scope, ids: new Map(), placed: new Set() });

// From this ratio of max to min on, a linear frequency control is hard to use.
const wideFrequencyRange = 10;

/** Turns a plugin declaration into the graph that the engine runs. The first build has no lock. */
export function compile(
  declaration: PluginDeclaration,
  catalog: Catalog,
  sdkVersion: string,
  lock?: Lock,
): CompileResult {
  return new Compiler(declaration, catalog, lock).run(sdkVersion);
}

class Compiler {
  private readonly problems: Problem[] = [];
  private readonly warnings: string[] = [];
  private readonly buses: Bus[];
  private readonly top: Scope = { nodes: [], edges: [] };
  private readonly subgraphs: Graph['subgraphs'] = [];
  private readonly streams: Stream[] = [];
  private readonly counts = new Map<string, number>();
  private readonly numberedIds = new Set<string>();
  private readonly topHome = makeHome(this.top);
  private home = this.topHome;
  /** Nodes that are used outside voices, or shared by them. */
  private readonly outside = new Set<Node>();
  private readonly inVoices = new Set<Node>();
  /** Nodes that send data to the screen, or whose subgraph does. */
  private readonly observed = new Set<string>();
  private readonly declared = new Map<GraphNode, FlatNode>();
  private readonly declaration: PluginDeclaration;
  private readonly catalog: Catalog;
  private readonly lock: Lock | undefined;

  constructor(declaration: PluginDeclaration, catalog: Catalog, lock: Lock | undefined) {
    this.declaration = declaration;
    this.catalog = catalog;
    this.lock = lock;
    this.buses = makeBuses(declaration.buses ?? defaultBuses(declaration.kind));
  }

  run(sdkVersion: string): CompileResult {
    const { declaration, buses, lock } = this;
    const { id, name, vendor, version, kind, ui } = declaration;
    const scope = this.makeTopScope();
    const subgraphs = this.usedSubgraphs(scope);
    const nodes = [scope, ...subgraphs].flatMap((item) => item.nodes);
    const nodeIds = new Set(nodes.map((node) => node.id));
    for (const nodeId of this.numberedIds)
      if (nodeIds.has(nodeId))
        this.warnings.push(`Node ${nodeId} has no id of its own, so its id changes when blocks are added before it`);

    const parameterIds = Object.keys(declaration.parameters).filter((parameterId) => parameterId !== 'bypass');
    if (kind === 'effect') parameterIds.unshift('bypass');
    const migrations = declaration.migrations ?? [];
    const { hostIds, problems } = assignHostIds(parameterIds, migrations, lock?.parameters ?? {});
    this.problems.push(...problems);
    const formats = this.makeFormats();

    const graph: Graph = {
      irVersion: '1.0',
      plugin: {
        id,
        name,
        vendor,
        version,
        kind,
        sdkVersion,
        formats,
        ui: ui
          ? {
              width: ui.width,
              height: ui.height,
              resizable: ui.resizable ?? true,
              aspectRatio: ui.aspectRatio == null ? null : [ui.aspectRatio, 1],
            }
          : null,
      },
      buses,
      parameters: this.makeParameters(nodes, hostIds),
      graph: {
        ...scope,
        resources: Object.entries(declaration.resources ?? {}).map(([resourceId, resource]) => ({
          id: resourceId,
          kind: resource.kind,
          default: resource.default == null ? null : `resources/${resource.default}`,
          userSelectable: resource.userSelectable ?? true,
        })),
      },
      subgraphs,
      streams: this.streams.filter((stream) => nodeIds.has(stream.node)),
      migrations,
    };
    return {
      graph,
      lock: {
        formats,
        parameters: Object.fromEntries(hostIds),
        blocks: Object.fromEntries(nodes.map((node) => [node.id, node.version])),
      },
      problems: [...this.problems, ...checkGraph(graph, this.catalog)],
      warnings: this.warnings,
      sources: this.findSources(graph),
    };
  }

  private findSources(graph: Graph): Map<string, object> {
    const sources = new Map<string, object>();
    const byId = new Map<string, FlatNode>();
    const add = (path: string, source: object | undefined) => source && sources.set(path, source);
    const scopes = [{ path: 'graph', scope: graph.graph as Scope }];
    graph.subgraphs.forEach((scope, index) => scopes.push({ path: `subgraphs[${index}]`, scope }));

    for (const { path, scope } of scopes)
      scope.nodes.forEach((node, index) => {
        const source = this.declared.get(node);
        if (source) byId.set(node.id, source);
        add(`${path}.nodes[${index}]`, source);
      });
    for (const { path, scope } of scopes)
      scope.edges.forEach(({ from, to }, index) =>
        add(`${path}.edges[${index}]`, byId.get(splitEnd(to)[0]) ?? byId.get(splitEnd(from)[0])),
      );
    graph.subgraphs.forEach(({ id }, index) => add(`subgraphs[${index}]`, byId.get(id)));
    graph.streams.forEach(({ node }, index) => add(`streams[${index}]`, byId.get(node)));
    graph.parameters.forEach(({ id }, index) =>
      add(`parameters[${index}]`, lookUp(this.declaration.parameters, id)),
    );
    return sources;
  }

  // Hosts find a plugin by these, so the ones of the first build stay.
  private makeFormats(): PluginInfo['formats'] {
    const { id, kind, pluginCode, vendorCode } = this.declaration;
    const takesMidi = this.buses.some((bus) => bus.direction === 'in' && bus.kind === 'midi');
    const made: PluginInfo['formats'] = {
      clap: { id },
      vst3: { classId: makeClassId(id) },
      au: {
        type: makeAuType(kind, takesMidi),
        subtype: pluginCode ?? makePluginCode(id),
        manufacturer: vendorCode,
      },
    };
    const locked = this.lock?.formats;
    if (!locked) return made;
    if (locked.clap.id !== id) {
      this.fail('E_LOCK', 'plugin.id', `The lock file belongs to ${locked.clap.id}. Another plugin needs its own`);
      return made;
    }
    if (locked.au.type !== made.au.type) {
      const change = `from ${locked.au.type} to ${made.au.type}`;
      this.fail('E_LOCK', 'plugin.formats.au.type', `The Audio Unit type changed ${change}, so hosts would lose the plugin`);
      return made;
    }
    if (pluginCode !== undefined && pluginCode !== locked.au.subtype)
      this.warnings.push(`pluginCode ${pluginCode} is not used, because the lock file has ${locked.au.subtype}`);
    if (vendorCode !== locked.au.manufacturer)
      this.warnings.push(`vendorCode ${vendorCode} is not used, because the lock file has ${locked.au.manufacturer}`);
    return locked;
  }

  // ---- Parameters

  private makeParameters(nodes: GraphNode[], hostIds: Map<string, number>): Parameter[] {
    const changesLatency = new Set<string>();
    for (const node of nodes)
      for (const [name, setting] of Object.entries(node.settings))
        if ('param' in setting && this.findSetting(node.type, name)?.latency) changesLatency.add(setting.param);

    const parameters: Parameter[] = [];
    if (this.declaration.kind === 'effect')
      parameters.push({
        id: 'bypass',
        hostId: hostIds.get('bypass')!,
        type: 'bool',
        name: 'Bypass',
        group: null,
        default: false,
        automatable: true,
        flags: ['bypass'],
      });
    for (const [id, declared] of Object.entries(this.declaration.parameters)) {
      if (id === 'bypass') {
        this.fail('E_SCHEMA', 'parameters', 'The parameter id bypass is reserved for the bypass of the host');
        continue;
      }
      const parameter = makeParameter(id, hostIds.get(id)!, declared, changesLatency.has(id));
      if (
        parameter.type === 'float' &&
        parameter.unit === 'Hz' &&
        parameter.scale.kind === 'linear' &&
        parameter.max >= parameter.min * wideFrequencyRange
      )
        this.warnings.push(`Parameter ${id} covers a wide frequency range on a linear scale`);
      parameters.push(parameter);
    }
    return parameters;
  }

  // ---- Scopes

  private makeTopScope(): Scope {
    const scope = this.top;
    const makeBusNode = (bus: Bus): GraphNode => {
      const type = bus.direction === 'in' ? 'busIn' : 'busOut';
      const id = `${bus.direction === 'in' ? 'input' : 'output'}_${bus.id}`;
      return { id, type, version: this.pickVersion(id, type), bypass: null, settings: { bus: { const: bus.id } } };
    };
    for (const bus of this.buses) if (bus.direction === 'in') scope.nodes.push(makeBusNode(bus));

    const kind = this.mainKind();
    const [input, output] = [this.findMainBus('in', kind), this.findMainBus('out', kind)];
    this.findUses(this.declaration.processor, false);
    const sources = input ? [`input_${input.id}:${kind === 'midi' ? 'midiOut' : 'out'}`] : [];
    const results = this.place(this.declaration.processor, sources, scope, false);
    if (output) connect(scope, results, `output_${output.id}:${kind === 'midi' ? 'midiIn' : 'in'}`);

    for (const bus of this.buses) if (bus.direction === 'out') scope.nodes.push(makeBusNode(bus));
    this.removeUnused(scope);
    return scope;
  }

  // The processor of a MIDI plugin carries MIDI, that of every other plugin audio.
  private mainKind(): Bus['kind'] {
    return this.declaration.kind === 'midi' ? 'midi' : 'audio';
  }

  /** Notes which nodes are used inside and outside voices, with the sources of their settings. */
  private findUses(node: Node, inVoices: boolean): void {
    const seen = inVoices ? this.inVoices : this.outside;
    if (seen.has(node)) return;
    seen.add(node);
    const visitSetting = (input: SettingInput | undefined): void => {
      if (typeof input !== 'object' || !('ref' in input) || input.ref !== 'mod') return;
      this.findUses(input.source, inVoices);
      visitSetting(input.base);
    };
    if ('settings' in node) Object.values(node.settings).forEach(visitSetting);
    switch (node.kind) {
      case 'chain':
      case 'parallel':
        for (const item of node.nodes) this.findUses(item, inVoices);
        break;
      case 'block':
        visitSetting(node.bypass);
        if (node.sidechain) this.findUses(node.sidechain, inVoices);
        break;
      case 'branches':
        for (const branch of node.branches) this.findUses(branch, inVoices);
        break;
      case 'nested':
        this.findUses(node.inner, inVoices || node.type === 'voices');
        for (const source of node.shared ?? []) this.findUses(source, false);
        break;
    }
  }

  private homeOf(node: Node): Home {
    return this.outside.has(node) ? this.topHome : this.home;
  }

  private findMainBus(direction: Bus['direction'], kind: Bus['kind']): Bus | undefined {
    return this.buses.find((bus) => bus.direction === direction && bus.kind === kind && bus.main);
  }

  /** The modulation sources of a node and of the subgraph it runs. */
  private sourcesOf({ settings }: GraphNode): string[] {
    const own = Object.values(settings).flatMap((setting) => modSources(setting).map(({ source }) => source));
    const inner = this.findSubgraph(settings)?.nodes ?? [];
    return [...own, ...inner.flatMap((node) => this.sourcesOf(node))];
  }

  private findSubgraph(settings: GraphNode['settings']): Graph['subgraphs'][number] | undefined {
    const setting = lookUp(settings, 'subgraph');
    return setting && 'const' in setting ? this.subgraphs.find(({ id }) => id === setting.const) : undefined;
  }

  // Drops the nodes that neither reach an output, nor modulate a setting, nor send data to the screen.
  private removeUnused(scope: Scope): void {
    const sources = new Map(scope.nodes.map((node) => [node.id, this.sourcesOf(node)]));
    for (const { from, to } of scope.edges) {
      const [target] = splitEnd(to);
      sources.set(target, [...(sources.get(target) ?? []), splitEnd(from)[0]]);
    }
    const isBus = ({ type }: GraphNode) => type === 'busIn' || type === 'busOut';
    const kept = new Set(['sub_out']);
    for (const node of scope.nodes) if (isBus(node) || this.observed.has(node.id)) kept.add(node.id);
    for (const id of kept) for (const source of sources.get(id) ?? []) kept.add(source);

    for (const { id } of scope.nodes)
      if (!kept.has(id)) this.warnings.push(`Node ${id} was removed because nothing uses its output`);
    scope.nodes = scope.nodes.filter(({ id }) => kept.has(id));
    scope.edges = scope.edges.filter(({ to }) => kept.has(splitEnd(to)[0]));
  }

  // Leaves out the subgraphs of removed nodes.
  private usedSubgraphs(top: Scope): Graph['subgraphs'] {
    const used = new Set<string>();
    const visit = ({ nodes }: Scope) => {
      for (const { settings } of nodes) {
        const subgraph = this.findSubgraph(settings);
        if (!subgraph || used.has(subgraph.id)) continue;
        used.add(subgraph.id);
        visit(subgraph);
      }
    };
    visit(top);
    return this.subgraphs.filter(({ id }) => used.has(id));
  }

  // ---- Nodes

  /** Adds a node that is fed by `sources` and returns the ports that carry its result. */
  private place(node: Node, sources: string[], scope: Scope, inSubgraph: boolean): string[] {
    switch (node.kind) {
      case 'chain':
        return node.nodes.reduce((ends, item) => this.place(item, ends, scope, inSubgraph), sources);
      case 'parallel':
        return node.nodes.flatMap((item) => this.place(item, sources, scope, inSubgraph));
      case 'sidechain':
        return this.placeSidechain(inSubgraph);
      case 'output':
        return this.placeOutput(node.bus, sources, scope, inSubgraph);
      case 'block':
        return this.placeBlock(node, sources, scope, inSubgraph);
      case 'branches':
        return this.placeBranches(node, sources, scope, inSubgraph);
      case 'nested':
        return this.placeNested(node, sources, scope);
    }
  }

  private placeSidechain(inSubgraph: boolean): string[] {
    if (inSubgraph)
      this.fail('E_BUS', 'subgraphs', 'sidechain() cannot be used inside feedback(), oversample() or voices()');
    else if (!this.buses.some((bus) => bus.direction === 'in' && bus.id === 'sidechain'))
      this.fail('E_BUS', 'buses', 'sidechain() needs an input bus with the id sidechain');
    else return ['input_sidechain:out'];
    return [];
  }

  private placeOutput(id: string, sources: string[], scope: Scope, inSubgraph: boolean): string[] {
    const bus = this.buses.find((item) => item.direction === 'out' && item.id === id);
    if (inSubgraph)
      this.fail('E_BUS', 'subgraphs', 'output() cannot be used inside feedback(), oversample() or voices()');
    else if (!bus) this.fail('E_BUS', 'buses', `output() needs an output bus with the id ${id}`);
    else if (bus === this.findMainBus('out', this.mainKind()))
      this.fail('E_BUS', 'buses', `${id} is the main output bus, which gets the result of the processor anyway`);
    else connect(scope, sources, `output_${id}:${bus.kind === 'midi' ? 'midiIn' : 'in'}`);
    return [];
  }

  /** Feeds a node by the ports it has. Without MIDI before it, a node hears the plugin's input or its voice. */
  private connectInput(type: string, id: string, sources: string[], scope: Scope): void {
    const block = lookUp(this.catalog.blocks, type);
    if (block && Object.hasOwn(block.ports, 'midiIn')) {
      const midi = sources.filter((source) => splitEnd(source)[1] === 'midiOut');
      connect(scope, midi.length > 0 ? midi : this.findMidi(type, scope), `${id}:midiIn`);
    } else if (!block || Object.hasOwn(block.ports, 'in')) {
      connect(scope, sources, `${id}:in`);
    }
  }

  private findMidi(type: string, scope: Scope): string[] {
    if (scope !== this.top) return ['sub_in:midiOut'];
    const bus = this.findMainBus('in', 'midi');
    if (bus) return [`input_${bus.id}:midiOut`];
    this.fail('E_BUS', 'buses', `${type}() needs a MIDI input bus`);
    return [];
  }

  private placeBlock(node: BlockNode, sources: string[], scope: Scope, inSubgraph: boolean): string[] {
    const id = this.placeId(node);
    const sidechain = node.sidechain && this.place(node.sidechain, sources, scope, inSubgraph);
    this.addBlock(node, id, scope);
    this.connectInput(node.type, id, sources, scope);
    if (sidechain) connect(scope, sidechain, `${id}:sidechain`);
    const sendsMidi = Object.hasOwn(lookUp(this.catalog.blocks, node.type)?.ports ?? {}, 'midiOut');
    return [`${id}:${sendsMidi ? 'midiOut' : 'out'}`];
  }

  /**
   * Returns the id of a modulation source. Sources that hear no audio have no place in the connections, so they go
   * into the top-level graph, where every subgraph can use them, or into the voice when nothing outside uses them.
   * The others are placed by the declaration.
   */
  private useSource(node: Node): string {
    const id = this.findId(node);
    const { scope, placed } = this.homeOf(node);
    if (node.kind !== 'block' || placed.has(node)) return id;
    const block = lookUp(this.catalog.blocks, node.type);
    if (!block?.modSource || Object.hasOwn(block.ports, 'in')) return id;
    placed.add(node);
    this.addBlock(node, id, scope);
    if (Object.hasOwn(block.ports, 'midiIn')) connect(scope, this.findMidi(node.type, scope), `${id}:midiIn`);
    return id;
  }

  private addBlock(node: BlockNode, id: string, scope: Scope): void {
    const made = this.addNode(node, id, scope, node.settings);
    made.version = node.version ?? made.version;
    if (node.bypass !== undefined) made.bypass = this.makeSetting(node.bypass, undefined);
    this.addStream(node, made);
  }

  private placeBranches(node: BranchNode, sources: string[], scope: Scope, inSubgraph: boolean): string[] {
    const id = this.placeId(node);
    if (node.type === 'crossover') {
      this.addNode(node, id, scope, node.settings);
      connect(scope, sources, `${id}:in`);
      return node.branches.flatMap((branch, index) => this.place(branch, [`${id}:band${index}`], scope, inSubgraph));
    }
    const results = node.branches.map((branch) => this.place(branch, sources, scope, inSubgraph));
    this.addNode(node, id, scope, node.settings);
    if (node.type === 'mix') connect(scope, sources, `${id}:dry`);
    results.forEach((ends, index) => connect(scope, ends, `${id}:${node.type === 'mix' ? 'wet' : `in${index}`}`));
    return [`${id}:out`];
  }

  private placeNested(node: NestedNode, sources: string[], scope: Scope): string[] {
    const id = this.placeId(node);
    this.addNode(node, id, scope, node.settings).settings['subgraph'] = { const: id };
    this.connectInput(node.type, id, sources, scope);

    const inner = { id, nodes: [], edges: [] } as Graph['subgraphs'][number];
    this.subgraphs.push(inner);
    const isVoice = node.type === 'voices';
    const around = this.home;
    if (isVoice) this.home = makeHome(inner);
    // A voice has no audio input.
    connect(inner, this.place(node.inner, isVoice ? [] : ['sub_in:out'], inner, true), 'sub_out:in');
    this.home = around;
    this.removeUnused(inner);
    if (inner.nodes.some((item) => this.observed.has(item.id))) this.observed.add(id);
    return [`${id}:out`];
  }

  private addNode(source: FlatNode, id: string, scope: Scope, inputs: SettingInputs): GraphNode {
    const { type } = source;
    const settings: Record<string, SettingValue> = {};
    for (const [name, input] of Object.entries(inputs))
      if (input !== undefined) settings[name] = this.makeSetting(input, this.findSetting(type, name));
    const node: GraphNode = { id, type, version: this.pickVersion(id, type), bypass: null, settings };
    scope.nodes.push(node);
    this.declared.set(node, source);
    return node;
  }

  private addStream({ type, stream }: BlockNode, { id, settings }: GraphNode): void {
    const kind = streamKind(type, lookUp(this.catalog.blocks, type));
    if (!kind || (stream === undefined && !isAnalysisBlock(type))) return;
    this.observed.add(id);
    const made: Stream = { id: stream ?? id, node: id, kind };
    if (kind === 'spectrum') {
      const size = settings['fftSize'];
      made.size = Number(size && 'const' in size ? size.const : this.findSetting(type, 'fftSize')?.default);
    }
    this.streams.push(made);
  }

  private makeSetting(input: SettingInput, spec: SettingSpec | undefined): SettingValue {
    if (typeof input === 'string') return spec?.options?.includes(input) ? { const: input } : { param: input };
    if (typeof input !== 'object' || !('ref' in input)) return { const: input };
    switch (input.ref) {
      case 'param':
        return { param: input.id };
      case 'beats':
        return { beats: input.length };
      case 'resource':
        return { resource: input.id };
      case 'mod': {
        const { amount } = input;
        const base = this.makeSetting(input.base, spec);
        const added: ModSource = {
          source: this.useSource(input.source),
          amount: typeof amount === 'string' ? { param: amount } : amount,
        };
        if ('mod' in base) return { mod: [...modSources(base), added], base: base.base };
        return { mod: added.source, amount: added.amount, base };
      }
    }
  }

  private findId(node: Node): string {
    const { ids } = this.homeOf(node);
    let id = ids.get(node);
    if (id === undefined) {
      id = this.makeId('type' in node ? node : { id: undefined, type: node.kind });
      ids.set(node, id);
    }
    return id;
  }

  // A node that is placed again is another node with the same settings.
  private placeId(node: FlatNode): string {
    const { placed } = this.homeOf(node);
    if (placed.has(node)) return this.makeId(node);
    placed.add(node);
    return this.findId(node);
  }

  private makeId({ id, type }: { id?: string | undefined; type: string }): string {
    if (id !== undefined) {
      if (/^(input|output)/.test(id))
        this.fail('E_SCHEMA', 'graph.nodes', `Node ids that start with input or output are reserved: ${id}`);
      return id;
    }
    const count = (this.counts.get(type) ?? 0) + 1;
    this.counts.set(type, count);
    // The project's own blocks may have names that ids cannot start with.
    const made = `${/^(input|output)/.test(type) ? 'own_' : ''}${type}_${count}`;
    this.numberedIds.add(made);
    return made;
  }

  // New nodes get the newest version. The others keep theirs, so that the plugin keeps its sound.
  private pickVersion(id: string, type: string): number {
    return lookUp(this.lock?.blocks, id) ?? Math.max(...(lookUp(this.catalog.blocks, type)?.versions ?? [1]));
  }

  private findSetting(type: string, name: string): SettingSpec | undefined {
    return lookUp(lookUp(this.catalog.blocks, type)?.settings, name);
  }

  private fail(code: string, path: string, message: string): void {
    this.problems.push({ code, path, message });
  }
}

function connect(scope: Scope, sources: string[], to: string): void {
  for (const from of sources) scope.edges.push({ from, to });
}

function defaultBuses(kind: PluginDeclaration['kind']): BusDeclaration[] {
  const output: BusDeclaration = { id: 'main', direction: 'out', kind: 'audio' };
  const midiInput: BusDeclaration = { id: 'midi', direction: 'in', kind: 'midi' };
  if (kind === 'instrument') return [midiInput, output];
  if (kind === 'midi') return [midiInput, { id: 'midi', direction: 'out', kind: 'midi' }];
  return [{ id: 'main', direction: 'in', kind: 'audio' }, output];
}

// Without a declared main bus, the first of each direction and kind is the main one.
function makeBuses(declared: BusDeclaration[]): Bus[] {
  return declared.map((bus) => {
    const alike = declared.filter(({ direction, kind }) => direction === bus.direction && kind === bus.kind);
    const main = bus.main ?? (bus === alike[0] && !alike.some((other) => other.main));
    const { id, direction, kind } = bus;
    if (kind === 'audio') return { id, direction, kind, channels: bus.channels ?? 2, main };
    return { id, direction, kind, ...(bus.channels === undefined ? {} : { channels: bus.channels }), main };
  });
}

function makeParameter(
  id: string,
  hostId: number,
  declared: ParameterDeclaration,
  changesLatency: boolean,
): Parameter {
  const start = { id, hostId };
  const label = { name: declared.name ?? makeName(id), group: declared.group ?? null };
  const end = {
    automatable: declared.automatable ?? true,
    flags: changesLatency ? ['latency' as const] : [],
  };
  switch (declared.type) {
    case 'float':
      return {
        ...start,
        type: 'float',
        ...label,
        unit: declared.unit ?? null,
        min: declared.min,
        max: declared.max,
        default: declared.defaultValue,
        scale: makeScale(declared.scale ?? (declared.unit === 'Hz' ? 'log' : 'linear')),
        step: declared.step ?? null,
        smoothingMs: declared.smoothing ?? 20,
        ...end,
      };
    case 'int':
      return {
        ...start,
        type: 'int',
        ...label,
        unit: declared.unit ?? null,
        min: declared.min,
        max: declared.max,
        default: declared.defaultValue,
        ...end,
      };
    case 'bool':
      return { ...start, type: 'bool', ...label, default: declared.defaultValue, ...end };
    case 'choice':
      return {
        ...start,
        type: 'choice',
        ...label,
        options: declared.options,
        default: declared.defaultValue,
        ...end,
      };
  }
}

function makeScale(scale: 'linear' | 'log' | { center: number }): ParameterScale {
  return typeof scale === 'string' ? { kind: scale } : { kind: 'skew', center: scale.center };
}

// "lowCut" becomes "Low Cut".
function makeName(id: string): string {
  const words = id.replace(/_+/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
