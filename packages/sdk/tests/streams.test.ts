import { afterEach, beforeEach, expect, test } from 'bun:test';
import { connect } from '../src/core/index.ts';
import {
  subscribeCorrelation,
  subscribeMeter,
  subscribeSpectrum,
  subscribeWaveform,
  type CorrelationData,
  type MeterData,
} from '../src/dsp/index.ts';
import { decodeFloats } from '../src/dsp/floats.ts';
import { closePage, draw, type Engine, hello, openPage } from './fake-page.ts';

let engine: Engine;
let seq = 0;

beforeEach(() => {
  engine = openPage();
  seq = 0;
  void connect();
  engine.say(hello);
  engine.take();
});

afterEach(closePage);

const pack = (...numbers: number[]) => ({
  f32: Buffer.from(new Float32Array(numbers).buffer).toString('base64'),
});

function frame(data: object) {
  engine.say({ t: 'frame', seq: ++seq, data });
  draw();
}

test('floats of every length come back as they were', () => {
  for (let length = 0; length <= 9; ++length) {
    const numbers = Array.from({ length }, (_, i) => Math.fround(Math.sin(i + 1) * 10 ** (i - 4)));
    expect([...decodeFloats(pack(...numbers))]).toEqual(numbers);
  }
});

test('a spectrum is decoded once per frame into the same array', () => {
  const first: Float32Array[] = [];
  const second: Float32Array[] = [];
  const stopFirst = subscribeSpectrum('spectrum', (bins) => {
    first.push(bins);
    bins[1] = 7; // Seen by the second listener only when both get the same decoding.
  });
  const stopSecond = subscribeSpectrum('spectrum', (bins) => {
    second.push(bins);
    expect(bins[1]).toBe(7);
  });
  expect(engine.take()).toEqual([{ t: 'subscribe', topic: 'stream:spectrum' }]);
  frame({ spectrum: pack(-200, -20, -3.5) });
  expect([...first[0]!]).toEqual([-200, 7, -3.5]);
  frame({ spectrum: pack(-10, -20, -30) });
  expect([...first[1]!]).toEqual([-10, 7, -30]);
  expect(first[1]).toBe(first[0]!);
  expect(second).toHaveLength(2);
  expect(second[1]).toBe(first[0]!);
  frame({ spectrum: pack(-1, -2) });
  expect([...first[2]!]).toEqual([-1, 7]);
  engine.take();
  stopFirst();
  stopSecond();
  expect(engine.take()).toEqual([{ t: 'unsubscribe', topic: 'stream:spectrum' }]);
});

test('waveforms keep an array for each channel', () => {
  const got: Float32Array[][] = [];
  const stop = subscribeWaveform('wave', (channels) => got.push([...channels]));
  frame({ wave: [pack(1, 2), pack(3, 4)] });
  frame({ wave: [pack(5, 6), pack(7, 8)] });
  expect(got[1]!.map((channel) => [...channel])).toEqual([[5, 6], [7, 8]]);
  expect(got[1]![0]).toBe(got[0]![0]!);
  expect(got[1]![1]).toBe(got[0]![1]!);
  frame({ wave: [pack(9, 10)] });
  expect(got[2]!.map((channel) => [...channel])).toEqual([[9, 10]]);
  stop();
});

test('correlations and meters come as the engine sends them', () => {
  const correlations: [number, number[]][] = [];
  const arrays = new Set<Float32Array>();
  const meters: MeterData[] = [];
  const stops = [
    subscribeCorrelation('phase', ({ value, points }: CorrelationData) => {
      correlations.push([value, [...points]]);
      arrays.add(points);
    }),
    subscribeMeter('level', (data) => meters.push(data)),
  ];
  const level = { peak: [-3, -4], rms: [-10, -200] };
  const reduction = { reduction: [-2.5] };
  frame({ phase: { value: 0.5, points: pack(0.25, -0.5) }, level });
  frame({ phase: { value: -1, points: pack(1, -1) }, level: reduction });
  expect(correlations).toEqual([[0.5, [0.25, -0.5]], [-1, [1, -1]]]);
  expect(arrays.size).toBe(1);
  expect(meters).toEqual([level, reduction]);
  for (const stop of stops) stop();
});
