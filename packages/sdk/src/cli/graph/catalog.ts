import type { StreamKind } from '../../core/index.ts';

/** The engine's `contracts/blocks.json`. */
export interface Catalog {
  catalogVersion: string;
  blocks: Record<string, BlockSpec>;
}

export type PortKind = 'audio' | 'midi';

export interface BlockSpec {
  versions: number[];
  ports: Record<string, PortKind>;
  settings: Record<string, SettingSpec>;
  /** The setting that decides how many numbered settings and ports there are. */
  countSetting?: string;
  portMinCounts?: Record<string, number>;
  /** The range of a modulation source: 0 to 1, or -1 to 1. Missing when the block is none. */
  modSource?: 'unipolar' | 'bipolar';
}

export interface SettingSpec {
  kind: 'float' | 'int' | 'bool' | 'choice' | 'string' | 'table' | 'resource';
  accepts: ('const' | 'param' | 'beats' | 'mod' | 'resource')[];
  unit?: string | null;
  min?: number;
  max?: number;
  scale?: { kind: 'linear' | 'log' };
  options?: string[];
  /** The kind of file a resource setting takes. */
  resourceKind?: 'impulse' | 'sample' | 'wavetable';
  /** Null when the engine works it out. Missing when the setting is required. */
  default?: number | boolean | string | number[] | null;
  minLength?: number;
  maxLength?: number;
  /** Changes the latency of the plugin. */
  latency?: boolean;
  /** Takes the position of a choice parameter's option as its number. */
  choiceIndex?: boolean;
  /** The setting exists from this count on. */
  minCount?: number;
}

// Own properties only, so that names such as "constructor" are unknown.
export function lookUp<T>(record: Record<string, T> | undefined, name: string): T | undefined {
  return record && Object.hasOwn(record, name) ? record[name] : undefined;
}

export function isOutputPort(port: string): boolean {
  return /^(out|midiOut|band\d+)$/.test(port);
}

const analysisStreams: Record<string, StreamKind> = {
  analyzer: 'spectrum',
  meter: 'meter',
  loudness: 'meter',
  scope: 'waveform',
  correlation: 'correlation',
};

const dynamicsBlocks = ['compressor', 'limiter', 'gate', 'transient', 'dynamicEq'];

export function isAnalysisBlock(type: string): boolean {
  return Object.hasOwn(analysisStreams, type);
}

export function isDynamicsBlock(type: string): boolean {
  return dynamicsBlocks.includes(type);
}

/** The kind of data a block sends to the screen. Dynamics blocks send their gain reduction. */
export function streamKind(type: string, block: BlockSpec | undefined): StreamKind | undefined {
  return lookUp(analysisStreams, type) ?? (isDynamicsBlock(type) ? 'meter' : block?.modSource && 'modValue');
}
