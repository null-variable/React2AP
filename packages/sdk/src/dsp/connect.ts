import type { Node, SettingInput } from '../core/index.ts';
import { markOrigin } from '../core/origin.ts';
import type { Mod, Setting } from './setting.ts';

/** Connects nodes one after another. An empty chain passes its input on. */
export function chain(...nodes: Node[]): Node {
  return { kind: 'chain', nodes };
}

/** Feeds the same input to every node and adds their outputs. */
export function parallel(...nodes: Node[]): Node {
  return { kind: 'parallel', nodes };
}

export interface MixOptions {
  id?: string;
  /** The share of the wet signal in %, 100 by default. */
  amount?: Setting<number> | Mod;
  law?: Setting<'linear' | 'equalPower'>;
}

/** Blends the input with the output of `wet`. */
export function mix(wet: Node, { id, ...settings }: MixOptions = {}): Node {
  return markOrigin({ kind: 'branches', type: 'mix', id, settings: { ...settings }, branches: [wet] });
}

export interface SplitOptions {
  id?: string;
  /** Where the bands meet, from low to high. One less than there are bands. */
  frequencies: readonly Setting<number>[];
  slope?: Setting<'12' | '24' | '48' | 12 | 24 | 48>;
  phase?: Setting<'minimum' | 'linear'>;
}

/** Splits the input into frequency bands, from low to high, and adds their outputs. */
export function split({ id, frequencies, ...rest }: SplitOptions, ...bands: Node[]): Node {
  const settings: Record<string, SettingInput | undefined> = { bands: bands.length };
  frequencies.forEach((frequency, index) => {
    settings[`split${index + 1}`] = frequency;
  });
  return markOrigin({ kind: 'branches', type: 'crossover', id, settings: { ...settings, ...rest }, branches: bands });
}

/** Runs only the branch that `index` picks: a number from 0, or a parameter. */
export function select(index: Setting<number>, ...branches: Node[]): Node {
  return markOrigin({ kind: 'branches', type: 'select', settings: { inputs: branches.length, index }, branches });
}

export interface FeedbackOptions {
  id?: string;
  /** In %, 50 by default. A negative amount inverts the signal. */
  amount?: Setting<number> | Mod;
  /** Keeps the loop from growing without end. On by default. */
  limit?: Setting<boolean>;
}

/** Feeds the output of `loop` back into its input. The loop needs a delay of at least 32 samples. */
export function feedback(loop: Node, { id, ...settings }: FeedbackOptions = {}): Node {
  return markOrigin({ kind: 'nested', type: 'feedback', id, settings: { ...settings }, inner: loop });
}

export interface OversampleOptions {
  id?: string;
  filter?: Setting<'minimum' | 'linear'>;
}

/** Runs `inner` at a multiple of the sample rate. */
export function oversample(
  factor: Setting<'1' | '2' | '4' | '8' | '16' | 1 | 2 | 4 | 8 | 16>,
  inner: Node,
  { id, ...settings }: OversampleOptions = {},
): Node {
  return markOrigin({ kind: 'nested', type: 'oversample', id, settings: { factor, ...settings }, inner });
}

export interface VoicesOptions {
  id?: string;
  /** What one voice plays. Modulation sources used only in here are made once for each voice. */
  voice: Node;
  /** Modulation sources that all voices have in common, even if only `voice` uses them. */
  shared?: readonly Node[];
  /** The most notes at once, 1 to 64, default 16. */
  count?: number;
  mode?: Setting<'poly' | 'mono' | 'legato'>;
  /** How long the pitch takes to the next note, 0 to 5000 ms. */
  glideMs?: Setting<number>;
  /** The voice that a new note takes when all are in use. */
  steal?: Setting<'oldest' | 'quietest'>;
  /** Voices for each note, 1 to 8. Must not be larger than `count`. */
  unison?: number;
  /** From the lowest to the highest copy, 0 to 100 cents, default 20. */
  unisonDetune?: Setting<number>;
  /** 0 to 100 %, default 50. */
  unisonSpread?: Setting<number>;
  /** 0 to 48 semitones, default 2. */
  bendRange?: Setting<number>;
  mpe?: boolean;
}

/** Plays each note with its own copy of `voice`. Only for instruments. */
export function voices({ id, voice, shared, ...settings }: VoicesOptions): Node {
  return markOrigin({ kind: 'nested', type: 'voices', id, settings: { ...settings }, inner: voice, shared });
}

/** The signal of the input bus with the id `sidechain`. */
export function sidechain(): Node {
  return { kind: 'sidechain' };
}

/** Ends a chain and sends its signal to an output bus other than the main one. */
export function output(bus: string): Node {
  return { kind: 'output', bus };
}
