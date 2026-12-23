import { expect, test } from 'bun:test';
import {
  ballistics,
  binToHz,
  centerScale,
  centerUnscale,
  dbToGain,
  formatDb,
  formatHz,
  formatMs,
  gainToDb,
  hzToBin,
  hzToNote,
  logScale,
  logUnscale,
  noteName,
  noteToHz,
  peakHold,
  smoothSpectrum,
} from '../src/utils/index.ts';

test('decibels', () => {
  expect(dbToGain(-20)).toBeCloseTo(0.1);
  expect(gainToDb(10)).toBeCloseTo(20);
  expect(gainToDb(0)).toBe(-200);
  expect(gainToDb(0.0001, -60)).toBe(-60);
});

test('notes', () => {
  expect(hzToNote(440)).toBe(69);
  expect(hzToNote(noteToHz(60.5))).toBeCloseTo(60.5);
  expect(noteToHz(57, 432)).toBe(216);
  expect([60, 61, 59.6, 0, -1, 127].map(noteName)).toEqual(['C4', 'C#4', 'C4', 'C-1', 'B-2', 'G9']);
});

test('scales go both ways and stay in their range', () => {
  expect(logScale(200, 20, 2000)).toBeCloseTo(0.5);
  expect(logUnscale(0.5, 20, 2000)).toBeCloseTo(200);
  expect(centerScale(10, 0, 100, 10)).toBeCloseTo(0.5);
  expect(centerUnscale(0.5, 0, 100, 10)).toBeCloseTo(10);
  expect([logScale(1, 20, 2000), logScale(9999, 20, 2000)]).toEqual([0, 1]);
  expect([centerScale(-5, 0, 100, 10), centerScale(200, 0, 100, 10)]).toEqual([0, 1]);
  expect([logUnscale(-1, 20, 20000), logUnscale(2, 20, 20000)]).toEqual([20, 20000]);
  expect([centerUnscale(-1, 1, 100, 10), centerUnscale(2, 1, 100, 10)]).toEqual([1, 100]);
});

test('a peak stays, falls and stops at the value', () => {
  const state = { value: -200, heldMs: 0 };
  expect(peakHold(state, -6, 16)).toBe(-6);
  expect(peakHold(state, -40, 1000)).toBe(-6);
  expect(peakHold(state, -40, 500)).toBeCloseTo(-16);
  expect(peakHold(state, -40, 5000)).toBe(-40);
  expect(peakHold(state, -10, 16)).toBe(-10);
  // Only the time after the hold counts.
  expect(peakHold(state, -40, 1500)).toBeCloseTo(-20);
});

test('ballistics do not depend on the frame rate', () => {
  const times = { attackMs: 10, releaseMs: 100 };
  const once = { value: 0 };
  const often = { value: 0 };
  expect(ballistics(once, 1, 10, times)).toBeCloseTo(1 - Math.exp(-1));
  for (let i = 0; i < 10; ++i) ballistics(often, 1, 1, times);
  expect(often.value).toBeCloseTo(once.value);
  const falling = { value: 1 };
  expect(ballistics(falling, 0, 100, times)).toBeCloseTo(Math.exp(-1));
  expect(ballistics(falling, 5, 0, { attackMs: 0, releaseMs: 0 })).toBe(5);
});

test('smoothing takes the mean over a part of an octave', () => {
  const bins = Float32Array.from({ length: 64 }, (_, i) => (i === 32 ? 0 : -60));
  const out = new Float32Array(64);
  smoothSpectrum(out, bins, { octaves: 0 });
  expect(out).toEqual(bins);
  smoothSpectrum(out, bins, { octaves: 1 });
  for (let i = 0; i < 64; ++i) {
    const first = Math.round(i / Math.SQRT2);
    const last = Math.min(Math.round(i * Math.SQRT2), 63);
    const expected = first <= 32 && last >= 32 ? -60 + 60 / (last - first + 1) : -60;
    expect(out[i]).toBeCloseTo(expected, 3);
  }
});

test('bins', () => {
  expect(binToHz(2, 1024, 48000)).toBe(93.75);
  expect(hzToBin(93.75, 1024, 48000)).toBe(2);
});

test('texts are those of the engine', () => {
  expect([999.94, 999.95, 12345].map(formatHz)).toEqual(['999.9 Hz', '1.00 kHz', '12.35 kHz']);
  expect([-0.04, -0.25, 6].map(formatDb)).toEqual(['0.0 dB', '-0.3 dB', '6.0 dB']);
  expect(formatMs(1.125)).toBe('1.13 ms');
});
