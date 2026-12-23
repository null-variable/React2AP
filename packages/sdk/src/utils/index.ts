export const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);

export const dbToGain = (db: number): number => 10 ** (db / 20);

/** Silence gives the floor. */
export const gainToDb = (gain: number, floor = -200): number =>
  gain > 0 ? Math.max(20 * Math.log10(gain), floor) : floor;

/** The MIDI note number, with a fraction between two notes. */
export const hzToNote = (hz: number, a4 = 440): number => 69 + 12 * Math.log2(hz / a4);

export const noteToHz = (note: number, a4 = 440): number => a4 * 2 ** ((note - 69) / 12);

const noteNames = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

/** The name of the nearest note. 60 is C4. */
export function noteName(note: number): string {
  const nearest = Math.round(note);
  const octave = Math.floor(nearest / 12);
  return `${noteNames[nearest - octave * 12]}${octave - 1}`;
}

/** The place of a value on a logarithmic scale, from 0 to 1. */
export const logScale = (value: number, min: number, max: number): number =>
  clamp(Math.log(clamp(value, min, max) / min) / Math.log(max / min), 0, 1);

export function logUnscale(normalized: number, min: number, max: number): number {
  const share = clamp(normalized, 0, 1);
  return share === 1 ? max : min * (max / min) ** share; // Rounding could miss max.
}

/** The power that puts the center at 0.5. */
const centerPower = (min: number, max: number, center: number) =>
  Math.log(0.5) / Math.log((center - min) / (max - min));

/** The place of a value on a scale with `center` in the middle, from 0 to 1. */
export const centerScale = (value: number, min: number, max: number, center: number): number =>
  clamp(((clamp(value, min, max) - min) / (max - min)) ** centerPower(min, max, center), 0, 1);

export function centerUnscale(normalized: number, min: number, max: number, center: number): number {
  const share = clamp(normalized, 0, 1);
  return share === 1 ? max : min + (max - min) * share ** (1 / centerPower(min, max, center));
}

/** Starts as `{ value: -200, heldMs: 0 }`. */
export interface PeakHoldState {
  /** In dB. */
  value: number;
  heldMs: number;
}

/** Keeps the highest level in dB for a while and then lets it fall. Changes the state and returns the level to show. */
export function peakHold(
  state: PeakHoldState,
  value: number,
  dtMs: number,
  { holdMs = 1000, decayDbPerS = 20 }: { holdMs?: number; decayDbPerS?: number } = {},
): number {
  if (value >= state.value) {
    state.value = value;
    state.heldMs = 0;
    return value;
  }
  state.heldMs += dtMs;
  const fallingMs = clamp(state.heldMs - holdMs, 0, dtMs);
  state.value = Math.max(value, state.value - (decayDbPerS * fallingMs) / 1000);
  return state.value;
}

/** Starts with the value to show first, such as `{ value: -200 }`. */
export interface BallisticsState {
  value: number;
}

/**
 * Follows a value like the needle of a meter: after the attack or release time, 63% of the way is done. Changes the
 * state and returns the value to show.
 */
export function ballistics(
  state: BallisticsState,
  value: number,
  dtMs: number,
  { attackMs, releaseMs }: { attackMs: number; releaseMs: number },
): number {
  const timeMs = value > state.value ? attackMs : releaseMs;
  if (timeMs > 0) state.value += (value - state.value) * (1 - Math.exp(-dtMs / timeMs));
  else state.value = value;
  return state.value;
}

/** Writes the mean of the levels in dB around each bin, over a part of an octave. `out` must be another array. */
export function smoothSpectrum(out: Float32Array, bins: Float32Array, { octaves }: { octaves: number }): void {
  const reach = 2 ** (octaves / 2);
  let from = 0;
  let to = 0; // Not included.
  let sum = 0;
  for (let i = 0; i < bins.length; ++i) {
    const last = Math.min(Math.round(i * reach), bins.length - 1);
    const first = Math.round(i / reach);
    while (to <= last) sum += bins[to++]!;
    while (from < first) sum -= bins[from++]!;
    out[i] = sum / (to - from);
  }
}

export const binToHz = (index: number, fftSize: number, sampleRate: number): number => (index * sampleRate) / fftSize;

/** With a fraction between two bins. */
export const hzToBin = (hz: number, fftSize: number, sampleRate: number): number => (hz * fftSize) / sampleRate;

/** Halves go away from zero, as in the engine. Never "-0.0". */
function fixed(value: number, decimals: number): string {
  const unit = 10 ** decimals;
  const rounded = (Math.sign(value) * Math.round(Math.abs(value) * unit)) / unit;
  return (rounded === 0 ? 0 : rounded).toFixed(decimals);
}

// The same texts as the engine makes for parameters with these units.

/** What rounds to 1000.0 Hz already counts as 1 kHz. */
export const formatHz = (hz: number): string => (hz >= 999.95 ? `${fixed(hz / 1000, 2)} kHz` : `${fixed(hz, 1)} Hz`);

export const formatDb = (db: number): string => `${fixed(db, 1)} dB`;

export const formatMs = (ms: number): string => `${fixed(ms, 2)} ms`;
