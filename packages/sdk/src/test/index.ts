import type { MidiEvent } from '../core/midi.ts';
import type { ParamId, ParamValue, ResourceId } from '../core/register.ts';

export type { MidiEvent };
export { createMockBridge, type MockBridge, type MockBridgeOptions } from './mock/index.ts';

export interface TestSignal {
  signal: 'sine' | 'noise' | 'impulse' | 'silence';
  /** In Hz, for a sine. 1000 by default. */
  frequency?: number;
  seconds: number;
  /** The peak in dBFS. -12 by default. */
  level?: number;
}

export interface AudioResult {
  /** The main output, one array for each channel. Not moved by the latency. */
  output: Float32Array[];
  sampleRate: number;
  /** In samples. */
  latency: number;
  /** -200 stands for silence, here and below. */
  peakDb: number;
  rmsDb: number;
  lufs: number;
}

export interface AudioTest {
  /** The name of the file by default. */
  name?: string;
  /** A WAV, AIFF or FLAC file, relative to the test file, or a signal. Two seconds of silence by default. */
  input?: string | TestSignal;
  /** 48000 by default. */
  sampleRate?: number;
  /** 512 by default. */
  blockSize?: number;
  parameters?: { [K in ParamId]?: ParamValue<K> };
  /** Points of [seconds, value] in the order of time. */
  automation?: { [K in ParamId]?: [seconds: number, value: ParamValue<K>][] };
  midi?: MidiEvent[];
  /** Files for the resources, relative to the test file. */
  resources?: { [K in ResourceId]?: string };
  /** Smaller differences from the reference file count as none. In dBFS, -90 by default. */
  tolerance?: number;
  /** Whether to compare with a reference file. True by default, but false for a test with `expect`. */
  reference?: boolean;
  /** Throws when the result is wrong. */
  expect?: (result: AudioResult) => void | Promise<void>;
}

/** Declares a test of the plugin's sound. The default export of a `tests/*.audio.ts` file. */
export function audioTest(options: AudioTest): AudioTest {
  return options;
}
