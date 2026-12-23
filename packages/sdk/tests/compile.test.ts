import { expect, test } from 'bun:test';
import { readContract } from '../scripts/contracts.ts';
import type { Catalog } from '../src/cli/graph/catalog.ts';
import { serializeGraph } from '../src/cli/graph/check.ts';
import { compile } from '../src/cli/graph/compile.ts';
import type { Graph } from '../src/cli/graph/graph.ts';
import { definePlugin, type Node, type PluginDeclaration } from '../src/core/index.ts';
import {
  analyzer,
  chain,
  compressor,
  convolution,
  delay,
  feedback,
  filter,
  gain,
  limiter,
  mix,
  oversample,
  parallel,
  resource,
  saturator,
  select,
  sidechain,
  split,
} from '../src/dsp/index.ts';
import { bool, choice, parameter } from '../src/parameters/index.ts';

const catalog = readContract('blocks.json') as Catalog;

function build(processor: Node, rest: Partial<PluginDeclaration> = {}) {
  const declaration: PluginDeclaration = {
    id: 'com.vendor.test',
    name: 'Test',
    vendor: 'Vendor',
    vendorCode: 'Vndr',
    version: '1.0.0',
    kind: 'effect',
    parameters: {},
    processor,
    ...rest,
  };
  return compile(declaration, catalog, '1.0.0');
}

const edgesOf = (scope: { edges: { from: string; to: string }[] }) =>
  scope.edges.map(({ from, to }) => `${from} > ${to}`);
const codesOf = (result: { problems: { code: string }[] }) => result.problems.map(({ code }) => code);

test('My Filter gives the graph of the contract, in the same order', () => {
  const declaration = definePlugin({
    id: 'com.vendor.myfilter',
    name: 'My Filter',
    vendor: 'Vendor',
    vendorCode: 'Vndr',
    pluginCode: 'Mfl1',
    version: '1.0.0',
    kind: 'effect',
    parameters: {
      frequency: parameter({ defaultValue: 1000, min: 20, max: 20000, unit: 'Hz' }),
      output: parameter({ defaultValue: 0, min: -24, max: 12, unit: 'dB' }),
    },
    processor: chain(
      filter({ type: 'lowpass', frequency: 'frequency' }),
      gain({ db: 'output' }),
      analyzer({ id: 'spectrum', fftSize: 2048 }),
    ),
    ui: { width: 640, height: 400 },
  });
  const { graph, problems, warnings } = compile(declaration, catalog, '1.0.0');
  expect(problems).toEqual([]);
  expect(serializeGraph(graph)).toBe(serializeGraph(readContract('fixtures/my-filter/graph.json') as Graph));
  expect(warnings).toHaveLength(2);
});

test('parallel adds, and an empty chain passes its input on', () => {
  const { graph, problems } = build(parallel(gain({ id: 'a' }), chain()));
  expect(problems).toEqual([]);
  expect(edgesOf(graph.graph)).toEqual([
    'input_main:out > a:in',
    'a:out > output_main:in',
    'input_main:out > output_main:in',
  ]);
});

test('mix, split and select connect their branches', () => {
  const { graph, problems } = build(
    chain(
      mix(gain({ id: 'wet' }), { id: 'blend', amount: 30 }),
      split({ id: 'bands', frequencies: [500] }, gain({ id: 'low' }), gain({ id: 'high' })),
      select(1, gain({ id: 'x' }), gain({ id: 'y' })),
    ),
  );
  expect(problems).toEqual([]);
  expect(edgesOf(graph.graph)).toEqual([
    'input_main:out > wet:in',
    'input_main:out > blend:dry',
    'wet:out > blend:wet',
    'blend:out > bands:in',
    'bands:band0 > low:in',
    'bands:band1 > high:in',
    'low:out > x:in',
    'high:out > x:in',
    'low:out > y:in',
    'high:out > y:in',
    'x:out > select_1:in0',
    'y:out > select_1:in1',
    'select_1:out > output_main:in',
  ]);
});

test('feedback and oversample become nested subgraphs', () => {
  const loop = chain(delay({ id: 'echo', time: 100, timeRight: 100 }), oversample(4, saturator({ id: 'dirt' }), { id: 'os' }));
  const { graph, problems } = build(feedback(loop, { id: 'loop' }));
  expect(problems).toEqual([]);
  expect(graph.subgraphs.map(({ id }) => id)).toEqual(['loop', 'os']);
  expect(edgesOf(graph.subgraphs[0]!)).toEqual(['sub_in:out > echo:in', 'echo:out > os:in', 'os:out > sub_out:in']);
  expect(graph.graph.nodes[1]!.settings['subgraph']).toEqual({ const: 'loop' });
});

test('a feedback loop without a delay is refused', () => {
  expect(codesOf(build(feedback(gain())))).toEqual(['E_FEEDBACK_DELAY']);
});

test('the sidechain bus reaches the detector', () => {
  const processor = compressor({ id: 'comp', sidechain: chain(sidechain(), filter({ id: 'key' })), gainReduction: 'gr' });
  const { graph, problems } = build(processor, {
    buses: [
      { id: 'main', direction: 'in', kind: 'audio' },
      { id: 'sidechain', direction: 'in', kind: 'audio', channels: 1 },
      { id: 'main', direction: 'out', kind: 'audio' },
    ],
  });
  expect(problems).toEqual([]);
  expect(graph.buses.map(({ main }) => main)).toEqual([true, false, true]);
  expect(edgesOf(graph.graph)).toContain('input_sidechain:out > key:in');
  expect(edgesOf(graph.graph)).toContain('key:out > comp:sidechain');
  expect(graph.streams).toEqual([{ id: 'gr', node: 'comp', kind: 'meter' }]);
  expect(codesOf(build(processor))).toEqual(['E_BUS']);
});

test('nodes that nothing uses are removed, except those the screen reads', () => {
  const buses: PluginDeclaration['buses'] = [
    { id: 'main', direction: 'in', kind: 'audio' },
    { id: 'sidechain', direction: 'in', kind: 'audio' },
    { id: 'main', direction: 'out', kind: 'audio' },
  ];
  const lost = build(chain(oversample(2, gain({ id: 'inner' }), { id: 'lost' }), sidechain()), { buses });
  expect(lost.graph.graph.nodes.map(({ id }) => id)).toEqual(['input_main', 'input_sidechain', 'output_main']);
  expect(lost.graph.subgraphs).toEqual([]);
  expect(lost.warnings).toEqual(['Node lost was removed because nothing uses its output']);

  const watched = build(chain(oversample(2, analyzer({ id: 'inner' }), { id: 'kept' }), sidechain()), { buses });
  expect(watched.problems).toEqual([]);
  expect(watched.graph.subgraphs).toHaveLength(1);
  expect(watched.graph.streams).toHaveLength(1);
});

test('a parameter that changes the latency is marked and cannot be automated', () => {
  const quality = { options: ['2', '4'], defaultValue: '2' } as const;
  const processor = oversample('quality', saturator({ id: 'dirt' }), { id: 'os' });
  const fixed = build(processor, { parameters: { quality: choice({ ...quality, automatable: false }) } });
  expect(fixed.problems).toEqual([]);
  expect(fixed.graph.parameters[1]!.flags).toEqual(['latency']);
  expect(codesOf(build(processor, { parameters: { quality: choice(quality) } }))).toEqual(['E_LATENCY_PARAM']);
});

test('resources are looked up below the resources folder', () => {
  const processor = convolution({ id: 'room', ir: resource('ir') });
  const { graph, problems } = build(processor, { resources: { ir: { kind: 'impulse', default: 'hall.wav' } } });
  expect(problems).toEqual([]);
  expect(graph.graph.resources).toEqual([
    { id: 'ir', kind: 'impulse', default: 'resources/hall.wav', userSelectable: true },
  ]);
  expect(codesOf(build(processor))).toEqual(['E_PARAM_REF']);
  expect(codesOf(build(processor, { resources: { ir: { kind: 'impulse', default: '../hall.wav' } } }))).toEqual([
    'E_SCHEMA',
  ]);
});

test('instruments and MIDI plugins get their default buses', () => {
  const instrument = build(gain({ id: 'level' }), { kind: 'instrument' });
  expect(instrument.problems).toEqual([]);
  expect(instrument.graph.plugin.formats.au.type).toBe('aumu');
  expect(instrument.graph.parameters).toEqual([]);

  const midi = build(chain(), { kind: 'midi' });
  expect(midi.problems).toEqual([]);
  expect(edgesOf(midi.graph.graph)).toEqual(['input_midi:midiOut > output_midi:midiIn']);
});

test('mistakes in a declaration give the codes of the engine', () => {
  expect(codesOf(build(gain({ db: 'missing' })))).toEqual(['E_PARAM_REF']);
  expect(codesOf(build(gain({ db: 100 })))).toEqual(['E_RANGE']);
  expect(codesOf(build(gain({ version: 99 })))).toEqual(['E_UNKNOWN_BLOCK']);
  expect(codesOf(build(chain(gain({ id: 'a' }), gain({ id: 'a' })))).at(0)).toBe('E_DUPLICATE_ID');
  expect(codesOf(build(gain({ id: 'output_gain' })))).toEqual(['E_SCHEMA']);
  expect(codesOf(build(limiter(), { vendorCode: 'vndr' }))).toEqual(['E_AU_CODE']);
  expect(codesOf(build(gain(), { parameters: { bypass: bool({ defaultValue: false }) } }))).toEqual(['E_SCHEMA']);
  const time = parameter({ min: 1, max: 10, defaultValue: 5, unit: 'ms' });
  expect(codesOf(build(gain({ db: 'time' }), { parameters: { time } }))).toEqual(['E_UNIT']);
});

test('names come from ids, and a wide linear frequency range gives a warning', () => {
  const lowCut = parameter({ min: 20, max: 2000, defaultValue: 100, unit: 'Hz', scale: 'linear' });
  const { graph, warnings } = build(filter({ id: 'cut', frequency: 'lowCut' }), { parameters: { lowCut } });
  expect(graph.parameters[1]!.name).toBe('Low Cut');
  expect(warnings).toEqual(['Parameter lowCut covers a wide frequency range on a linear scale']);
});
