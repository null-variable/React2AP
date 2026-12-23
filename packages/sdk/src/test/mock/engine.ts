// Answers the screen in place of the engine, in the same order and with the same errors.
import { protocolVersion, sdkVersion } from '../../core/bridge.ts';
import {
  R2APError,
  type ClientMessage,
  type ErrorCode,
  type Hello,
  type MidiEvent,
  type Preset,
  type ResourceStatus,
  type Transport,
  type Value,
} from '../../core/index.ts';
import { clamp } from '../../utils/index.ts';
import { isValue } from './message.ts';
import { constrain, fromText, toText, type Parameter } from './parameter.ts';
import { makeSignal, pack, type Signal, type Stream, type StreamNode } from './streams.ts';

/** The parts of `graph.json` that the screen can notice. */
export interface MockGraph {
  plugin: Hello['plugin'];
  buses: { direction: 'in' | 'out'; kind: 'audio' | 'midi' }[];
  parameters: (Parameter & { hostId: number; flags: string[]; smoothingMs?: number })[];
  graph: {
    nodes: StreamNode[];
    resources: { id: string; kind: ResourceStatus['kind']; default: string | null; userSelectable: boolean }[];
  };
  streams: Stream[];
}

type CallMessage = Extract<ClientMessage, { t: 'call' }>;

interface ParameterState {
  info: Parameter;
  value: Value;
  /** What the screen has. */
  sent: Value;
  isEditing: boolean;
  /** What the screen set during its edit and has not got back yet. */
  confirmed: Value | undefined;
  /** Goes to the screen even without a change. */
  isDue: boolean;
}

interface StreamState extends Stream {
  signal: Signal;
  /** Set by the first push, which ends the made-up data. */
  pushed?: { data: unknown }[];
}

interface SavedPreset {
  values: Map<string, Value>;
  resources: ResourceStatus[];
}

export const frameRate = 60;
const audio = { sampleRate: 48000, maxBlockSize: 512, latency: 0 };
const maxUnansweredFrames = 2;
const maxMidiEvents = 256;

function findOs(): Hello['host']['os'] {
  const platform = (globalThis as { navigator?: { platform?: string } }).navigator?.platform ?? '';
  if (/^win/i.test(platform)) return 'windows';
  return /linux/i.test(platform) ? 'linux' : 'macos';
}

const isPresetName = (name: string) =>
  [...name].length >= 1 && [...name].length <= 64 && !/^\.|[\u0000-\u001f\u007f/\\:*?"<>|]/.test(name);

/** Null when the user cancels. */
function askForFile(): Promise<string | null> {
  if (typeof document === 'undefined') throw new R2APError('E_INTERNAL', 'There is no file dialog here');
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.wav,.aif,.aiff,.flac';
    input.addEventListener('change', () => resolve(input.files?.[0]?.name ?? null));
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

class Arguments {
  readonly #args: Record<string, unknown>;

  constructor(args: object, names: string[]) {
    this.#args = args as Record<string, unknown>;
    for (const name of Object.keys(args))
      if (!names.includes(name)) throw new R2APError('E_BAD_ARGS', `Unknown argument '${name}'`);
  }

  value(name: string): Value {
    const value = Object.hasOwn(this.#args, name) ? this.#args[name] : undefined;
    if (!isValue(value)) throw new R2APError('E_BAD_ARGS', `Argument '${name}' is missing or has the wrong type`);
    return value as Value;
  }

  text(name: string): string {
    const value = this.value(name);
    if (typeof value !== 'string') throw new R2APError('E_BAD_ARGS', `Argument '${name}' has to be a string`);
    return value;
  }

  /** In whole pixels. */
  length(name: string): number {
    const value = this.value(name);
    if (typeof value !== 'number' || value <= 0)
      throw new R2APError('E_BAD_ARGS', `Argument '${name}' has to be a number above 0`);
    return clamp(Math.round(value), 1, 65535);
  }
}

export class MockEngine {
  readonly #graph: MockGraph;
  readonly #send: (text: string) => void;
  readonly #parameters: Map<string, ParameterState>;
  readonly #streams: Map<string, StreamState>;
  readonly #presets = new Map<string, SavedPreset>();
  readonly #failures: { method: string; code: ErrorCode }[] = [];
  readonly #topics = new Set<string>();
  #resources: ResourceStatus[];
  #sentResources: ResourceStatus[] = [];
  #ui: object = {};
  #transport: Transport = {
    playing: true,
    recording: false,
    bpm: 120,
    timeSignature: [4, 4],
    loop: null,
    beats: 0,
    seconds: 0,
  };
  #sentTransport = '';
  /** On the clock of `#time`. */
  #midi: { at: number; bytes: [number, number, number] }[] = [];
  #time = 0;
  /** Counts the connections. */
  #connection = 0;
  #isConnected = false;
  #isVisible = true;
  #hasDialog = false;
  #lastFrame = 0;
  #lastAnswered = 0;

  constructor(graph: MockGraph, send: (text: string) => void) {
    this.#graph = graph;
    this.#send = send;
    this.#parameters = new Map(
      graph.parameters.map(({ hostId: _, flags: _f, smoothingMs: _s, ...info }) => {
        const value = constrain(info as Parameter, info.default);
        const state = { info: info as Parameter, value, sent: value, isEditing: false, confirmed: undefined, isDue: false };
        return [info.id, state];
      }),
    );
    const nodes = new Map(graph.graph.nodes.map((node) => [node.id, node]));
    this.#streams = new Map(
      graph.streams.map((stream) => [
        stream.id,
        { ...stream, signal: makeSignal(stream, nodes.get(stream.node), audio.sampleRate) },
      ]),
    );
    this.#resources = graph.graph.resources.map(({ id }) => this.#defaultResource(id));
  }

  // ---- For the tests

  automate(id: string, value: unknown): void {
    const state = this.#findParameter(id);
    state.value = constrain(state.info, value);
  }

  setTransport(changes: Partial<Transport>): void {
    this.#transport = { ...this.#transport, ...changes };
  }

  pushStream(id: string, data: unknown): void {
    const stream = this.#streams.get(id);
    if (!stream) throw new R2APError('E_UNKNOWN_STREAM', `There is no stream '${id}'`);
    stream.pushed = [{ data: pack(data) }];
  }

  fail(method: string, code: ErrorCode): void {
    this.#failures.push({ method, code });
  }

  // ---- From the screen

  receive(message: ClientMessage): void {
    if (!this.#isConnected && message.t !== 'ready') return;
    try {
      this.#handle(message);
    } catch (error) {
      this.refuse(error, message.t === 'call' ? message.req : undefined);
    }
  }

  /** Answers with an error. A page that has not said hello only learns that it speaks another protocol. */
  refuse(error: unknown, req?: number): void {
    const { code, message, req: own } =
      error instanceof R2APError ? error : new R2APError('E_INTERNAL', (error as Error).message);
    if (!this.#isConnected && code !== 'E_PROTOCOL') return;
    if (code === 'E_PROTOCOL') this.disconnect();
    this.#say('error', { req: req ?? own, code, message });
  }

  disconnect(): void {
    this.#isConnected = false;
    this.#hasDialog = false;
    ++this.#connection;
    this.#topics.clear();
    this.#sentTransport = '';
    for (const state of this.#parameters.values()) state.isEditing = false;
  }

  #handle(message: ClientMessage): void {
    switch (message.t) {
      case 'ready':
        this.disconnect();
        this.#isConnected = this.#isVisible = true;
        this.#lastFrame = this.#lastAnswered = 0;
        return this.#sayHello();
      case 'param.begin':
        this.#findParameter(message.id).isEditing = true;
        return;
      case 'param.set': {
        const state = this.#findParameter(message.id);
        state.value = constrain(state.info, message.value);
        if (state.isEditing) state.confirmed = state.value;
        else state.isDue = true;
        return;
      }
      case 'param.end': {
        const state = this.#findParameter(message.id);
        if (!state.isEditing) return;
        state.isEditing = false;
        state.confirmed = undefined;
        state.isDue = true;
        return;
      }
      case 'call':
        return this.#answer(message);
      case 'subscribe':
        return this.#subscribe(message.topic);
      case 'unsubscribe':
        this.#topics.delete(message.topic);
        if (message.topic === 'transport') this.#sentTransport = '';
        return;
      case 'frame.ack':
        if (message.seq <= this.#lastFrame) this.#lastAnswered = Math.max(this.#lastAnswered, message.seq);
        return;
      case 'ui.set':
        this.#ui = message.data;
        return;
      case 'ui.visible':
        this.#isVisible = message.visible;
        return;
      case 'midi.send':
        return this.#play(message.events);
    }
  }

  #findParameter(id: string): ParameterState {
    const found = this.#parameters.get(id);
    if (!found) throw new R2APError('E_UNKNOWN_PARAM', `There is no parameter '${id}'`);
    return found;
  }

  #subscribe(topic: string): void {
    const isStream = topic.startsWith('stream:') && this.#streams.has(topic.slice('stream:'.length));
    if (!isStream && !['transport', 'transport.position', 'midi'].includes(topic))
      throw new R2APError('E_UNKNOWN_STREAM', `There is no topic '${topic}'`);
    if (topic === 'midi' && !this.#topics.has(topic)) this.#midi = []; // Not what came before.
    this.#topics.add(topic);
  }

  /** The screen also hears what it plays itself, when the plugin takes MIDI. */
  #play(events: MidiEvent[]): void {
    if (!this.#graph.buses.some(({ direction, kind }) => direction === 'in' && kind === 'midi')) return;
    for (const [seconds, ...bytes] of events) this.#midi.push({ at: this.#time + seconds, bytes });
    this.#midi.sort((a, b) => a.at - b.at);
  }

  // ---- Calls

  #answer({ req, method, args }: CallMessage): void {
    const failure = this.#failures.find((item) => item.method === method);
    if (failure) {
      this.#failures.splice(this.#failures.indexOf(failure), 1);
      throw new R2APError(failure.code, `The test lets '${method}' fail`);
    }
    if (method === 'resource.choose') return this.#chooseResource(req, new Arguments(args, ['id']).text('id'));
    this.#say('result', { req, value: this.#call(method, args) });
  }

  #call(method: string, args: object): unknown {
    switch (method) {
      case 'param.format': {
        const given = new Arguments(args, ['id', 'value']);
        const value = given.value('value');
        const { info } = this.#findParameter(given.text('id'));
        return toText(info, constrain(info, value));
      }
      case 'param.parse': {
        const given = new Arguments(args, ['id', 'text']);
        const text = given.text('text');
        const { info } = this.#findParameter(given.text('id'));
        const value = fromText(info, text);
        if (value === undefined) throw new R2APError('E_BAD_ARGS', `'${text}' is not a value of parameter '${info.id}'`);
        return value;
      }
      case 'preset.list':
        new Arguments(args, []);
        return [...this.#presets.keys()].sort().map(toPreset);
      case 'preset.load':
        return this.#loadPreset(new Arguments(args, ['id']).text('id'));
      case 'preset.save': {
        const name = new Arguments(args, ['name']).text('name');
        if (!isPresetName(name)) throw new R2APError('E_BAD_ARGS', `'${name}' cannot be the name of a preset`);
        const values = new Map([...this.#parameters].map(([id, { value }]) => [id, value]));
        this.#presets.set(name, { values, resources: this.#resources });
        return toPreset(name);
      }
      case 'preset.delete': {
        const id = new Arguments(args, ['id']).text('id');
        if (id.startsWith('factory:')) throw new R2APError('E_READ_ONLY', 'The presets of the plugin cannot be deleted');
        this.#findPreset(id);
        this.#presets.delete(id.slice('user:'.length));
        return null;
      }
      case 'resource.reset': {
        const id = new Arguments(args, ['id']).text('id');
        this.#checkChoosable(id);
        return this.#setResource(this.#defaultResource(id));
      }
      case 'ui.resize': {
        const given = new Arguments(args, ['width', 'height']);
        return { width: given.length('width'), height: given.length('height') };
      }
    }
    throw new R2APError('E_UNKNOWN_METHOD', `Unknown method '${method}'`);
  }

  #findPreset(id: string): SavedPreset {
    const found = id.startsWith('user:') ? this.#presets.get(id.slice('user:'.length)) : undefined;
    if (!found) throw new R2APError('E_PRESET_NOT_FOUND', `There is no preset '${id}'`);
    return found;
  }

  /** The screen gets the new values before the result, so that they are there when the call ends. */
  #loadPreset(id: string): null {
    const { values, resources } = this.#findPreset(id);
    for (const [name, value] of values) this.#findParameter(name).value = value;
    this.#resources = resources;
    this.#sayHello();
    return null;
  }

  #defaultResource(id: string): ResourceStatus {
    const { kind, default: path } = this.#graph.graph.resources.find((resource) => resource.id === id)!;
    const name = path?.slice(path.lastIndexOf('/') + 1) ?? null;
    return { id, kind, status: name ? 'ready' : 'empty', name, embedded: false };
  }

  #checkChoosable(id: string): void {
    if (!this.#graph.graph.resources.some((resource) => resource.id === id && resource.userSelectable))
      throw new R2APError('E_UNKNOWN_RESOURCE', `There is no resource '${id}' that can be chosen`);
  }

  #setResource(next: ResourceStatus): ResourceStatus {
    this.#resources = this.#resources.map((resource) => (resource.id === next.id ? next : resource));
    return next;
  }

  #chooseResource(req: number, id: string): void {
    this.#checkChoosable(id);
    if (this.#hasDialog) throw new R2APError('E_BUSY', 'A file dialog is open already');
    const asked = this.#connection;
    const answer = askForFile();
    this.#hasDialog = true;
    void answer.then((name) => {
      if (asked !== this.#connection) return;
      this.#hasDialog = false;
      const value = name && this.#setResource({ ...this.#defaultResource(id), status: 'ready', name, embedded: true });
      this.#say('result', { req, value: value || null });
    });
  }

  // ---- To the screen

  /** Sends what has changed. Called at the frame rate. */
  update(seconds: number): void {
    this.#time += seconds;
    this.#moveTransport(seconds);
    if (!this.#isConnected) return;
    this.#sayParameters();
    this.#sayResources();
    this.#sayTransport();
    this.#sayMidi();
    this.#sayFrame();
  }

  #moveTransport(seconds: number): void {
    const now = this.#transport;
    if (!now.playing) return;
    if (now.seconds !== null) now.seconds += seconds;
    if (now.beats === null || now.bpm === null) return;
    const before = now.beats;
    now.beats += (seconds * now.bpm) / 60;
    if (!now.loop || before >= now.loop.end || now.beats < now.loop.end) return;
    const length = now.loop.end - now.loop.start;
    if (length <= 0) return;
    const position = now.loop.start + ((now.beats - now.loop.start) % length);
    if (now.seconds !== null) now.seconds -= ((now.beats - position) * 60) / now.bpm;
    now.beats = position;
  }

  #say(type: string, fields: object): void {
    this.#send(JSON.stringify({ v: 1, t: type, ...fields }));
  }

  #sayHello(): void {
    const { id, name, version, kind } = this.#graph.plugin;
    for (const state of this.#parameters.values()) {
      state.sent = state.value;
      state.isDue = false;
      state.confirmed = undefined;
    }
    this.#sentResources = this.#resources;
    this.#say('hello', {
      protocol: protocolVersion,
      engine: sdkVersion, // Both are released together.
      plugin: { id, name, version, kind },
      host: { name: null, version: null, format: 'mock', os: findOs(), offline: false },
      audio,
      frameRate,
      parameters: [...this.#parameters.values()].map(({ info, value }) => ({ ...info, value, text: toText(info, value) })),
      streams: this.#graph.streams.map(({ id, kind, size }) => ({ id, kind, size })),
      resources: this.#resources,
      ui: this.#ui,
    });
  }

  #sayParameters(): void {
    const values: Record<string, [Value, string]> = {};
    for (const [id, state] of this.#parameters) {
      // The host may move a parameter the user holds, but the knob must not jump.
      if (state.isEditing && state.confirmed === undefined) continue;
      const value = state.isEditing ? state.confirmed! : state.value;
      if (!state.isEditing && !state.isDue && value === state.sent) continue;
      state.sent = value;
      state.isDue = false;
      state.confirmed = undefined;
      values[id] = [value, toText(state.info, value)];
    }
    if (Object.keys(values).length > 0) this.#say('params', { values });
  }

  #sayResources(): void {
    const before = this.#sentResources;
    this.#sentResources = this.#resources;
    for (const [i, resource] of this.#resources.entries())
      if (JSON.stringify(resource) !== JSON.stringify(before[i])) this.#say('event', { name: 'resource', data: resource });
  }

  #sayTransport(): void {
    if (!this.#topics.has('transport')) return;
    // The position changes all the time, so it does not count.
    const { beats: _, seconds: _s, ...state } = this.#transport;
    const now = JSON.stringify(state);
    if (now === this.#sentTransport) return;
    this.#sentTransport = now;
    this.#say('event', { name: 'transport', data: this.#transport });
  }

  #sayMidi(): void {
    const isFuture = this.#midi.findIndex(({ at }) => at > this.#time);
    const count = isFuture < 0 ? this.#midi.length : isFuture;
    if (!this.#topics.has('midi') || !this.#isVisible) {
      this.#midi.splice(0, count - maxMidiEvents);
      return;
    }
    const played = this.#midi.splice(0, count).slice(-maxMidiEvents);
    const [first] = played;
    if (!first) return;
    const events = played.map(({ at, bytes }) => [at - first.at, ...bytes]);
    this.#say('event', { name: 'midi', data: { events } });
  }

  #sayFrame(): void {
    if (!this.#isVisible || this.#lastFrame - this.#lastAnswered >= maxUnansweredFrames) return;
    const data: Record<string, unknown> = {};
    for (const [id, stream] of this.#streams) {
      if (!this.#topics.has(`stream:${id}`)) continue;
      if (!stream.pushed) data[id] = pack(stream.signal(this.#time));
      else for (const next of stream.pushed.splice(0)) data[id] = next.data;
    }
    if (this.#topics.has('transport.position')) {
      const { beats, seconds } = this.#transport;
      data['transport'] = { beats, seconds };
    }
    if (Object.keys(data).length > 0) this.#say('frame', { seq: ++this.#lastFrame, data });
  }
}

const toPreset = (name: string): Preset => ({ id: `user:${name}`, name, source: 'user' });
