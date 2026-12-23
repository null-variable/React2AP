// The values of the parameters on the screen. The engine has the final word, except while the user holds a control.
import { onMessage } from '../core/bridge.ts';
import {
  emit,
  getHello,
  invoke,
  R2APError,
  type ParamId,
  type ParamInfo,
  type ParamValue,
  type Value,
} from '../core/index.ts';
import { add, notify, type Listeners } from '../core/listeners.ts';
import { constrain, numberFromNormalized, numberToNormalized, numberToValue, valueToNumber } from './scale.ts';

/** An edit that nobody opened with beginEdit ends this long after the last change. */
const idleMs = 300;

/** A new object after every change, and the same one in between. */
export interface ParamState<K extends ParamId = ParamId> {
  readonly value: ParamValue<K>;
  /** Written by the engine, so it follows a change of the screen a moment later. */
  readonly text: string;
  /** From 0 to 1, along the scale of the parameter. */
  readonly normalized: number;
  readonly info: ParamInfo;
  /** Whether this screen is changing the parameter. */
  readonly editing: boolean;
}

interface Entry {
  info: ParamInfo;
  value: Value;
  text: string;
  editing: boolean;
  /** Waits for the next frame. */
  unsent: boolean;
  idleTimer: ReturnType<typeof setTimeout> | undefined;
  state: ParamState;
}

let source: readonly ParamInfo[] | undefined;
let entries = new Map<string, Entry>();
let isFrameRequested = false;
const listeners: Listeners = new Map();

onMessage('hello', ({ parameters }) => load(parameters));
onMessage('params', (values) => {
  for (const [id, [value, text]] of Object.entries(values)) {
    const entry = entries.get(id);
    // While the user edits, only the answer to the newest value counts. The end of the edit brings the final one.
    if (!entry || (entry.editing && (entry.unsent || !isSame(entry.value, value)))) continue;
    change(entry, { value, text });
  }
});

/** The engine has floats, and writes them with fewer digits. */
function isSame(a: Value, b: Value): boolean {
  return typeof a === 'number' && typeof b === 'number' ? Math.fround(a) === Math.fround(b) : a === b;
}

function makeState({ info, value, text, editing }: Omit<Entry, 'state'>): ParamState {
  const normalized = numberToNormalized(info, valueToNumber(info, value));
  return { value: value as ParamValue, text, normalized, info, editing };
}

function change(entry: Entry, changes: Partial<Pick<Entry, 'value' | 'text' | 'editing'>>): void {
  Object.assign(entry, changes);
  entry.state = makeState(entry);
  notify(listeners, entry.info.id, entry.state);
}

function load(parameters: readonly ParamInfo[]): void {
  source = parameters;
  const previous = entries;
  entries = new Map();
  for (const info of parameters) {
    const old = previous.get(info.id);
    const { value, text } = old?.editing ? old : info;
    const fields = { editing: false, unsent: false, idleTimer: undefined, ...old, info, value, text };
    // An open edit goes on, and its timer has the old object.
    entries.set(info.id, Object.assign(old ?? {}, fields, { state: makeState(fields) }));
  }
  for (const { info, state } of [...entries.values()]) notify(listeners, info.id, state);
}

function find(id: string): Entry {
  // Until the engine answers, the page has the defaults of the declaration from the build tool.
  const parameters =
    getHello()?.parameters ?? (globalThis as { __react2apParameters?: ParamInfo[] }).__react2apParameters;
  if (parameters && parameters !== source) load(parameters);
  const entry = entries.get(id);
  if (entry) return entry;
  if (!source) throw new R2APError('E_DISCONNECTED', `Parameter '${id}' is not known before the connection`);
  throw new R2APError('E_UNKNOWN_PARAM', `There is no parameter '${id}'`);
}

function open(entry: Entry): void {
  if (entry.editing) return;
  emit('param.begin', { id: entry.info.id });
  change(entry, { editing: true });
}

function close(entry: Entry): void {
  clearTimeout(entry.idleTimer);
  entry.idleTimer = undefined;
  if (!entry.editing) return;
  sendValue(entry);
  emit('param.end', { id: entry.info.id });
  change(entry, { editing: false });
}

function sendValue(entry: Entry): void {
  if (!entry.unsent) return;
  entry.unsent = false;
  emit('param.set', { id: entry.info.id, value: entry.value });
}

function requestFrame(): void {
  if (isFrameRequested) return;
  isFrameRequested = true;
  requestAnimationFrame(() => {
    isFrameRequested = false;
    for (const entry of entries.values()) sendValue(entry);
  });
}

function setValue(entry: Entry, value: Value): void {
  if (!entry.editing || entry.idleTimer !== undefined) {
    clearTimeout(entry.idleTimer);
    entry.idleTimer = setTimeout(() => close(entry), idleMs);
  }
  open(entry);
  entry.unsent = true;
  requestFrame();
  change(entry, { value });
}

/** The newest state. Before the connection, the default of the declaration. */
export function getParameter<K extends ParamId>(id: K): ParamState<K> {
  return find(id).state as ParamState<K>;
}

/**
 * Changes a value, limited to the range of the parameter. The screen shows it at once. Without `beginEdit`, the
 * first call opens an edit, which ends 300 ms after the last one.
 */
export function setParameter<K extends ParamId>(id: K, value: ParamValue<K>): void {
  const entry = find(id);
  setValue(entry, constrain(entry.info, value as Value));
}

/** Like `setParameter`, with a position from 0 to 1 along the scale. */
export function setParameterNormalized(id: ParamId, normalized: number): void {
  const entry = find(id);
  if (!Number.isFinite(normalized)) throw new R2APError('E_BAD_ARGS', `Parameter '${id}' cannot be at ${normalized}`);
  setValue(entry, numberToValue(entry.info, numberFromNormalized(entry.info, normalized)));
}

/** Tells the host that the user takes the control. The edit stays open until `endEdit`. */
export function beginEdit(id: ParamId): void {
  const entry = find(id);
  clearTimeout(entry.idleTimer);
  entry.idleTimer = undefined;
  open(entry);
}

/** Sends the last value and tells the host that the user is done. */
export function endEdit(id: ParamId): void {
  close(find(id));
}

/** Calls the listener after every change, whoever made it. */
export function subscribeParameter<K extends ParamId>(id: K, listener: (state: ParamState<K>) => void): () => void {
  getHello(); // Starts the connection.
  return add(listeners, id, listener);
}

/** The text of a value, as the engine and the host show it. */
export function formatValue<K extends ParamId>(id: K, value: ParamValue<K>): Promise<string> {
  return invoke('param.format', { id, value: value as Value });
}

/** The value of a text that the user typed. */
export function parseValue<K extends ParamId>(id: K, text: string): Promise<ParamValue<K>> {
  return invoke('param.parse', { id, text }) as Promise<ParamValue<K>>;
}

/** The position from 0 to 1 of a value. For a choice, the value is the index of the option. */
export function toNormalized(id: ParamId, value: number): number {
  return numberToNormalized(find(id).info, value);
}

/** The value at a position from 0 to 1, before it is rounded to the steps of the parameter. */
export function fromNormalized(id: ParamId, normalized: number): number {
  return numberFromNormalized(find(id).info, normalized);
}
