// The messages between the screen and the engine. contracts/bridge.schema.json of the engine has the same shapes.
import type { PluginDeclaration, ResourceDeclaration } from './declaration.ts';
import type { MidiEvent } from './midi.ts';
import type { StreamKind } from './register.ts';

/** In the unit of the parameter. The option for a choice. */
export type Value = number | boolean | string;

interface ParameterInfoBase {
  id: string;
  name: string;
  group: string | null;
  automatable: boolean;
  text: string;
}

export interface FloatInfo extends ParameterInfoBase {
  type: 'float';
  unit: string | null;
  min: number;
  max: number;
  scale: { kind: 'linear' | 'log' } | { kind: 'skew'; center: number };
  step: number | null;
  default: number;
  value: number;
}

export interface IntInfo extends ParameterInfoBase {
  type: 'int';
  unit: string | null;
  min: number;
  max: number;
  default: number;
  value: number;
}

export interface BoolInfo extends ParameterInfoBase {
  type: 'bool';
  default: boolean;
  value: boolean;
}

export interface ChoiceInfo extends ParameterInfoBase {
  type: 'choice';
  options: string[];
  default: string;
  value: string;
}

export type ParamInfo = FloatInfo | IntInfo | BoolInfo | ChoiceInfo;

export interface ResourceStatus {
  id: string;
  kind: ResourceDeclaration['kind'];
  status: 'empty' | 'loading' | 'ready' | 'missing' | 'failed';
  /** The name of the file, never its path. */
  name: string | null;
  /** Whether the saved state contains the file. */
  embedded: boolean;
  /** Only when it failed. */
  message?: string;
}

export interface Preset {
  id: string;
  name: string;
  source: 'factory' | 'user';
}

/** Null stands for what the host does not tell. */
export interface Transport {
  playing: boolean | null;
  recording: boolean | null;
  bpm: number | null;
  timeSignature: [number, number] | null;
  /** In quarter notes. Null also when looping is off. */
  loop: { start: number; end: number } | null;
  beats: number | null;
  seconds: number | null;
}

/** Everything the screen needs. Sent again when a state is restored or the audio settings change. */
export interface Hello {
  protocol: string;
  engine: string;
  plugin: { id: string; name: string; version: string; kind: PluginDeclaration['kind'] };
  host: {
    name: string | null;
    version: string | null;
    format: 'clap' | 'vst3' | 'au' | 'auv3' | 'standalone' | 'devhost' | 'mock';
    os: 'macos' | 'windows' | 'linux';
    offline: boolean;
  };
  /** Null before the host starts the audio. The latency is in samples. */
  audio: { sampleRate: number; maxBlockSize: number; latency: number } | null;
  frameRate: number;
  parameters: ParamInfo[];
  /** Only spectrum streams have a size, which is the one of the FFT. */
  streams: { id: string; kind: StreamKind; size?: number }[];
  resources: ResourceStatus[];
  ui: Record<string, unknown>;
}

interface Methods {
  'param.format': { args: { id: string; value: Value }; result: string };
  'param.parse': { args: { id: string; text: string }; result: Value };
  'preset.list': { args: Record<string, never>; result: Preset[] };
  'preset.load': { args: { id: string }; result: null };
  'preset.save': { args: { name: string }; result: Preset };
  'preset.delete': { args: { id: string }; result: null };
  /** Null when the user cancels. */
  'resource.choose': { args: { id: string }; result: ResourceStatus | null };
  'resource.reset': { args: { id: string }; result: ResourceStatus };
  'ui.resize': { args: { width: number; height: number }; result: { width: number; height: number } };
}

export type Method = keyof Methods;
export type MethodArgs<M extends Method> = Methods[M]['args'];
export type MethodResult<M extends Method> = Methods[M]['result'];

interface Events {
  transport: Transport;
  midi: { events: MidiEvent[] };
  resource: ResourceStatus;
  latency: { samples: number };
  'engine.error': { code: string; message: string };
  'state.restoreFailed': { message: string };
}

export type EventName = keyof Events;
export type EventData<N extends EventName> = Events[N];

export type Topic = `stream:${string}` | 'transport' | 'transport.position' | 'midi';

interface ClientFields {
  ready: { protocol: string; sdk: string };
  'param.begin': { id: string };
  'param.set': { id: string; value: Value };
  'param.end': { id: string };
  call: { req: number; method: string; args: object };
  subscribe: { topic: Topic };
  unsubscribe: { topic: Topic };
  'frame.ack': { seq: number };
  'ui.set': { data: object };
  'ui.visible': { visible: boolean };
  'midi.send': { events: MidiEvent[] };
}

export type ClientMessageType = keyof ClientFields;
export type ClientMessageFields<T extends ClientMessageType> = ClientFields[T];
export type ClientMessage = { [T in ClientMessageType]: { v: 1; t: T } & ClientFields[T] }[ClientMessageType];

/** The value of each changed parameter, and its text. */
export type ParameterValues = Record<string, [value: Value, text: string]>;

export type EngineMessage = { v: number } & (
  | ({ t: 'hello' } & Hello)
  | { t: 'params'; values: ParameterValues }
  | { t: 'frame'; seq: number; data: Record<string, unknown> }
  | { [N in EventName]: { t: 'event'; name: N; data: Events[N] } }[EventName]
  | { t: 'result'; req: number; value: unknown }
  | { t: 'error'; req?: number; code: EngineErrorCode; message: string }
);

type EngineErrorCode =
  | 'E_PROTOCOL'
  | 'E_MALFORMED'
  | 'E_TOO_LARGE'
  | 'E_UNKNOWN_TYPE'
  | 'E_UNKNOWN_METHOD'
  | 'E_BAD_ARGS'
  | 'E_UNKNOWN_PARAM'
  | 'E_UNKNOWN_STREAM'
  | 'E_UNKNOWN_RESOURCE'
  | 'E_RESOURCE_TOO_LARGE'
  | 'E_PRESET_NOT_FOUND'
  | 'E_READ_ONLY'
  | 'E_IO'
  | 'E_BUSY'
  | 'E_HOST_REFUSED'
  | 'E_INTERNAL';

/** The last two come from the SDK, the others from the engine. The SDK also uses `E_TOO_LARGE`. */
export type ErrorCode = EngineErrorCode | 'E_DISCONNECTED' | 'E_TIMEOUT';

export class R2APError extends Error {
  override readonly name = 'R2APError';
  readonly code: ErrorCode;
  /** The number of the call that failed. */
  readonly req?: number;

  constructor(code: ErrorCode, message: string, req?: number) {
    super(message);
    this.code = code;
    if (req !== undefined) this.req = req;
  }
}
