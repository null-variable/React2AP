import type { Node, Reference } from '../core/index.ts';

export type ParamRef = Extract<Reference, { ref: 'param' }>;
export type Beats = Extract<Reference, { ref: 'beats' }>;
export type ResourceRef = Extract<Reference, { ref: 'resource' }>;
export type Mod = Extract<Reference, { ref: 'mod' }>;

// Keeps the options of a choice in editor suggestions next to parameter ids.
type ParamName = string & {};

/** A fixed value, or the id of the parameter that controls the setting. */
export type Setting<T> = T | ParamName | ParamRef;

type NoteLength = `1/${1 | 2 | 4 | 8 | 16 | 32 | 64}${'' | '.' | 't'}`;

/** Points to a parameter whose id is also the name of an option. */
export function param(id: string): ParamRef {
  return { ref: 'param', id };
}

/** A time that follows the tempo. `.` is dotted and `t` a triplet. */
export function beats(length: NoteLength): Beats {
  return { ref: 'beats', length };
}

/**
 * Moves a setting around `base` with a modulation source such as `lfo()`. `amount` is a share of the setting's whole
 * range from -1 to 1, or the id of a parameter without a unit. Another `modulate` as the base adds its source.
 * `envelopeFollower`, `pitchDetect`, `meter` and `correlation` hear the place where they are connected. The other
 * sources are not connected. A source used by several settings stays one source.
 */
export function modulate(base: Setting<number> | Beats | Mod, source: Node, amount: number | ParamName): Mod {
  return { ref: 'mod', base, source, amount };
}

/** Points to a file declared in `resources`. */
export function resource(id: string): ResourceRef {
  return { ref: 'resource', id };
}
