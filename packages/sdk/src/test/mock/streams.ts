// Made-up analysis data in the shapes that the blocks send.
import type { StreamKind } from '../../core/index.ts';

export interface Stream {
  id: string;
  node: string;
  kind: StreamKind;
  size?: number;
}

export interface StreamNode {
  id: string;
  type: string;
  settings: Record<string, { const?: unknown }>;
}

/** Gives the data at a time in seconds. */
export type Signal = (seconds: number) => unknown;

const channels = [0, 1];

/** Goes from -1 to 1 and back, `hz` times in a second. */
const wave = (seconds: number, hz: number, phase = 0) => Math.sin(2 * Math.PI * hz * seconds + phase);

export function makeSignal({ kind, size = 2048 }: Stream, node: StreamNode | undefined, sampleRate: number): Signal {
  const setting = (name: string, standard: number) => {
    const value = node?.settings[name]?.const;
    return typeof value === 'number' ? value : standard;
  };
  switch (kind) {
    case 'spectrum':
      return makePinkNoise(size / 2);
    case 'meter':
      return makeMeter(node?.type);
    case 'waveform':
      return makeWaveform(Math.max(1, Math.round((setting('length', 50) * sampleRate) / 1000)), setting('points', 512));
    case 'correlation':
      return makeCorrelation(setting('points', 1024));
    case 'modValue':
      return (seconds) => wave(seconds, 0.5);
  }
}

function makePinkNoise(length: number): Signal {
  const target = (bin: number) => -24 - 10 * Math.log10(bin + 1) + 24 * (Math.random() - 0.5);
  const bins = Float32Array.from({ length }, (_, bin) => target(bin));
  return () => {
    for (let bin = 0; bin < length; ++bin) bins[bin]! += (target(bin) - bins[bin]!) * 0.2;
    return bins;
  };
}

function makeMeter(type: string | undefined): Signal {
  if (type === 'loudness')
    return (seconds) => ({
      momentary: -16 + 4 * wave(seconds, 0.5),
      shortTerm: -16 + 2 * wave(seconds, 0.1),
      integrated: -16,
    });
  if (type === undefined || type === 'meter')
    return (seconds) => {
      const peak = channels.map((channel) => -12 + 6 * wave(seconds, 0.5, channel));
      return { peak, rms: peak.map((level) => level - 3) };
    };
  return (seconds) => ({ reduction: channels.map((channel) => 3 + 3 * wave(seconds, 0.5, channel)) });
}

/** Three periods of a sine. Long pictures have the minimum and the maximum of each stretch, as from the `scope` block. */
function makeWaveform(samples: number, points: number): Signal {
  const isPacked = samples > points;
  const entries = isPacked ? Math.floor(points / 2) : samples;
  const at = (entry: number, channel: number) => Math.sin((6 * Math.PI * entry) / entries + channel / 2);
  return (seconds) => {
    const level = 0.5 + 0.3 * wave(seconds, 0.5);
    return channels.map((channel) => {
      if (!isPacked) return Float32Array.from({ length: entries }, (_, entry) => level * at(entry, channel));
      const picture = new Float32Array(entries * 2);
      for (let entry = 0; entry < entries; ++entry) {
        const ends = [level * at(entry, channel), level * at(entry + 1, channel)] as const;
        picture[entry * 2] = Math.min(...ends);
        picture[entry * 2 + 1] = Math.max(...ends);
      }
      return picture;
    });
  };
}

/** Two sines whose distance changes. */
function makeCorrelation(count: number): Signal {
  return (seconds) => {
    const distance = 0.8 + 0.7 * wave(seconds, 0.2);
    const points = new Float32Array(count * 2);
    for (let i = 0; i < count; ++i) {
      const left = 0.5 * Math.sin((2 * Math.PI * i) / count);
      const right = 0.5 * Math.sin((2 * Math.PI * i) / count + distance);
      points[i * 2] = (right - left) / 2;
      points[i * 2 + 1] = (left + right) / 2;
    }
    return { value: Math.cos(distance), points };
  };
}

/** Writes the arrays of floats as they are in messages. */
export function pack(data: unknown): unknown {
  if (data instanceof Float32Array) {
    let bytes = '';
    for (const byte of new Uint8Array(data.buffer, data.byteOffset, data.byteLength)) bytes += String.fromCharCode(byte);
    return { f32: btoa(bytes) };
  }
  if (Array.isArray(data)) return data.map(pack);
  if (typeof data !== 'object' || data === null) return data;
  return Object.fromEntries(Object.entries(data).map(([name, value]) => [name, pack(value)]));
}
