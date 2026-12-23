import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import type { Root } from 'react-dom/client';
import type { MidiEvent } from '../src/core/index.ts';
import {
  useHostInfo,
  useMidi,
  useParameter,
  useParameterDrag,
  usePluginState,
  usePreset,
  useResource,
  useSpectrum,
  useTransport,
  type DragOptions,
} from '../src/react/index.ts';
import { closePage, draw, type Engine, hello, openPage, world } from './fake-page.ts';

const browser = new Window();
world['window'] = browser;
world['document'] = browser.document;
world['IS_REACT_ACT_ENVIRONMENT'] = true;
// React looks for the browser when it is loaded.
const { act, createElement, Suspense } = await import('react');
const { createRoot } = await import('react-dom/client');

const float = {
  id: 'level', type: 'float', name: 'Level', group: null, unit: null, min: 0, max: 100, scale: { kind: 'linear' },
  step: null, default: 50, automatable: true, value: 50, text: '50',
};
const mode = {
  id: 'mode', type: 'choice', name: 'Mode', group: null, options: ['a', 'b', 'c'], default: 'a', automatable: true,
  value: 'a', text: 'a',
};
const room = { id: 'room', kind: 'impulse', status: 'ready', name: 'hall.wav', embedded: false };
const full = { ...hello, parameters: [float, mode], resources: [room] };

let engine: Engine;
let root: Root;
let container: HTMLElement;

beforeEach(() => {
  engine = openPage();
  world['document'] = browser.document;
  container = browser.document.createElement('div') as unknown as HTMLElement;
  browser.document.body.append(container as never);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  closePage();
});

/** Renders a component that uses the hook. Gives every result, the newest last. */
async function show<T>(useHook: () => T, changes: object = {}): Promise<T[]> {
  const results: T[] = [];
  const Screen = () => {
    results.push(useHook());
    return null;
  };
  await act(async () => root.render(createElement(Suspense, { fallback: 'waiting' }, createElement(Screen))));
  await act(async () => engine.say({ ...full, ...changes }));
  engine.take();
  return results;
}

const say = (message: object) => act(async () => engine.say(message));

test('a hook without a value waits for the engine', async () => {
  const results: string[] = [];
  const Screen = () => {
    results.push(useHostInfo().format);
    return 'ready';
  };
  await act(async () => root.render(createElement(Suspense, { fallback: 'waiting' }, createElement(Screen))));
  expect(container.textContent).toBe('waiting');
  await say(full);
  expect(container.textContent).toBe('ready');
  expect(results).toEqual(['clap']);
});

test('useParameter follows only its own parameter and sets it', async () => {
  const results = await show(() => useParameter('level'));
  const [value, setValue, info] = results.at(-1)!;
  expect(value).toBe(50);
  expect(info).toMatchObject({ min: 0, max: 100, defaultValue: 50, unit: null, options: [], normalized: 0.5 });
  const renders = results.length;
  await say({ t: 'params', values: { mode: ['b', 'b'] } });
  expect(results).toHaveLength(renders);
  await say({ t: 'params', values: { level: [25, '25'] } });
  expect(results.at(-1)![0]).toBe(25);
  expect(results.at(-1)![2].text).toBe('25');
  expect(results.at(-1)![1]).toBe(setValue);
  await act(async () => setValue(120));
  expect(results.at(-1)![0]).toBe(100);
  await act(async () => results.at(-1)![2].reset());
  expect(results.at(-1)![0]).toBe(50);
  draw();
  expect(engine.take()).toEqual([
    { t: 'param.begin', id: 'level' },
    { t: 'param.set', id: 'level', value: 50 },
  ]);
  await act(async () => Bun.sleep(320));
});

type Fields = Record<string, unknown>;

/** Shows a slider and gives a function that sends it events. */
async function showSlider(id: string, options?: DragOptions) {
  let last!: ReturnType<typeof useParameterDrag>;
  const Slider = () => {
    last = useParameterDrag(id, options);
    return createElement('div', last.bind);
  };
  await act(async () => root.render(createElement(Suspense, null, createElement(Slider))));
  await act(async () => engine.say(full));
  engine.take();
  const element = container.querySelector('[role=slider]') as unknown as {
    setPointerCapture(id: number): void;
    getAttribute(name: string): string | null;
    dispatchEvent(event: unknown): boolean;
  };
  element.setPointerCapture = () => {};
  const fire = async (kind: 'Pointer' | 'Keyboard' | 'Wheel' | 'Mouse', type: string, fields: Fields = {}) => {
    const event = new browser[`${kind}Event`](type, { bubbles: true, cancelable: true });
    // Not every field is part of what happy-dom takes.
    for (const [name, value] of Object.entries(fields)) Object.defineProperty(event, name, { value });
    await act(async () => void element.dispatchEvent(event));
    return event;
  };
  return { element, fire, last: () => last };
}

test('a drag is one edit', async () => {
  const { element, fire, last } = await showSlider('level');
  const at = (clientY: number, shiftKey = false) => ({ pointerId: 1, button: 0, clientX: 0, clientY, shiftKey });
  await fire('Pointer', 'pointerdown', at(100));
  expect(last().dragging).toBe(true);
  await fire('Pointer', 'pointermove', at(60));
  expect(last().value).toBeCloseTo(70);
  await fire('Pointer', 'pointermove', at(40, true));
  expect(last().value).toBeCloseTo(71);
  await fire('Pointer', 'pointermove', { ...at(0), pointerId: 2 });
  expect(last().value).toBeCloseTo(71);
  await fire('Pointer', 'pointermove', at(-1000));
  expect(last().value).toBe(100);
  await fire('Pointer', 'pointermove', at(-980));
  expect(last().value).toBeCloseTo(90);
  await fire('Pointer', 'pointerup', at(-980));
  expect(last().dragging).toBe(false);
  expect(element.getAttribute('aria-valuemax')).toBe('100');
  const sent = engine.take();
  expect(sent.map(({ t }) => t)).toEqual(['param.begin', 'param.set', 'param.end']);
  expect(sent[1]!['value']).toBeCloseTo(90);
  await fire('Mouse', 'dblclick');
  expect(last().value).toBe(50);
});

test('a control that goes away during a drag ends the edit', async () => {
  const { fire } = await showSlider('level');
  await fire('Pointer', 'pointerdown', { pointerId: 1, button: 0, clientX: 0, clientY: 0 });
  await act(async () => root.render(null));
  expect(engine.take().map(({ t }) => t)).toEqual(['param.begin', 'param.end']);
});

test('keys and the wheel move by steps', async () => {
  const { fire, last } = await showSlider('mode');
  expect((await fire('Keyboard', 'keydown', { key: 'ArrowUp' })).defaultPrevented).toBe(true);
  expect(last().value).toBe(1);
  await fire('Keyboard', 'keydown', { key: 'End' });
  expect(last().value).toBe(2);
  await fire('Keyboard', 'keydown', { key: 'PageDown' });
  expect(last().value).toBe(1);
  expect((await fire('Keyboard', 'keydown', { key: 'a' })).defaultPrevented).toBe(false);
  await fire('Keyboard', 'keydown', { key: 'ArrowUp', ctrlKey: true });
  expect(last().value).toBe(1);
  expect((await fire('Wheel', 'wheel', { deltaY: 100, deltaX: 0, deltaMode: 0 })).defaultPrevented).toBe(true);
  expect(last().value).toBe(0);
  await act(async () => Bun.sleep(320));
});

test('useSpectrum calls the newest function and does not render', async () => {
  const drawn: [number[], number][] = [];
  const results = await show(() => useSpectrum('spectrum', (bins, dt) => drawn.push([[...bins], dt])));
  const renders = results.length;
  const f32 = Buffer.from(new Float32Array([-10, -20]).buffer).toString('base64');
  for (const seq of [1, 2]) {
    await say({ t: 'frame', seq, data: { spectrum: { f32 } } });
    await act(async () => draw());
    await Bun.sleep(5);
  }
  expect(drawn.map(([bins]) => bins)).toEqual([[-10, -20], [-10, -20]]);
  expect(drawn[0]![1]).toBe(0);
  expect(drawn[1]![1]).toBeGreaterThan(0);
  expect(results).toHaveLength(renders);
  engine.take();
  await act(async () => root.render(null));
  expect(engine.take()).toEqual([{ t: 'unsubscribe', topic: 'stream:spectrum' }]);
});

test('useHostInfo and useTransport render on changes', async () => {
  const audio = { sampleRate: 48000, maxBlockSize: 512, latency: 0 };
  const results = await show(() => [useHostInfo(), useTransport()] as const, { audio });
  await say({ t: 'event', name: 'latency', data: { samples: 64 } });
  expect(results.at(-1)![0]).toMatchObject({ format: 'clap', sampleRate: 48000, latency: 64 });
  const transport = {
    playing: true, recording: false, bpm: 120, timeSignature: [4, 4], loop: null, beats: 1, seconds: 0.5,
  };
  await say({ t: 'event', name: 'transport', data: transport });
  expect<unknown>(results.at(-1)![1]).toEqual(transport);
});

test('useMidi listens and sends', async () => {
  const got: MidiEvent[][] = [];
  const results = await show(() => useMidi((events) => got.push(events)));
  await say({ t: 'event', name: 'midi', data: { events: [[0, 144, 60, 100]] } });
  expect(got).toEqual([[[0, 144, 60, 100]]]);
  results.at(-1)!.send([[0, 128, 60, 0]]);
  expect(engine.take()).toEqual([{ t: 'midi.send', events: [[0, 128, 60, 0]] }]);
});

test('usePreset knows the current preset until another state comes', async () => {
  const warm = { id: 'user:Warm', name: 'Warm', source: 'user' };
  let req = 0;
  const answer = (value: unknown) => say({ t: 'result', req: ++req, value });
  const results = await show(() => usePreset());
  await answer([warm]);
  expect<unknown>(results.at(-1)!.presets).toEqual([warm]);
  expect(results.at(-1)!.current).toBeNull();
  let done!: Promise<unknown>;
  await act(async () => void (done = results.at(-1)!.load('user:Warm')));
  await say(full);
  await answer(null);
  await act(async () => done);
  expect<unknown>(results.at(-1)!.current).toEqual(warm);
  const audio = { sampleRate: 96000, maxBlockSize: 512, latency: 0 };
  await say({ ...full, audio });
  expect<unknown>(results.at(-1)!.current).toEqual(warm);
  await say({ ...full, audio });
  expect(results.at(-1)!.current).toBeNull();
  await act(async () => void (done = results.at(-1)!.save('Warm')));
  await answer(warm);
  await answer([warm]);
  await act(async () => done);
  expect<unknown>(results.at(-1)!.current).toEqual(warm);
});

test('usePluginState keeps the other keys and renders only for its own', async () => {
  const ui = { tab: 'eq', size: { width: 10 } };
  const results = await show(() => usePluginState('size', { width: 1 }), { ui });
  expect(results).toEqual([[{ width: 10 }, expect.any(Function)]]);
  const { setUiState, getUiState } = await import('../src/state/index.ts');
  await act(async () => setUiState({ ...ui, tab: 'reverb' }));
  expect(results).toHaveLength(1);
  await act(async () => results[0]![1](({ width }) => ({ width: width + 1 })));
  expect(results.at(-1)![0]).toEqual({ width: 11 });
  expect<unknown>(getUiState()).toEqual({ tab: 'reverb', size: { width: 11 } });
  await act(async () => Bun.sleep(300));
  await say({ ...full, ui: {} });
  expect(results.at(-1)![0]).toEqual({ width: 1 });
});

test('useResource follows the resource', async () => {
  const results = await show(() => useResource('room'));
  expect<unknown>(results.at(-1)![0]).toEqual(room);
  await say({ t: 'event', name: 'resource', data: { ...room, status: 'missing' } });
  expect(results.at(-1)![0].status).toBe('missing');
  void results.at(-1)![1].reset();
  expect(engine.take()).toEqual([{ t: 'call', req: 1, method: 'resource.reset', args: { id: 'room' } }]);
  await say({ t: 'result', req: 1, value: room });
});
