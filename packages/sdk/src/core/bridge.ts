// The screen's side of the connection to the engine. It starts with the first call, so that importing the SDK in
// plugin.config.ts does nothing.
import {
  R2APError,
  type ClientMessageFields,
  type ClientMessageType,
  type EngineMessage,
  type EventData,
  type EventName,
  type Hello,
  type Method,
  type MethodArgs,
  type MethodResult,
  type ParameterValues,
  type Topic,
} from './messages.ts';

export const sdkVersion = '0.1.0';
export const protocolVersion = '1.0';

const maxMessageBytes = 1024 * 1024;
const defaultTimeoutMs = 10_000;

/** The engine puts this into the page before anything else runs. */
interface NativeBridge {
  send(text: string): void;
  receive(text: string): void;
}

interface Call {
  resolve(value: unknown): void;
  reject(error: unknown): void;
}

interface Connection {
  native: NativeBridge;
  hello: Hello | null;
  /** Why the engine refused the connection. */
  problem: R2APError | null;
  /** What waits for hello. Calls have their number, so that they can still be taken back. */
  waiting: { text: string; req?: number }[];
  calls: Map<number, Call>;
  lastReq: number;
  ready: Promise<Hello>;
  settle: { resolve(hello: Hello): void; reject(error: R2APError): void };
}

interface InternalMessages {
  hello: Hello;
  params: ParameterValues;
}

type Listener = (data: any) => void;

/** The object makes each registration its own, also when the same function comes twice. */
type Listeners = Map<string, Set<{ listener: Listener }>>;

let connection: Connection | null = null;
let isWatchingPage = false;
let hasReportedMissing = false;
const topics: Listeners = new Map();
const events: Listeners = new Map();
const messages: Listeners = new Map();

function add(listeners: Listeners, name: string, listener: Listener): () => void {
  const entry = { listener };
  const entries = listeners.get(name) ?? new Set();
  listeners.set(name, entries.add(entry));
  return () => {
    entries.delete(entry);
    if (entries.size === 0 && listeners.get(name) === entries) listeners.delete(name);
  };
}

/** A listener that throws must not keep the data from the others. */
function notify(listeners: Listeners, name: string, data: unknown): void {
  for (const { listener } of listeners.get(name) ?? []) {
    try {
      listener(data);
    } catch (error) {
      console.error(error);
    }
  }
}

/** The connection to the engine of this page, or null when the page is not in a plugin. */
function start(): Connection | null {
  const native = (globalThis as { __react2ap?: NativeBridge }).__react2ap;
  if (connection && connection.native === native) return connection;
  if (connection) close(connection, new R2APError('E_DISCONNECTED', 'The connection to the engine is gone'));
  connection = null;
  if (!native) return null;

  let settle!: Connection['settle'];
  const ready = new Promise<Hello>((resolve, reject) => (settle = { resolve, reject }));
  ready.catch(() => {}); // Only connect() hands it out.
  const started: Connection = {
    native,
    hello: null,
    problem: null,
    waiting: [...topics.keys()].map((topic) => ({ text: serialize('subscribe', { topic: topic as Topic }) })),
    calls: new Map(),
    lastReq: 0,
    ready,
    settle,
  };
  connection = started;
  native.receive = (text) => {
    if (connection === started) receive(started, JSON.parse(text));
  };
  watchPage();
  native.send(serialize('ready', { protocol: protocolVersion, sdk: sdkVersion }));
  return started;
}

function close(closed: Connection, error: R2APError): void {
  closed.settle.reject(error);
  closed.waiting = [];
  for (const { reject } of closed.calls.values()) reject(error);
  closed.calls.clear();
}

/** Frames stop while nobody sees the page. */
function watchPage(): void {
  if (isWatchingPage) return;
  isWatchingPage = true;
  document.addEventListener('visibilitychange', () => {
    if (connection?.hello) connection.native.send(serialize('ui.visible', { visible: !document.hidden }));
  });
}

function serialize<T extends ClientMessageType>(type: T, fields: ClientMessageFields<T>): string {
  const text = JSON.stringify({ v: 1, t: type, ...fields });
  // A UTF-16 unit takes 3 bytes at most.
  if (text.length * 3 > maxMessageBytes && new TextEncoder().encode(text).length > maxMessageBytes)
    throw new R2APError('E_TOO_LARGE', `The message '${type}' is larger than 1 MB`);
  return text;
}

function send(to: Connection, text: string, req?: number): void {
  if (to.hello) to.native.send(text);
  else if (!to.problem) to.waiting.push(req === undefined ? { text } : { text, req });
}

function receive(from: Connection, message: EngineMessage): void {
  switch (message.t) {
    case 'hello':
      return receiveHello(from, message);
    case 'params':
      return notify(messages, 'params', message.values);
    case 'frame':
      requestAnimationFrame(() => {
        if (connection !== from) return;
        for (const [id, data] of Object.entries(message.data))
          notify(topics, id === 'transport' ? 'transport.position' : `stream:${id}`, data);
        from.native.send(serialize('frame.ack', { seq: message.seq }));
      });
      return;
    case 'event':
      if (message.name === 'transport' || message.name === 'midi') notify(topics, message.name, message.data);
      return notify(events, message.name, message.data);
    case 'result':
      return from.calls.get(message.req)?.resolve(message.value);
    case 'error':
      return receiveError(from, new R2APError(message.code, message.message, message.req));
  }
}

function receiveHello(from: Connection, { v: _v, t: _t, ...hello }: { v: number; t: 'hello' } & Hello): void {
  const isFirst = !from.hello;
  from.hello = hello;
  notify(messages, 'hello', hello);
  if (!isFirst) return;
  // The engine takes a new page for visible.
  if (document.hidden) from.native.send(serialize('ui.visible', { visible: false }));
  for (const { text } of from.waiting.splice(0)) from.native.send(text);
  from.settle.resolve(hello);
}

function receiveError(from: Connection, error: R2APError): void {
  if (error.req !== undefined) return from.calls.get(error.req)?.reject(error);
  console.error(`React2AP: ${error.code}: ${error.message}`);
  if (error.code !== 'E_PROTOCOL') return;
  from.hello = null;
  from.problem = error;
  close(from, error);
  showProblem(`This plugin is damaged: its screen and its engine do not fit together. ${error.message}`);
}

/** Without the engine the screen would look fine and do nothing. */
function showProblem(text: string): void {
  const box = document.createElement('div');
  box.setAttribute('role', 'alert');
  box.style.cssText =
    'position:fixed;inset:0;z-index:2147483647;padding:24px;background:#fff;color:#b00020;font:14px/1.5 system-ui';
  box.textContent = text;
  document.documentElement.append(box);
}

function missing(): R2APError {
  return new R2APError('E_DISCONNECTED', 'This page is not in a plugin');
}

/** For functions that have no promise to reject. */
function startOrReport(): Connection | null {
  const started = start();
  if (!started && !hasReportedMissing) {
    hasReportedMissing = true;
    console.error(`React2AP: ${missing().message}`);
  }
  return started;
}

/** Waits for the engine. The other functions do this on their own. */
export function connect(): Promise<Hello> {
  const started = start();
  if (!started) return Promise.reject(missing());
  return started.hello ? Promise.resolve(started.hello) : started.ready;
}

/** The newest state that the engine sent, or null before the connection. */
export function getHello(): Hello | null {
  return start()?.hello ?? null;
}

export interface InvokeOptions {
  signal?: AbortSignal;
  /** 10000 by default. There is no limit for `resource.choose`, where the user takes the time. */
  timeoutMs?: number;
}

/** Calls a method of the engine. Rejects with an `R2APError`, or with the reason of the signal. */
export function invoke<M extends Method>(
  method: M,
  args: MethodArgs<M>,
  { signal, timeoutMs = method === 'resource.choose' ? Infinity : defaultTimeoutMs }: InvokeOptions = {},
): Promise<MethodResult<M>> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const target = start();
    if (!target) throw missing();
    if (target.problem) throw target.problem;
    const req = target.lastReq + 1;
    const text = serialize('call', { req, method, args });
    target.lastReq = req;

    const finish = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      target.calls.delete(req);
    };
    const giveUp = (error: unknown) => {
      finish();
      target.waiting = target.waiting.filter((item) => item.req !== req);
      reject(error);
    };
    const abort = () => giveUp(signal!.reason);
    const timer = Number.isFinite(timeoutMs)
      ? setTimeout(() => giveUp(new R2APError('E_TIMEOUT', `No answer to '${method}' in ${timeoutMs} ms`, req)), timeoutMs)
      : undefined;
    signal?.addEventListener('abort', abort);
    target.calls.set(req, {
      resolve(value) {
        finish();
        resolve(value as MethodResult<M>);
      },
      reject(error) {
        finish();
        reject(error);
      },
    });
    send(target, text, req);
  });
}

/** Listens to a topic. The engine is asked once, however many listeners there are. */
export function subscribe(topic: Topic, listener: (data: unknown) => void): () => void {
  const target = startOrReport();
  const isFirst = !topics.has(topic);
  const remove = add(topics, topic, listener);
  if (target && isFirst) send(target, serialize('subscribe', { topic }));
  return () => {
    if (!topics.has(topic)) return;
    remove();
    // After a new connection, that one has the subscription.
    if (!topics.has(topic) && connection) send(connection, serialize('unsubscribe', { topic }));
  };
}

/** Sends a message as it is. For what the other functions do not cover. */
export function emit<T extends ClientMessageType>(type: T, fields: ClientMessageFields<T>): void {
  const text = serialize(type, fields);
  const target = startOrReport();
  if (target) send(target, text);
}

/** Listens to an event. `transport` and `midi` also need a subscription. */
export function onEvent<N extends EventName>(name: N, listener: (data: EventData<N>) => void): () => void {
  startOrReport();
  return add(events, name, listener);
}

/** For the other modules of the SDK. Does not start the connection. */
export function onMessage<T extends keyof InternalMessages>(
  type: T,
  listener: (data: InternalMessages[T]) => void,
): () => void {
  return add(messages, type, listener);
}
