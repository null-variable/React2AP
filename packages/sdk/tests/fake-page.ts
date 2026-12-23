// A page with an engine behind it, for tests without a browser.
import { expect } from 'bun:test';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { readContract } from '../scripts/contracts.ts';
import { getHello } from '../src/core/index.ts';

const isMessage = new Ajv2020({ strict: false }).compile(readContract('bridge.schema.json') as object);

export const hello = {
  t: 'hello',
  protocol: '1.0',
  engine: '0.1.0',
  plugin: { id: 'com.vendor.test', name: 'Test', version: '1.0.0', kind: 'effect' },
  host: { name: null, version: null, format: 'clap', os: 'macos', offline: false },
  audio: null,
  frameRate: 60,
  parameters: [],
  streams: [{ id: 'spectrum', kind: 'spectrum', size: 2048 }],
  resources: [],
  ui: {},
};

export const page = Object.assign(new EventTarget(), {
  hidden: false,
  alerts: [] as string[],
  createElement: () => ({ style: {}, setAttribute() {}, textContent: '' }),
  documentElement: { append: (box: { textContent: string }) => page.alerts.push(box.textContent) },
});
export const world = globalThis as Record<string, any>;
let frames: (() => void)[] = [];

/** An engine that keeps what it gets. Every message in both directions has to fit the schema. */
export class Engine {
  sent: Record<string, any>[] = [];
  send = (text: string) => {
    const message = JSON.parse(text);
    expect([message, isMessage(message)]).toEqual([message, true]);
    this.sent.push(message);
  };
  receive = (_text: string) => {};
  say(message: object) {
    const full = { v: 1, ...message };
    expect([full, isMessage(full)]).toEqual([full, true]);
    this.receive(JSON.stringify(full));
  }
  /** What came since the last time, without the version. */
  take() {
    return this.sent.splice(0).map(({ v: _, ...rest }) => rest);
  }
}

export function draw() {
  for (const callback of frames.splice(0)) callback();
}

export function openPage(): Engine {
  world['document'] = page;
  world['requestAnimationFrame'] = (callback: () => void) => frames.push(callback);
  page.hidden = false;
  page.alerts = [];
  return (world['__react2ap'] = new Engine());
}

export function closePage() {
  draw();
  delete world['__react2ap'];
  getHello(); // Notices that the engine is gone.
  delete world['document'];
  delete world['requestAnimationFrame'];
}
