import { afterEach, beforeEach, expect, test } from 'bun:test';
import { connect } from '../src/core/index.ts';
import {
  chooseResource,
  deletePreset,
  getResource,
  getUiState,
  listPresets,
  loadPreset,
  resetResource,
  resizeWindow,
  savePreset,
  setUiState,
  subscribeResource,
} from '../src/state/index.ts';
import { closePage, type Engine, hello, openPage } from './fake-page.ts';

const room = { id: 'room', kind: 'impulse', status: 'ready', name: 'hall.wav', embedded: false };
const other = { ...room, id: 'other' };

let engine: Engine;

beforeEach(() => {
  engine = openPage();
});

afterEach(closePage);

function start(changes: object = {}) {
  void connect();
  engine.say({ ...hello, resources: [room, other], ...changes });
  engine.take();
}

test('each function calls its method', async () => {
  start();
  const warm = { id: 'user:Warm', name: 'Warm', source: 'user' };
  const size = { width: 800, height: 600 };
  const cases: [Promise<unknown>, string, object, unknown, unknown][] = [
    [listPresets(), 'preset.list', {}, [warm], [warm]],
    [loadPreset('user:Warm'), 'preset.load', { id: 'user:Warm' }, null, undefined],
    [savePreset('Warm'), 'preset.save', { name: 'Warm' }, warm, warm],
    [deletePreset('user:Warm'), 'preset.delete', { id: 'user:Warm' }, null, undefined],
    [chooseResource('room'), 'resource.choose', { id: 'room' }, null, null],
    [resetResource('room'), 'resource.reset', { id: 'room' }, room, room],
    [resizeWindow(900, 600), 'ui.resize', { width: 900, height: 600 }, size, size],
  ];
  expect(engine.take()).toEqual(cases.map(([, method, args], i) => ({ t: 'call', req: i + 1, method, args })));
  for (const [i, [promise, , , value, result]] of cases.entries()) {
    engine.say({ t: 'result', req: i + 1, value });
    expect(await promise).toEqual(result);
  }
});

test('the state of the screen goes out once, with the last value', async () => {
  start();
  expect(getUiState()).toBeUndefined();
  setUiState({ tab: 'eq' });
  const last = { tab: 'reverb' };
  setUiState(last);
  last.tab = 'changed later';
  expect(getUiState()).toEqual({ tab: 'reverb' });
  expect(engine.take()).toEqual([]);
  await Bun.sleep(300);
  expect(engine.take()).toEqual([{ t: 'ui.set', data: { tab: 'reverb' } }]);
  expect(getUiState()).toEqual({ tab: 'reverb' });
  engine.say({ ...hello, ui: { tab: 'restored' } });
  expect(getUiState()).toEqual({ tab: 'restored' });
});

test('a state set before the connection wins over the stored one', async () => {
  setUiState({ tab: 'eq' });
  await Bun.sleep(300);
  engine.take();
  engine.say({ ...hello, ui: { tab: 'old' } });
  expect(getUiState()).toEqual({ tab: 'eq' });
  await Bun.sleep(0);
  expect(engine.take()).toEqual([{ t: 'ui.set', data: { tab: 'eq' } }]);
  expect(getUiState()).toEqual({ tab: 'eq' });
});

test('a state above 256 KB is refused and changes nothing', () => {
  start({ ui: { tab: 'eq' } });
  // {"text":""} takes 12 bytes in the engine, and the engine writes each of these letters with 6.
  const most = Math.floor((256 * 1024 - 12) / 6);
  expect(() => setUiState({ text: '가'.repeat(most + 1) })).toThrow('larger than 256 KB');
  expect(getUiState()).toEqual({ tab: 'eq' });
  setUiState({ text: '가'.repeat(most) });
  expect(getUiState()).not.toEqual({ tab: 'eq' });
  // Two bytes each without the space that the engine puts after a comma, three with it.
  expect(() => setUiState({ list: Array(100_000).fill(1) })).toThrow('larger than 256 KB');
});

test('resources follow events and restored states', () => {
  expect(() => getResource('room')).toThrow('not known before the connection');
  start();
  expect<unknown>(getResource('room')).toEqual(room);
  expect(() => getResource('nothing')).toThrow("There is no resource 'nothing'");
  const got: unknown[] = [];
  const stop = subscribeResource('room', (status) => got.push(status));
  const loading = { ...room, status: 'loading', name: 'plate.wav' };
  engine.say({ t: 'event', name: 'resource', data: { ...other, status: 'missing' } });
  engine.say({ t: 'event', name: 'resource', data: loading });
  expect<unknown>(getResource('room')).toEqual(loading);
  expect(getResource('other').status).toBe('missing');
  engine.say({ ...hello, resources: [room, other] });
  stop();
  engine.say({ t: 'event', name: 'resource', data: loading });
  expect(got).toEqual([loading, room]);
});
