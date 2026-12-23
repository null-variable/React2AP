import { subscribe, type StreamId } from '../core/index.ts';
import { decodeFloats, type PackedFloats } from './floats.ts';

/** In dB, one number per channel. Silence is -200. */
export interface LevelData {
  peak: number[];
  rms: number[];
}

/** In LUFS. */
export interface LoudnessData {
  momentary: number;
  shortTerm: number;
  integrated: number;
}

/** In dB, one number per channel. */
export interface ReductionData {
  reduction: number[];
}

/** What comes depends on the block: `meter`, `loudness`, or the gain reduction of a dynamics block. */
export type MeterData = LevelData | LoudnessData | ReductionData;

export interface CorrelationData {
  /** From -1 to 1. */
  value: number;
  /** The points of a goniometer: x and y in turn. */
  points: Float32Array;
}

/** What a stream sent last, unpacked. The next frame goes into the same arrays. */
interface Unpacked<T> {
  source: unknown;
  result: T | undefined;
}

const spectra = new Map<string, Unpacked<Float32Array>>();
const waveforms = new Map<string, Unpacked<Float32Array[]>>();
const correlations = new Map<string, Unpacked<CorrelationData>>();

/** Unpacks each frame once, however many listeners there are. */
function subscribeUnpacked<P, T>(
  cache: Map<string, Unpacked<T>>,
  id: string,
  unpack: (packed: P, last: T | undefined) => T,
  listener: (data: T) => void,
): () => void {
  return subscribe(`stream:${id}`, (packed) => {
    let entry = cache.get(id);
    if (!entry) cache.set(id, (entry = { source: undefined, result: undefined }));
    if (entry.source !== packed) {
      entry.result = unpack(packed as P, entry.result);
      entry.source = packed;
    }
    listener(entry.result as T);
  });
}

/**
 * Gives the level of each frequency bin in dB, evenly spaced from 0 Hz.
 * The next frame overwrites the array: copy it to keep it.
 */
export function subscribeSpectrum(id: StreamId<'spectrum'>, listener: (bins: Float32Array) => void): () => void {
  return subscribeUnpacked(spectra, id, decodeFloats, listener);
}

export function subscribeMeter(id: StreamId<'meter'>, listener: (data: MeterData) => void): () => void {
  return subscribe(`stream:${id}`, (data) => listener(data as MeterData));
}

/** Gives the samples of each channel. The next frame overwrites the arrays: copy them to keep them. */
export function subscribeWaveform(
  id: StreamId<'waveform'>,
  listener: (channels: Float32Array[]) => void,
): () => void {
  return subscribeUnpacked(waveforms, id, unpackChannels, listener);
}

/** The next frame overwrites the points: copy them to keep them. */
export function subscribeCorrelation(
  id: StreamId<'correlation'>,
  listener: (data: CorrelationData) => void,
): () => void {
  return subscribeUnpacked(correlations, id, unpackCorrelation, listener);
}

function unpackChannels(packed: PackedFloats[], last: Float32Array[] = []): Float32Array[] {
  last.length = packed.length;
  for (const [i, channel] of packed.entries()) last[i] = decodeFloats(channel, last[i]);
  return last;
}

function unpackCorrelation(
  packed: { value: number; points: PackedFloats },
  last: CorrelationData | undefined,
): CorrelationData {
  const points = decodeFloats(packed.points, last?.points);
  if (!last) return { value: packed.value, points };
  last.value = packed.value;
  last.points = points;
  return last;
}
