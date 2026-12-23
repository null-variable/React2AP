import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { Ajv2020 } from 'ajv/dist/2020.js';
import packageInfo from '../package.json' with { type: 'json' };
import { readContract } from '../scripts/contracts.ts';
import { onMessage, protocolVersion, sdkVersion } from '../src/core/bridge.ts';
import { connect, emit, getHello, invoke, onEvent, R2APError, subscribe } from '../src/core/index.ts';

const isMessage = new Ajv2020({ strict: false }).compile(readContract('bridge.schema.json') as object);

const hello = {
  t: 'hello',
  protocol: '1.0',
  engine: '0.1.0',
  plugin: { id: 'com.vendor.test', name: 'Test', version: '1.0.0', kind: 'effect' },
  host: { name: null, version: null, format: 'clap', os: 'macos', offline: false },
  audio: null,
  frameRate: 60,
  parameters: [],
  streams: [{ id: 'spectrum', kind: 'spectrum', size: 2048 }],
  resources: [],
  ui: {},
};

const page = Object.assign(new EventTarget(), {
  hidden: false,
  alerts: [] as string[],
  createElement: () => ({ style: {}, setAttribute() {}, textContent: '' }),
  documentElement: { append: (box: { textContent: string }) => page.alerts.push(box.textContent) },
});
let frames: (() => void)[] = [];
const world = globalThis as Record<string, any>;

/** An engine that keeps what it gets. Every message in both directions has to fit the schema. */
class Engine {
  sent: Record<string, any>[] = [];
  send = (text: string) => {
    const message = JSON.parse(text);
    expect([message, isMessage(message)]).toEqual([message, true]);
    this.sent.push(message);
  };
  receive = (_text: string) => {};
  say(message: object) {
    const full = { v: 1, ...message };
    expect([full, isMessage(full)]).toEqual([full, true]);
    this.receive(JSON.stringify(full));
  }
  /** What came since the last time, without the version. */
  take() {
    return this.sent.splice(0).map(({ v: _, ...rest }) => rest);
  }
}

let engine: Engine;
let errors: ReturnType<typeof spyOn>;
const cleanups: (() => void)[] = [];

function draw() {
  for (const callback of frames.splice(0)) callback();
}

function greet() {
  engine.say(hello);
  return engine.take();
}

beforeEach(() => {
  world['document'] = page;
  world['requestAnimationFrame'] = (callback: () => void) => frames.push(callback);
  page.hidden = false;
  page.alerts = [];
  frames = [];
  engine = world['__react2ap'] = new Engine();
  errors = spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  delete world['__react2ap'];
  getHello(); // Notices that the engine is gone.
  delete world['document'];
  delete world['requestAnimationFrame'];
  errors.mockRestore();
});

const codeOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 'no error',
    (error) => (error instanceof R2APError ? error.code : error),
  );

test('the versions are those of the package and the engine', () => {
  expect(sdkVersion).toBe(packageInfo.version);
  expect(protocolVersion).toBe((readContract('versions.json') as { protocol: string }).protocol);
});

test('connect says ready once and gives the newest hello', async () => {
  const both = Promise.all([connect(), connect()]);
  expect(engine.take()).toEqual([{ t: 'ready', protocol: protocolVersion, sdk: sdkVersion }]);
  expect(getHello()).toBeNull();
  greet();
  const { t: _, ...content } = hello;
  expect<unknown>(await both).toEqual([content, content]);
  engine.say({ ...hello, engine: '0.1.1' });
  expect((await connect()).engine).toBe('0.1.1');
  expect(engine.take()).toEqual([]);
});

test('what is sent before hello waits and keeps its order', async () => {
  emit('param.begin', { id: 'level' });
  const presets = invoke('preset.list', {});
  cleanups.push(subscribe('midi', () => {}));
  emit('param.end', { id: 'level' });
  expect(engine.take().map(({ t }) => t)).toEqual(['ready']);
  expect(greet()).toEqual([
    { t: 'param.begin', id: 'level' },
    { t: 'call', req: 1, method: 'preset.list', args: {} },
    { t: 'subscribe', topic: 'midi' },
    { t: 'param.end', id: 'level' },
  ]);
  engine.say({ t: 'result', req: 1, value: [] });
  expect(await presets).toEqual([]);
});

test('answers find their calls in any order', async () => {
  greetAfterConnect();
  const text = invoke('param.format', { id: 'level', value: -3 });
  const load = invoke('preset.load', { id: 'user:Warm' });
  engine.say({ t: 'error', req: 2, code: 'E_PRESET_NOT_FOUND', message: 'No such preset' });
  engine.say({ t: 'result', req: 1, value: '-3.0 dB' });
  expect(await text).toBe('-3.0 dB');
  const error = await load.catch((reason) => reason);
  expect(error).toBeInstanceOf(R2APError);
  expect([error.code, error.message, error.req]).toEqual(['E_PRESET_NOT_FOUND', 'No such preset', 2]);
});

function greetAfterConnect() {
  void connect();
  greet();
}

test('a call ends after its time or with its signal', async () => {
  greetAfterConnect();
  expect(await codeOf(invoke('preset.list', {}, { timeoutMs: 5 }))).toBe('E_TIMEOUT');
  engine.say({ t: 'result', req: 1, value: [] }); // Too late, and ignored.

  const stop = new AbortController();
  const stopped = codeOf(invoke('preset.list', {}, { signal: stop.signal }));
  stop.abort('enough');
  expect(await stopped).toBe('enough');
  engine.take();
  expect(await codeOf(invoke('preset.list', {}, { signal: stop.signal }))).toBe('enough');
  expect(engine.take()).toEqual([]);
});

test('a call that is given up before hello is not sent', async () => {
  const stop = new AbortController();
  const stopped = codeOf(invoke('preset.delete', { id: 'user:Warm' }, { signal: stop.signal }));
  stop.abort('enough');
  expect(await stopped).toBe('enough');
  engine.take();
  expect(greet()).toEqual([]);
});

test('messages above 1 MB are not sent', async () => {
  greetAfterConnect();
  const text = 'é'.repeat(600_000);
  expect(await codeOf(invoke('param.parse', { id: 'level', text }))).toBe('E_TOO_LARGE');
  expect(() => emit('ui.set', { data: { text } })).toThrow('larger than 1 MB');
  expect(engine.take()).toEqual([]);
  emit('ui.set', { data: { text: 'e'.repeat(600_000) } });
  expect(engine.take()).toHaveLength(1);
});

test('the listeners of a topic share one subscription', () => {
  greetAfterConnect();
  const got: string[] = [];
  const listener = () => got.push('same');
  const first = subscribe('transport', listener);
  const second = subscribe('transport', listener);
  expect(engine.take()).toEqual([{ t: 'subscribe', topic: 'transport' }]);
  const data = { playing: true, recording: false, bpm: 120, timeSignature: [4, 4], loop: null, beats: 0, seconds: 0 };
  engine.say({ t: 'event', name: 'transport', data });
  expect(got).toEqual(['same', 'same']);
  first();
  first();
  engine.say({ t: 'event', name: 'transport', data });
  expect(got).toHaveLength(3);
  expect(engine.take()).toEqual([]);
  second();
  second();
  expect(engine.take()).toEqual([{ t: 'unsubscribe', topic: 'transport' }]);
});

test('frames are answered after they are drawn, also when a listener fails', () => {
  greetAfterConnect();
  const got: unknown[] = [];
  cleanups.push(
    subscribe('stream:spectrum', () => {
      throw new Error('broken');
    }),
    subscribe('stream:spectrum', (data) => got.push(data)),
    subscribe('transport.position', (data) => got.push(data)),
  );
  engine.take();
  engine.say({ t: 'frame', seq: 1, data: { spectrum: { f32: 'AAAAAA==' }, transport: { beats: 1, seconds: 0.5 } } });
  expect([got, engine.take()]).toEqual([[], []]);
  draw();
  expect(got).toEqual([{ f32: 'AAAAAA==' }, { beats: 1, seconds: 0.5 }]);
  expect(engine.take()).toEqual([{ t: 'frame.ack', seq: 1 }]);
  expect(errors).toHaveBeenCalledTimes(1);
});

test('the engine learns whether the page is visible', () => {
  page.hidden = true;
  void connect();
  page.dispatchEvent(new Event('visibilitychange')); // hello has to come first.
  expect(engine.take().map(({ t }) => t)).toEqual(['ready']);
  expect(greet()).toEqual([{ t: 'ui.visible', visible: false }]);
  page.hidden = false;
  page.dispatchEvent(new Event('visibilitychange'));
  expect(engine.take()).toEqual([{ t: 'ui.visible', visible: true }]);
});

test('events and parameter changes reach their listeners', () => {
  const got: unknown[] = [];
  const stop = onEvent('latency', ({ samples }) => got.push(samples));
  cleanups.push(onMessage('params', (values) => got.push(values)));
  greet();
  engine.say({ t: 'event', name: 'latency', data: { samples: 64 } });
  engine.say({ t: 'params', values: { level: [-3, '-3.0 dB'] } });
  stop();
  engine.say({ t: 'event', name: 'latency', data: { samples: 0 } });
  expect(got).toEqual([64, { level: [-3, '-3.0 dB'] }]);
});

test('a new engine ends the calls of the old one and gets its subscriptions', async () => {
  greetAfterConnect();
  cleanups.push(subscribe('midi', () => {}));
  const lost = codeOf(invoke('resource.choose', { id: 'room' }));
  engine.say({ t: 'frame', seq: 1, data: {} });
  const old = engine;
  old.take();
  engine = world['__react2ap'] = new Engine();
  greetAfterConnect();
  expect(await lost).toBe('E_DISCONNECTED');
  draw();
  expect(old.take()).toEqual([]);

  engine = world['__react2ap'] = new Engine();
  void connect();
  engine.take();
  expect(greet()).toEqual([{ t: 'subscribe', topic: 'midi' }]);
});

test('an engine with another protocol ends the connection visibly', async () => {
  const waiting = codeOf(invoke('preset.list', {}));
  const connecting = codeOf(connect());
  engine.say({ t: 'error', code: 'E_PROTOCOL', message: 'The engine speaks 2.0' });
  expect(await waiting).toBe('E_PROTOCOL');
  expect(await connecting).toBe('E_PROTOCOL');
  expect(await codeOf(invoke('preset.list', {}))).toBe('E_PROTOCOL');
  expect(page.alerts).toHaveLength(1);
  expect(page.alerts[0]).toContain('The engine speaks 2.0');
  expect(engine.take().map(({ t }) => t)).toEqual(['ready']);
});

test('outside of a plugin, calls fail and listeners wait', async () => {
  delete world['__react2ap'];
  expect(await codeOf(connect())).toBe('E_DISCONNECTED');
  expect(await codeOf(invoke('preset.list', {}))).toBe('E_DISCONNECTED');
  cleanups.push(subscribe('midi', () => {}));
  emit('param.end', { id: 'level' });
  expect(errors).toHaveBeenCalledTimes(1);
  world['__react2ap'] = engine;
  void connect();
  engine.take();
  expect(greet()).toEqual([{ t: 'subscribe', topic: 'midi' }]);
});
