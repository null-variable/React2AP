import type { Reference } from '../core/index.ts';

export type ParamRef = Extract<Reference, { ref: 'param' }>;
export type Beats = Extract<Reference, { ref: 'beats' }>;
export type ResourceRef = Extract<Reference, { ref: 'resource' }>;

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

/** Points to a file declared in `resources`. */
export function resource(id: string): ResourceRef {
  return { ref: 'resource', id };
}
