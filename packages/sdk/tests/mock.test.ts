import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { join } from 'node:path';
import { coreFolder, readContract } from '../scripts/contracts.ts';
import { connect, emit, invoke, onEvent, R2APError, subscribe, type Method } from '../src/core/index.ts';
import { subscribeCorrelation, subscribeMeter, subscribeSpectrum, subscribeWaveform } from '../src/dsp/index.ts';
import { getParameter } from '../src/parameters/index.ts';
import { createMockBridge, type MockBridge } from '../src/test/index.ts';
import { parseMessage } from '../src/test/mock/message.ts';
import { constrain, fromText, toText, type Parameter } from '../src/test/mock/parameter.ts';
import { closePage, draw, openPage, page, world } from './fake-page.ts';

const fixture = join(coreFolder, 'contracts/fixtures/my-filter/graph.json');
const isMessage = new Ajv2020({ strict: false }).compile(readContract('bridge.schema.json') as object);

const float = (unit: string | null, min: number, max: number, step: number | null = null) =>
  ({ id: 'a', type: 'float', name: 'A', group: null, unit, min, max, scale: { kind: 'linear' }, step, default: min, automatable: true }) as Parameter;
const mode = { id: 'mode', type: 'choice', name: 'Mode', group: null, options: ['soft', 'Warm'], default: 'soft', automatable: true } as Parameter;
const on = { id: 'on', type: 'bool', name: 'On', group: null, default: false, automatable: true } as Parameter;

const node = (id: string, type: string, settings: object = {}) => ({ id, type, settings });
const graph = {
  ...(readContract('fixtures/my-filter/graph.json') as { parameters: object[] }),
  buses: [{ id: 'keys', direction: 'in', kind: 'midi', main: true }],
  graph: {
    nodes: [
      node('levels', 'meter'),
      node('loud', 'loudness'),
      node('comp', 'compressor'),
      node('scope', 'scope', { points: { const: 64 } }),
      node('field', 'correlation', { points: { const: 16 } }),
    ],
    edges: [],
    resources: [
      { id: 'room', kind: 'impulse', default: 'rooms/hall.wav', userSelectable: true },
      { id: 'fixed', kind: 'impulse', default: null, userSelectable: false },
    ],
  },
  streams: [
    { id: 'levels', node: 'levels', kind: 'meter' },
    { id: 'loud', node: 'loud', kind: 'meter' },
    { id: 'comp', node: 'comp', kind: 'meter' },
    { id: 'scope', node: 'scope', kind: 'waveform' },
    { id: 'field', node: 'field', kind: 'correlation' },
    { id: 'spectrum', node: 'spectrum', kind: 'spectrum', size: 512 },
  ],
};

let mock: MockBridge;
let said: Record<string, any>[];
let errors: ReturnType<typeof spyOn>;
const cleanups: (() => void)[] = [];

/** Connects the SDK. Everything the mock says has to fit the schema of the engine's messages. */
async function open(options: { graph?: string } = { graph: JSON.stringify(graph) }) {
  mock = createMockBridge(options);
  mock.install();
  said = [];
  const connected = connect();
  const native = world['__react2ap'];
  const { receive } = native;
  native.receive = (text: string) => {
    const message = JSON.parse(text);
    if (!isMessage(message)) said.push({ t: 'unfit', message, errors: isMessage.errors });
    said.push(message);
    receive(text);
  };
  return connected;
}

/** Waits for some updates of the mock. */
async function pass(ms = 60) {
  for (const end = performance.now() + ms; performance.now() < end; draw()) await Bun.sleep(5);
}

const codeOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 'no error',
    (error) => (error instanceof R2APError ? error.code : error),
  );

const typesSent = () => mock.sent().map(({ t }) => t);

beforeEach(() => {
  openPage();
  delete world['__react2ap'];
  errors = spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  mock?.uninstall();
  closePage();
  errors.mockRestore();
  expect(said.filter(({ t }) => t === 'unfit')).toEqual([]);
});

test('messages are read as the engine reads them', () => {
  said = [];
  const codes = (readContract('fixtures/bridge-messages.json') as { code: string | null; message: unknown }[]).map(
    ({ code, message }) => {
      try {
        parseMessage(JSON.stringify(message));
        return { message, code, got: null };
      } catch (error) {
        return { message, code, got: (error as R2APError).code };
      }
    },
  );
  expect(codes.length).toBeGreaterThan(50);
  expect(codes.filter(({ code, got }) => code !== got)).toEqual([]);
  const tooLarge = { v: 1, t: 'ui.set', data: { text: 'e'.repeat(300_000) } };
  expect(() => parseMessage(JSON.stringify(tooLarge))).toThrow('256 KB');
});

test('values and texts follow the rules of the engine', () => {
  said = [];
  const hz = float('Hz', 20, 20000);
  const db = float('dB', -24, 12);
  expect([440, 1000, 999.96].map((value) => toText(hz, constrain(hz, value)))).toEqual(['440.0 Hz', '1.00 kHz', '1.00 kHz']);
  expect([-3, -0.01].map((value) => toText(db, constrain(db, value)))).toEqual(['-3.0 dB', '0.0 dB']);
  expect(toText(float(null, 0, 1), 0.5)).toBe('0.50');
  expect(['1.5 kHz', ' 1,5k ', '440', '99999'].map((text) => fromText(hz, text))).toEqual([1500, 1500, 440, 20000]);
  expect(fromText(float('ms', 0, 5000), '2 s')).toBe(2000);
  expect(fromText(db, '-3.0 dB')).toBe(-3);
  for (const text of ['', 'loud', '3 dB', '1.2.3', '-', 'nan', 'inf']) expect(fromText(hz, text)).toBeUndefined();
  expect([toText(on, true), fromText(on, 'off'), fromText(on, 'maybe')]).toEqual(['On', false, undefined]);
  expect([fromText(mode, 'warm'), fromText(mode, 'cold')]).toEqual(['Warm', undefined]);
  expect(constrain(float(null, 0, 1), 0.1)).toBe(0.1);
  expect(constrain(float(null, 0, 1, 0.25), 0.4)).toBe(0.5);
  expect(() => constrain(mode, 'cold')).toThrow('does not fit');
});

test('hello comes from graph.json', async () => {
  const hello = await open({ graph: fixture });
  expect(hello.host.format).toBe('mock');
  expect(hello.audio).toEqual({ sampleRate: 48000, maxBlockSize: 512, latency: 0 });
  expect(hello.parameters.map(({ id, value, text }) => [id, value, text])).toEqual([
    ['bypass', false, 'Off'],
    ['frequency', 1000, '1.00 kHz'],
    ['output', 0, '0.0 dB'],
  ]);
  expect(hello.streams).toEqual([{ id: 'spectrum', kind: 'spectrum', size: 2048 }]);
  expect(() => createMockBridge({ graph: 'missing/graph.json' })).toThrow("'react2ap check' makes it");
});

test('automation waits for the end of an edit', async () => {
  await open();
  mock.automate('frequency', 99999);
  await pass();
  expect(getParameter('frequency').value).toBe(20000);
  emit('param.begin', { id: 'frequency' });
  emit('param.set', { id: 'frequency', value: 300 });
  await pass();
  mock.automate('frequency', 500);
  await pass();
  const values = () => said.filter(({ t }) => t === 'params').map(({ values }) => values.frequency[0]);
  expect(values()).toEqual([20000, 300]);
  emit('param.end', { id: 'frequency' });
  await pass();
  expect(values()).toEqual([20000, 300, 500]);
  emit('param.set', { id: 'frequency', value: 500 });
  await pass();
  expect(values()).toEqual([20000, 300, 500, 500]);
  expect(() => mock.automate('missing', 1)).toThrow('There is no parameter');
});

test('every stream has data in the shape of its block', async () => {
  await open();
  const got: Record<string, any> = {};
  cleanups.push(
    subscribeSpectrum('spectrum', (bins) => (got['spectrum'] = bins.length)),
    subscribeMeter('levels', (data) => (got['levels'] = Object.keys(data))),
    subscribeMeter('loud', (data) => (got['loud'] = Object.keys(data))),
    subscribeMeter('comp', (data) => (got['comp'] = Object.keys(data))),
    subscribeWaveform('scope', (channels) => (got['scope'] = channels.map(({ length }) => length))),
    subscribeCorrelation('field', ({ points }) => (got['field'] = points.length)),
  );
  await pass(100);
  expect(got).toEqual({
    spectrum: 256,
    levels: ['peak', 'rms'],
    loud: ['momentary', 'shortTerm', 'integrated'],
    comp: ['reduction'],
    scope: [64, 64],
    field: 32,
  });
});

test('pushed data ends the made-up data', async () => {
  await open();
  mock.pushStream('spectrum', new Float32Array([-1, -2]));
  const got: number[][] = [];
  cleanups.push(subscribeSpectrum('spectrum', (bins) => got.push([...bins])));
  await pass();
  mock.pushStream('spectrum', new Float32Array([-3, -4]));
  await pass();
  expect(got).toEqual([[-1, -2], [-3, -4]]);
  expect(() => mock.pushStream('missing', 0)).toThrow('There is no stream');
});

test('frames stop without answers and while nobody looks', async () => {
  await open();
  cleanups.push(subscribe('stream:levels', () => {}));
  await Bun.sleep(100);
  const frames = () => said.filter(({ t }) => t === 'frame').length;
  expect(frames()).toBe(2);
  await pass();
  expect(frames()).toBeGreaterThan(2);
  page.hidden = true;
  page.dispatchEvent(new Event('visibilitychange'));
  await pass(20);
  const before = frames();
  await pass();
  expect(frames()).toBe(before);
});

test('the transport plays until the test changes it', async () => {
  await open();
  const states: any[] = [];
  const beats: number[] = [];
  cleanups.push(
    onEvent('transport', (state) => states.push(state)),
    subscribe('transport', () => {}),
    subscribe('transport.position', (position) => beats.push((position as { beats: number }).beats)),
  );
  await pass(100);
  expect(states).toHaveLength(1);
  expect(states[0]).toMatchObject({ playing: true, recording: false, bpm: 120, timeSignature: [4, 4], loop: null });
  expect(beats.at(-1)!).toBeGreaterThan(beats[0]!);
  mock.setTransport({ playing: false, beats: 8 });
  await pass();
  expect(states).toHaveLength(2);
  expect(states[1]).toMatchObject({ playing: false, bpm: 120, beats: 8 });
  expect(beats.at(-1)).toBe(8);
});

test('presets stay in memory', async () => {
  await open();
  mock.automate('output', -6);
  expect<unknown>(await invoke('preset.save', { name: 'Warm' })).toEqual({ id: 'user:Warm', name: 'Warm', source: 'user' });
  emit('param.set', { id: 'output', value: 3 });
  await pass();
  expect(getParameter('output').value).toBe(3);
  await invoke('preset.load', { id: 'user:Warm' });
  expect(getParameter('output').value).toBe(-6);
  expect(said.slice(-2).map(({ t }) => t)).toEqual(['hello', 'result']);
  expect(await codeOf(invoke('preset.save', { name: 'a/b' }))).toBe('E_BAD_ARGS');
  expect(await codeOf(invoke('preset.delete', { id: 'factory:Init' }))).toBe('E_READ_ONLY');
  await invoke('preset.delete', { id: 'user:Warm' });
  expect(await invoke('preset.list', {})).toEqual([]);
  expect(await codeOf(invoke('preset.load', { id: 'user:Warm' }))).toBe('E_PRESET_NOT_FOUND');
});

test('a chosen file is known by its name', async () => {
  const events: any[] = [];
  let input!: EventTarget & { files?: { name: string }[] };
  world['document'] = Object.assign(Object.create(page), {
    createElement: () => (input = Object.assign(new EventTarget(), { click() {} })),
    addEventListener() {},
  });
  await open();
  cleanups.push(onEvent('resource', (status) => events.push(status)));
  const choose = () => invoke('resource.choose', { id: 'room' });
  const first = choose();
  expect(await codeOf(choose())).toBe('E_BUSY');
  input.files = [{ name: 'plate.wav' }];
  input.dispatchEvent(new Event('change'));
  const plate = { id: 'room', kind: 'impulse', status: 'ready', name: 'plate.wav', embedded: true };
  expect<unknown>(await first).toEqual(plate);
  await pass();
  expect(events).toEqual([plate]);
  const second = choose();
  await Bun.sleep(1);
  input.dispatchEvent(new Event('cancel'));
  expect(await second).toBeNull();
  expect(await invoke('resource.reset', { id: 'room' })).toMatchObject({ name: 'hall.wav', embedded: false });
  expect(await codeOf(invoke('resource.reset', { id: 'fixed' }))).toBe('E_UNKNOWN_RESOURCE');
});

test('calls fail as the engine or the test wants', async () => {
  await open();
  expect(await invoke('ui.resize', { width: 700.4, height: 500 })).toEqual({ width: 700, height: 500 });
  mock.fail('ui.resize', 'E_HOST_REFUSED');
  expect(await codeOf(invoke('ui.resize', { width: 1, height: 1 }))).toBe('E_HOST_REFUSED');
  expect(await codeOf(invoke('ui.resize', { width: 0, height: 1 }))).toBe('E_BAD_ARGS');
  expect(await codeOf(invoke('ui.shrink' as Method, {} as never))).toBe('E_UNKNOWN_METHOD');
  expect(await codeOf(invoke('param.format', { id: 'missing', value: 1 }))).toBe('E_UNKNOWN_PARAM');
  expect(await invoke('param.parse', { id: 'frequency', text: '2k' })).toBe(2000);
  cleanups.push(subscribe('stream:missing', () => {}));
  await pass(20);
  expect(said.at(-1)).toMatchObject({ t: 'error', code: 'E_UNKNOWN_STREAM' });
});

test('the screen hears the MIDI it plays at its time', async () => {
  await open();
  const got: any[] = [];
  cleanups.push(subscribe('midi', (data) => got.push(...(data as { events: unknown[] }).events)));
  emit('midi.send', { events: [[0, 144, 60, 100], [0.1, 128, 60, 0]] });
  await pass(50);
  expect(got).toEqual([[0, 144, 60, 100]]);
  await pass(120);
  expect(got).toEqual([[0, 144, 60, 100], [0, 128, 60, 0]]);
});

test('install and uninstall change only the page', async () => {
  const before = (world['__react2ap'] = { send() {}, receive() {} });
  await open();
  emit('ui.set', { data: { tab: 'eq' } });
  expect(typesSent()).toEqual(['ready', 'ui.set']);
  await pass(20);
  mock.uninstall();
  expect(world['__react2ap']).toBe(before);
  mock.install();
  expect((await connect()).ui).toEqual({ tab: 'eq' });
  mock.uninstall();
  delete world['__react2ap'];
});
