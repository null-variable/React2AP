import { afterEach, beforeEach, expect, test } from 'bun:test';
import {
  beginEdit,
  endEdit,
  formatValue,
  fromNormalized,
  getParameter,
  parseValue,
  setParameter,
  setParameterNormalized,
  subscribeParameter,
  toNormalized,
} from '../src/parameters/index.ts';
import { closePage, draw, type Engine, hello, openPage, world } from './fake-page.ts';

const common = { group: null, automatable: true };
const number = { ...common, type: 'float', unit: null, scale: { kind: 'linear' }, step: null };
const parameters = [
  { ...number, id: 'level', name: 'Level', unit: 'dB', min: -60, max: 12, default: 0, value: 0, text: '0.0 dB' },
  {
    ...number,
    id: 'frequency',
    name: 'Frequency',
    unit: 'Hz',
    min: 20,
    max: 20000,
    scale: { kind: 'log' },
    default: 1000,
    value: 1000,
    text: '1.00 kHz',
  },
  {
    ...number,
    id: 'time',
    name: 'Time',
    min: 0,
    max: 1000,
    scale: { kind: 'skew', center: 100 },
    step: 0.5,
    default: 100,
    value: 100,
    text: '100.00',
  },
  { ...common, type: 'int', id: 'steps', name: 'Steps', unit: null, min: -4, max: 4, default: 0, value: 0, text: '0' },
  { ...common, type: 'bool', id: 'on', name: 'On', default: false, value: false, text: 'Off' },
  {
    ...common,
    type: 'choice',
    id: 'mode',
    name: 'Mode',
    options: ['low', 'band', 'high'],
    default: 'low',
    value: 'low',
    text: 'low',
  },
];

let engine: Engine;

beforeEach(() => {
  engine = openPage();
});

afterEach(() => {
  for (const { id } of parameters) endEdit(id);
  closePage();
  delete world['__react2apParameters'];
});

function start() {
  subscribeParameter('level', () => {})();
  engine.say({ ...hello, parameters });
  engine.take();
}

const answer = (values: Record<string, [unknown, string]>) => engine.say({ t: 'params', values });

test('before the connection, the values are the defaults of the page', () => {
  world['__react2apParameters'] = parameters;
  expect(getParameter('frequency')).toMatchObject({ value: 1000, text: '1.00 kHz', editing: false });
  const changed = parameters.map((info) => (info.id === 'frequency' ? { ...info, value: 50, text: '50.0 Hz' } : info));
  engine.say({ ...hello, parameters: changed });
  expect(getParameter('frequency')).toMatchObject({ value: 50, text: '50.0 Hz' });
});

test('an unknown id is an error', () => {
  start();
  expect(() => getParameter('nothing')).toThrow("There is no parameter 'nothing'");
});

test('the state stays the same object until it changes', () => {
  start();
  const before = getParameter('level');
  expect(getParameter('level')).toBe(before);
  const got: unknown[] = [];
  const stop = subscribeParameter('level', ({ value, text }) => got.push([value, text]));
  answer({ level: [-6, '-6.0 dB'], frequency: [500, '500.0 Hz'] });
  expect(getParameter('level')).not.toBe(before);
  stop();
  answer({ level: [-7, '-7.0 dB'] });
  expect(got).toEqual([[-6, '-6.0 dB']]);
  expect(getParameter('level').value).toBe(-7);
});

test('a change shows at once and goes out once per frame', () => {
  start();
  beginEdit('level');
  setParameter('level', -1);
  setParameter('level', -2);
  setParameter('level', -3);
  expect(getParameter('level')).toMatchObject({ value: -3, editing: true });
  expect(engine.take()).toEqual([{ t: 'param.begin', id: 'level' }]);
  draw();
  expect(engine.take()).toEqual([{ t: 'param.set', id: 'level', value: -3 }]);
  setParameter('level', -4);
  endEdit('level');
  endEdit('level');
  draw();
  expect(engine.take()).toEqual([
    { t: 'param.set', id: 'level', value: -4 },
    { t: 'param.end', id: 'level' },
  ]);
  expect(getParameter('level').editing).toBe(false);
});

test('late answers do not move a control that the user holds', () => {
  start();
  beginEdit('level');
  setParameter('level', -1);
  draw();
  setParameter('level', -2.1);
  answer({ level: [-1, '-1.0 dB'] });
  expect(getParameter('level')).toMatchObject({ value: -2.1, text: '0.0 dB' });
  draw();
  answer({ level: [-1, '-1.0 dB'] });
  expect(getParameter('level').value).toBe(-2.1);
  answer({ level: [Math.fround(-2.1), '-2.1 dB'] });
  expect(getParameter('level').text).toBe('-2.1 dB');
  engine.say({ ...hello, parameters }); // A restored state waits for the end of the edit.
  expect(getParameter('level')).toMatchObject({ value: Math.fround(-2.1), editing: true });
  endEdit('level');
  answer({ level: [-20, '-20.0 dB'] });
  expect(getParameter('level')).toMatchObject({ value: -20, text: '-20.0 dB' });
});

test('an edit without beginEdit ends when no change comes', async () => {
  start();
  setParameter('level', -1);
  await Bun.sleep(200);
  setParameter('level', -2);
  await Bun.sleep(200);
  expect(getParameter('level').editing).toBe(true);
  await Bun.sleep(200);
  expect(getParameter('level').editing).toBe(false);
  expect(engine.take()).toEqual([
    { t: 'param.begin', id: 'level' },
    { t: 'param.set', id: 'level', value: -2 },
    { t: 'param.end', id: 'level' },
  ]);
});

test('beginEdit keeps an edit open that began on its own', async () => {
  start();
  setParameter('level', -1);
  beginEdit('level');
  setParameter('level', -2);
  await Bun.sleep(400);
  expect(getParameter('level').editing).toBe(true);
  endEdit('level');
  expect(engine.take().map(({ t }) => t)).toEqual(['param.begin', 'param.set', 'param.end']);
});

test('values are limited like in the engine', () => {
  start();
  const after = (id: string, value: number | boolean | string) => {
    setParameter(id, value);
    return getParameter(id).value;
  };
  expect(after('level', 100)).toBe(12);
  expect(after('time', 33.3)).toBe(33.5);
  expect(after('steps', -2.5)).toBe(-3);
  expect(after('steps', 9)).toBe(4);
  expect(after('on', true)).toBe(true);
  expect(after('mode', 'high')).toBe('high');
  expect(() => setParameter('level', NaN)).toThrow("Parameter 'level' cannot be");
  expect(() => setParameter('mode', 'loud')).toThrow('Parameter \'mode\' cannot be "loud"');
  expect(() => setParameterNormalized('level', NaN)).toThrow("Parameter 'level' cannot be at NaN");
});

test('the scales go both ways', () => {
  start();
  expect(fromNormalized('frequency', 0.5)).toBeCloseTo(Math.sqrt(20 * 20000), 6);
  expect(toNormalized('frequency', 200)).toBeCloseTo(1 / 3, 12);
  expect(fromNormalized('time', 0.5)).toBeCloseTo(100, 9);
  expect(toNormalized('time', 100)).toBeCloseTo(0.5, 12);
  expect(toNormalized('level', -24)).toBe(0.5);
  expect([fromNormalized('level', -1), fromNormalized('level', 2)]).toEqual([-60, 12]);
  for (const id of ['level', 'frequency', 'time'])
    for (const share of [0, 0.1, 0.37, 0.9, 1]) expect(toNormalized(id, fromNormalized(id, share))).toBeCloseTo(share, 9);
  setParameterNormalized('mode', 0.6);
  expect(getParameter('mode')).toMatchObject({ value: 'band', normalized: 0.5 });
  setParameterNormalized('on', 0.5);
  expect(getParameter('on')).toMatchObject({ value: true, normalized: 1 });
});

test('the engine writes and reads the texts', async () => {
  start();
  const text = formatValue('level', -3);
  const value = parseValue('frequency', '2k');
  expect(engine.take()).toEqual([
    { t: 'call', req: 1, method: 'param.format', args: { id: 'level', value: -3 } },
    { t: 'call', req: 2, method: 'param.parse', args: { id: 'frequency', text: '2k' } },
  ]);
  engine.say({ t: 'result', req: 1, value: '-3.0 dB' });
  engine.say({ t: 'result', req: 2, value: 2000 });
  expect([await text, await value]).toEqual(['-3.0 dB', 2000]);
});
