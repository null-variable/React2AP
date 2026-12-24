import { afterAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readContract, runnerFile } from '../scripts/contracts.ts';
import type { Catalog } from '../src/cli/graph/catalog.ts';
import { serializeGraph } from '../src/cli/graph/check.ts';
import { compile } from '../src/cli/graph/compile.ts';
import type { Graph } from '../src/cli/graph/graph.ts';
import { definePlugin, type Node, type PluginDeclaration } from '../src/core/index.ts';
import {
  analyzer,
  arpeggiator,
  beats,
  chain,
  chord,
  comb,
  compressor,
  convolution,
  delay,
  envelope,
  envelopeFollower,
  feedback,
  filter,
  gain,
  lfo,
  limiter,
  macro,
  mix,
  meter,
  modulate,
  noteFilter,
  oscillator,
  output,
  oversample,
  parallel,
  pitchDetect,
  pitchShift,
  resource,
  sampler,
  saturator,
  select,
  sidechain,
  split,
  stepSequencer,
  transpose,
  vocoder,
  voice,
  voices,
} from '../src/dsp/index.ts';
import { bool, choice, parameter } from '../src/parameters/index.ts';

const catalog = readContract('blocks.json') as Catalog;
const folder = mkdtempSync(join(tmpdir(), 'react2ap-compile-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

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
  expect(codesOf(build(processor, { resources: { ir: { kind: 'wavetable' } } }))).toEqual(['E_UNIT']);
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

test('a source used by several settings is one node, and nested sources become a list', () => {
  const slow = lfo({ id: 'slow', rate: beats('1/4') });
  const hand = macro({ id: 'hand' });
  const depth = parameter({ min: 0, max: 1, defaultValue: 0.5 });
  const processor = chain(
    filter({ id: 'cut', frequency: modulate(modulate(1000, slow, 0.3), hand, 'depth') }),
    gain({ id: 'level', db: modulate(-6, slow, -0.1) }),
  );
  const { graph, problems } = build(processor, { parameters: { depth } });
  expect(problems).toEqual([]);
  const nodes = graph.graph.nodes;
  expect(nodes.map(({ id }) => id).sort()).toEqual(['cut', 'hand', 'input_main', 'level', 'output_main', 'slow']);
  expect(nodes.find(({ id }) => id === 'cut')!.settings['frequency']).toEqual({
    mod: [
      { source: 'slow', amount: 0.3 },
      { source: 'hand', amount: { param: 'depth' } },
    ],
    base: { const: 1000 },
  });
  expect(nodes.find(({ id }) => id === 'level')!.settings['db']).toEqual({
    mod: 'slow',
    amount: -0.1,
    base: { const: -6 },
  });
  expect(edgesOf(graph.graph)).toEqual(['input_main:out > cut:in', 'cut:out > level:in', 'level:out > output_main:in']);
});

test('subgraphs use the sources around them', () => {
  const slow = lfo({ id: 'slow' });
  const inner = oversample(2, gain({ id: 'deep', db: modulate(-6, slow, 0.1) }), { id: 'os' });
  const loop = feedback(chain(delay({ id: 'echo', time: 100, timeRight: 100 }), inner), { id: 'loop' });
  const { graph, problems } = build(loop);
  expect(problems).toEqual([]);
  expect(graph.graph.nodes.map(({ id }) => id)).toContain('slow');

  const heard = envelopeFollower({ id: 'heard' });
  const outside = chain(oversample(2, heard, { id: 'os' }), gain({ id: 'level', db: modulate(-6, heard, 0.1) }));
  expect(codesOf(build(outside))).toEqual(['E_PARAM_REF']);
});

test('sources that listen are placed by the declaration', () => {
  const heard = envelopeFollower({ id: 'heard' });
  const level = gain({ id: 'level', db: modulate(-6, heard, 0.1) });
  const { graph, problems, warnings } = build(chain(parallel(heard, level), sidechain()), {
    buses: [
      { id: 'main', direction: 'in', kind: 'audio' },
      { id: 'sidechain', direction: 'in', kind: 'audio' },
      { id: 'main', direction: 'out', kind: 'audio' },
    ],
  });
  expect(problems).toEqual([]);
  expect(graph.graph.nodes.map(({ id }) => id)).toEqual(['input_main', 'input_sidechain', 'output_main']);
  expect(warnings).toHaveLength(2);
  expect(build(chain(heard, level)).problems).toEqual([]);
  expect(codesOf(build(level))).toEqual(['E_PARAM_REF']);
  expect(codesOf(build(chain(level, heard)))).toEqual(['E_MOD_CYCLE']);
});

test('an envelope hears the MIDI input', () => {
  const level = gain({ id: 'level', db: modulate(-60, envelope({ id: 'env' }), 0.5) });
  const { graph, problems } = build(level, { kind: 'instrument' });
  expect(problems).toEqual([]);
  expect(edgesOf(graph.graph)).toContain('input_midi:midiOut > env:midiIn');
  expect(codesOf(build(level))).toContain('E_BUS');
});

test('zones become numbered settings, and a zone may leave out its sample', () => {
  const node = sampler({ zones: [{ sample: resource('kick'), keyHigh: 59 }, { root: 72 }], playback: 'oneShot' });
  expect(node).toMatchObject({
    type: 'sampler',
    settings: { zones: 2, zone1Sample: resource('kick'), zone1KeyHigh: 59, zone2Root: 72, playback: 'oneShot' },
  });
  const kick = { resources: { kick: { kind: 'sample' } } } as const;
  const codes = codesOf(build(node, { ...kick, kind: 'instrument' }));
  expect(codes).not.toContain('E_SCHEMA');
  expect(codes).not.toContain('E_UNKNOWN_SETTING');
  expect(codes).not.toContain('E_UNIT');
});

test('steps become numbered settings, and a source sends its value only when asked', () => {
  const steps = stepSequencer({ id: 'seq', steps: [0, 50, -100], stream: 'position' });
  const { graph, problems } = build(gain({ id: 'level', db: modulate(-6, steps, 0.1) }));
  expect(problems).toEqual([]);
  expect(graph.graph.nodes.find(({ id }) => id === 'seq')!.settings).toEqual({
    steps: { const: 3 },
    step1: { const: 0 },
    step2: { const: 50 },
    step3: { const: -100 },
  });
  expect(graph.streams).toEqual([{ id: 'position', node: 'seq', kind: 'modValue' }]);
  expect(build(gain({ id: 'level', db: modulate(-6, lfo({ id: 'slow' }), 0.1) })).graph.streams).toEqual([]);
});

test('mistakes in a modulation give the codes of the engine', () => {
  const slow = lfo({ id: 'slow' });
  const time = parameter({ min: 1, max: 10, defaultValue: 5, unit: 'ms' });
  expect(codesOf(build(gain({ db: modulate(-6, slow, 1.5) })))).toEqual(['E_RANGE']);
  expect(codesOf(build(gain({ db: modulate(-6, slow, 'missing') })))).toEqual(['E_PARAM_REF']);
  expect(codesOf(build(gain({ db: modulate(-6, slow, 'time') }), { parameters: { time } }))).toEqual(['E_UNIT']);
  expect(codesOf(build(gain({ db: modulate(-6, gain({ id: 'no' }), 0.1) })))).toEqual(['E_PARAM_REF']);
  // The modulation can bring the delay down to nothing.
  const loop = (amount: number) => feedback(comb({ delay: modulate(50, slow, amount) }));
  expect(codesOf(build(loop(1)))).toEqual(['E_FEEDBACK_DELAY']);
  expect(codesOf(build(loop(0.001)))).toEqual([]);
});

test('the engine finds the same mistakes in modulations at the same places', () => {
  const slow = lfo({ id: 'slow' });
  const heard = envelopeFollower({ id: 'heard' });
  const level = (source: Node, amount: number | string = 0.1) =>
    gain({ id: 'level', db: modulate(modulate(-6, slow, 0.1), source, amount) });
  const loop = (base: number, amount: number) =>
    feedback(comb({ id: 'echo', delay: modulate(base, slow, amount) }), { id: 'loop' });
  const parameters = {
    depth: parameter({ min: -1, max: 1, defaultValue: 0.5 }),
    time: parameter({ min: 1, max: 10, defaultValue: 5, unit: 'ms' }),
  };
  const cases: [Node, string[]][] = [
    [level(macro({ id: 'hand' }), 'depth'), []],
    [level(stepSequencer({ id: 'seq', steps: [0, 50, -100], stream: 'position' })), []],
    [chain(heard, level(heard)), []],
    [oversample(2, level(slow), { id: 'os' }), []],
    [loop(50, 0.1), []],
    [loop(1, 0.5), ['E_FEEDBACK_DELAY']],
    [level(slow, 1.5), ['E_RANGE']],
    [level(slow, 'missing'), ['E_PARAM_REF']],
    [level(slow, 'time'), ['E_UNIT']],
    [level(heard), ['E_PARAM_REF']],
    [level(gain({ id: 'no' })), ['E_PARAM_REF']],
    [chain(level(heard), heard), ['E_MOD_CYCLE']],
    [chain(oversample(2, heard, { id: 'os' }), level(heard)), ['E_PARAM_REF']],
    [chain(oversample(2, level(heard), { id: 'os' }), heard), ['E_MOD_CYCLE']],
  ];
  const [graphFile, jobFile] = [join(folder, 'graph.json'), join(folder, 'job.json')];
  const input = { signal: 'sine', seconds: 0.01 };
  writeFileSync(jobFile, JSON.stringify({ graph: graphFile, output: join(folder, 'out.wav'), input }));
  for (const [processor, codes] of cases) {
    const { graph, problems } = build(processor, { parameters });
    writeFileSync(graphFile, serializeGraph(graph));
    const { stdout } = spawnSync(runnerFile, [jobFile], { encoding: 'utf8' });
    const { errors = [] } = JSON.parse(stdout) as { errors?: { code: string; path: string }[] };
    const places = (list: { code: string; path: string }[]) => list.map(({ code, path }) => `${code} ${path}`);
    expect(codesOf({ problems })).toEqual(codes);
    expect(places(problems)).toEqual(places(errors));
  }
});

test('voices play their own copy of what only they use', () => {
  const env = envelope({ id: 'env' });
  const slow = lfo({ id: 'slow' });
  const vibrato = lfo({ id: 'vibrato' });
  const sound = chain(
    oscillator({ id: 'osc', fine: modulate(0, vibrato, 0.1) }),
    oversample(2, gain({ id: 'deep', db: modulate(-6, env, 0.1) }), { id: 'os' }),
    gain({ id: 'level', db: modulate(-6, slow, 0.1) }),
  );
  const { graph, problems } = build(
    chain(
      arpeggiator({ id: 'arp' }),
      voices({ id: 'keys', voice: sound, shared: [vibrato], count: 8 }),
      gain({ id: 'out', db: modulate(-6, slow, 0.1) }),
    ),
    { kind: 'instrument' },
  );
  expect(problems).toEqual([]);
  expect(edgesOf(graph.graph)).toEqual([
    'input_midi:midiOut > arp:midiIn',
    'arp:midiOut > keys:midiIn',
    'keys:out > out:in',
    'out:out > output_main:in',
  ]);
  const topIds = graph.graph.nodes.map(({ id }) => id);
  expect(topIds).toContain('slow');
  expect(topIds).toContain('vibrato');
  expect(topIds).not.toContain('env');
  const keys = graph.subgraphs.find(({ id }) => id === 'keys')!;
  expect(edgesOf(keys)).toEqual([
    'sub_in:midiOut > osc:midiIn',
    'osc:out > os:in',
    'sub_in:midiOut > env:midiIn',
    'os:out > level:in',
    'level:out > sub_out:in',
  ]);
});

test('output sends each sound to its own bus', () => {
  const buses: PluginDeclaration['buses'] = [
    { id: 'midi', direction: 'in', kind: 'midi' },
    { id: 'main', direction: 'out', kind: 'audio' },
    { id: 'kick', direction: 'out', kind: 'audio' },
  ];
  const sound = (id: string, key: number) =>
    chain(noteFilter({ id: `${id}Key`, keyLow: key, keyHigh: key }), voices({ id, voice: oscillator({ id: `${id}Osc` }) }));
  const drums = (bus: string) => parallel(chain(sound('low', 36), output(bus)), sound('high', 38));
  const { graph, problems } = build(drums('kick'), { kind: 'instrument', buses });
  expect(problems).toEqual([]);
  expect(edgesOf(graph.graph)).toEqual([
    'input_midi:midiOut > lowKey:midiIn',
    'lowKey:midiOut > low:midiIn',
    'low:out > output_kick:in',
    'input_midi:midiOut > highKey:midiIn',
    'highKey:midiOut > high:midiIn',
    'high:out > output_main:in',
  ]);
  expect(codesOf(build(drums('main'), { kind: 'instrument', buses }))).toEqual(['E_BUS']);
  expect(codesOf(build(drums('snare'), { kind: 'instrument', buses }))).toEqual(['E_BUS']);
});

test('a MIDI plugin chains MIDI blocks', () => {
  const { graph, problems } = build(chain(chord({ id: 'triad', notes: [0, 3, 7] }), transpose({ id: 'up', semitones: 12 })), {
    kind: 'midi',
  });
  expect(problems).toEqual([]);
  expect(edgesOf(graph.graph)).toEqual([
    'input_midi:midiOut > triad:midiIn',
    'triad:midiOut > up:midiIn',
    'up:midiOut > output_midi:midiIn',
  ]);
  expect(graph.graph.nodes.find(({ id }) => id === 'triad')!.settings).toEqual({
    notes: { const: 3 },
    note1: { const: 0 },
    note2: { const: 3 },
    note3: { const: 7 },
  });
});

test('the engine finds the same mistakes in voices at the same places', () => {
  const velocity = voice({ id: 'velocity' });
  const osc = oscillator({ id: 'osc' });
  const level = gain({ id: 'level', db: modulate(-6, velocity, 0.1) });
  const cases: [Node, string[]][] = [
    [voices({ id: 'keys', voice: chain(osc, level) }), []],
    [osc, ['E_VOICES']],
    [voices({ id: 'keys', voice: chain(osc, level), shared: [velocity] }), ['E_VOICES']],
    [voices({ id: 'keys', voice: osc, count: 2, unison: 3 }), ['E_RANGE']],
    [voices({ id: 'keys', voice: chain(transpose({ id: 'up' }), osc) }), ['E_VOICES']],
    [voices({ id: 'keys', voice: chain(osc, meter({ id: 'm' })) }), ['E_VOICES']],
    [oversample(2, voices({ id: 'keys', voice: osc }), { id: 'os' }), ['E_VOICES']],
  ];
  const [graphFile, jobFile] = [join(folder, 'voices.json'), join(folder, 'voices-job.json')];
  writeFileSync(jobFile, JSON.stringify({ graph: graphFile, output: join(folder, 'voices.wav'), input: { signal: 'silence', seconds: 0.01 } }));
  for (const [processor, codes] of cases) {
    const { graph, problems } = build(processor, { kind: 'instrument' });
    writeFileSync(graphFile, serializeGraph(graph));
    const { stdout } = spawnSync(runnerFile, [jobFile], { encoding: 'utf8' });
    const { errors = [] } = JSON.parse(stdout) as { errors?: { code: string; path: string }[] };
    const places = (list: { code: string; path: string }[]) => list.map(({ code, path }) => `${code} ${path}`);
    expect(codesOf({ problems })).toEqual(codes);
    expect(places(problems)).toEqual(places(errors));
  }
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

test('the vocoder takes its number of bands and its carrier', () => {
  const buses: PluginDeclaration['buses'] = [
    { id: 'main', direction: 'in', kind: 'audio' },
    { id: 'sidechain', direction: 'in', kind: 'audio' },
    { id: 'main', direction: 'out', kind: 'audio' },
  ];
  const { graph, problems } = build(vocoder({ id: 'robot', bands: 24, sidechain: sidechain() }), { buses });
  expect(problems).toEqual([]);
  expect(graph.graph.nodes.find(({ id }) => id === 'robot')!.settings).toEqual({ bands: { const: 24 } });
  expect(edgesOf(graph.graph)).toContain('input_sidechain:out > robot:sidechain');
});

test('a detected pitch moves settings and reaches the screen', () => {
  const sung = pitchDetect({ id: 'sung', range: 'low', stream: 'note' });
  const level = gain({ id: 'level', db: modulate(-6, sung, 0.1) });
  const { graph, problems } = build(chain(sung, level));
  expect(problems).toEqual([]);
  expect(edgesOf(graph.graph)).toContain('sung:out > level:in');
  expect(graph.streams).toEqual([{ id: 'note', node: 'sung', kind: 'modValue' }]);
  expect(codesOf(build(level))).toEqual(['E_PARAM_REF']);
});

test('the mode of a pitch shifter cannot be automated', () => {
  const options = { options: ['poly', 'mono', 'instant'], defaultValue: 'mono' } as const;
  const shifter = pitchShift({ mode: 'mode' });
  expect(codesOf(build(shifter, { parameters: { mode: choice({ ...options, automatable: false }) } }))).toEqual([]);
  expect(codesOf(build(shifter, { parameters: { mode: choice(options) } }))).not.toEqual([]);
});
