/** The kinds of data that blocks send to the screen. */
export type StreamKind = 'spectrum' | 'meter' | 'waveform' | 'correlation' | 'modValue';

/**
 * The ids of the plugin. Empty here: the build tool writes `.react2ap/types.d.ts`, which adds `parameters`,
 * `streams`, `resources` and `blocks`. Without that file, ids are any string.
 */
export interface Register {}

type Registered<Name extends string, Fallback> = Register extends Record<Name, infer Ids> ? Ids : Fallback;

type Parameters = Registered<'parameters', Record<string, { type: string; value: number | boolean | string }>>;
type Streams = Registered<'streams', Record<string, any>>;
type Resources = Registered<'resources', Record<string, string>>;

type Blocks = Registered<'blocks', Record<string, Record<string, { value: any; accepts: string }>>>;

/** The names of the project's own blocks. */
export type OwnBlockName = keyof Blocks & string;

/** The settings of one of the project's own blocks, with what they take. */
export type OwnBlockSettings<K extends OwnBlockName> = Blocks[K];

export type ParamId = keyof Parameters & string;

/** The value of a parameter in its own unit. */
export type ParamValue<K extends ParamId = ParamId> = Parameters[K] extends { value: infer Value } ? Value : never;

/** The ids of the streams of one kind. */
export type StreamId<T extends StreamKind = StreamKind> = {
  [K in keyof Streams]: Streams[K] extends T ? K : never;
}[keyof Streams] &
  string;

export type ResourceId = keyof Resources & string;
