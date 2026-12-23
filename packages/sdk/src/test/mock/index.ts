import type { ClientMessage, ErrorCode, Method, ParamId, Transport } from '../../core/index.ts';
import { frameRate, MockEngine, type MockGraph } from './engine.ts';
import { parseMessage } from './message.ts';

export interface MockBridgeOptions {
  /** The path of a `graph.json`, or its contents, as a browser cannot read files. `.react2ap/graph.json` by default. */
  graph?: string;
}

/** Stands in for the engine. What it does reaches the screen with the next update, 60 times in a second. */
export interface MockBridge {
  /** Puts it into the page. Has to come before the first use of the SDK there. */
  install(): void;
  /** Moves a parameter as the host does. */
  automate(id: ParamId, value: unknown): void;
  /** Plays at 120 BPM in 4/4 until this changes it. */
  setTransport(changes: Partial<Transport>): void;
  /**
   * Sends data in place of the made-up data, which the stream does not send any more. Takes what the listeners get,
   * with a `Float32Array` for numbers in bulk.
   */
  pushStream(id: string, data: unknown): void;
  /** Lets the next call of the method fail. */
  fail(method: Method, code: ErrorCode): void;
  /** What the screen has sent, the newest last. Without messages that the engine cannot read. */
  sent(): ClientMessage[];
  /** Takes it out of the page and puts back what was there before. */
  uninstall(): void;
}

/** Runs a screen without an engine, for tests in ordinary web tools. */
export function createMockBridge({ graph = '.react2ap/graph.json' }: MockBridgeOptions = {}): MockBridge {
  const page = globalThis as { __react2ap?: { send(text: string): void; receive(text: string): void } };
  const sent: ClientMessage[] = [];
  let uninstall: (() => void) | undefined;
  let toScreen = (_text: string) => {};
  const engine = new MockEngine(readGraph(graph), (text) => toScreen(text));

  return {
    install() {
      if (uninstall) return;
      const before = page.__react2ap;
      // A new object each time, by which the SDK knows a new connection.
      const native = {
        send(text: string) {
          let handle: () => void;
          try {
            const message = parseMessage(text);
            sent.push(message);
            handle = () => engine.receive(message);
          } catch (error) {
            handle = () => engine.refuse(error);
          }
          // The engine never answers before `send` returns.
          queueMicrotask(() => {
            if (page.__react2ap === native) handle();
          });
        },
        receive(_text: string) {},
      };
      toScreen = (text) => native.receive(text);
      page.__react2ap = native;

      let last = performance.now();
      const timer = setInterval(() => {
        const now = performance.now();
        engine.update((now - last) / 1000);
        last = now;
      }, 1000 / frameRate);
      uninstall = () => {
        clearInterval(timer);
        engine.disconnect();
        if (before) page.__react2ap = before;
        else delete page.__react2ap;
      };
    },
    automate: (id, value) => engine.automate(id, value),
    setTransport: (changes) => engine.setTransport(changes),
    pushStream: (id, data) => engine.pushStream(id, data),
    fail: (method, code) => engine.fail(method, code),
    sent: () => [...sent],
    uninstall() {
      uninstall?.();
      uninstall = undefined;
    },
  };
}

function readGraph(graph: string): MockGraph {
  if (graph.trimStart().startsWith('{')) return JSON.parse(graph) as MockGraph;
  // Not an import, which would keep the module out of browsers.
  const files = globalThis.process?.getBuiltinModule?.('node:fs');
  if (!files) throw new Error(`A browser cannot read ${graph}. Give createMockBridge the contents of the file`);
  if (!files.existsSync(graph)) throw new Error(`There is no ${graph}. 'react2ap check' makes it`);
  return JSON.parse(files.readFileSync(graph, 'utf8')) as MockGraph;
}
