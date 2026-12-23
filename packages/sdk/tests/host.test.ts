import { afterEach, beforeEach, expect, test } from 'bun:test';
import { connect } from '../src/core/index.ts';
import {
  getHostInfo,
  getTransport,
  sendMidi,
  subscribeMidi,
  subscribeTransport,
  type MidiEvent,
} from '../src/host/index.ts';
import { closePage, draw, type Engine, hello, openPage } from './fake-page.ts';

const playing = {
  playing: true,
  recording: false,
  bpm: 120,
  timeSignature: [4, 4],
  loop: { start: 0, end: 16 },
  beats: 3.5,
  seconds: 1.75,
};

let engine: Engine;

beforeEach(() => {
  engine = openPage();
});

afterEach(closePage);

function start(changes: object = {}) {
  void connect();
  engine.say({ ...hello, ...changes });
  engine.take();
}

test('the host is known after the connection, with the newest latency', () => {
  expect(() => getHostInfo()).toThrow('not known before the connection');
  start();
  expect(getHostInfo()).toMatchObject({ format: 'clap', os: 'macos', sampleRate: null, latency: null });
  engine.say({ ...hello, audio: { sampleRate: 48000, maxBlockSize: 512, latency: 0 } });
  engine.say({ t: 'event', name: 'latency', data: { samples: 64 } });
  expect(getHostInfo()).toEqual({
    name: null,
    version: null,
    format: 'clap',
    os: 'macos',
    offline: false,
    sampleRate: 48000,
    latency: 64,
  });
});

test('the transport keeps its newest state', () => {
  start();
  expect(getTransport()).toMatchObject({ playing: null, bpm: null, beats: null });
  expect(engine.take()).toEqual([{ t: 'subscribe', topic: 'transport' }]);
  engine.say({ t: 'event', name: 'transport', data: playing });
  expect<unknown>(getTransport()).toEqual(playing);
});

test('only those who ask get the position', () => {
  start();
  const states: unknown[] = [];
  const positions: unknown[] = [];
  const stopStates = subscribeTransport((state) => states.push(state));
  engine.take();
  const stopPositions = subscribeTransport((state) => positions.push(state), { position: true });
  expect(engine.take()).toEqual([{ t: 'subscribe', topic: 'transport.position' }]);
  engine.say({ t: 'event', name: 'transport', data: playing });
  engine.say({ t: 'frame', seq: 1, data: { transport: { beats: 4, seconds: 2 } } });
  draw();
  const moved = { ...playing, beats: 4, seconds: 2 };
  expect(states).toEqual([playing]);
  expect(positions).toEqual([playing, moved]);
  expect<unknown>(getTransport()).toEqual(moved);
  engine.take();
  stopPositions();
  stopStates();
  expect(engine.take()).toEqual([{ t: 'unsubscribe', topic: 'transport.position' }]);
});

test('MIDI goes both ways', () => {
  start();
  const got: MidiEvent[] = [];
  const stop = subscribeMidi((events) => got.push(...events));
  const events: MidiEvent[] = [
    [0, 144, 60, 100],
    [0.012, 128, 60, 0],
  ];
  engine.say({ t: 'event', name: 'midi', data: { events } });
  expect(got).toEqual(events);
  sendMidi(events);
  stop();
  expect(engine.take()).toEqual([
    { t: 'subscribe', topic: 'midi' },
    { t: 'midi.send', events },
    { t: 'unsubscribe', topic: 'midi' },
  ]);
});
