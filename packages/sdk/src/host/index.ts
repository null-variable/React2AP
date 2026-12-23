import { emit, getHello, R2APError, subscribe, type Hello, type MidiEvent, type Transport } from '../core/index.ts';

export type { MidiEvent, Transport };

export type HostInfo = Hello['host'] & {
  /** Null before the host starts the audio. */
  sampleRate: number | null;
  /** In samples. Null before the host starts the audio. */
  latency: number | null;
};

let transport: Transport = {
  playing: null,
  recording: null,
  bpm: null,
  timeSignature: null,
  loop: null,
  beats: null,
  seconds: null,
};
let isFollowing = false;

/** The engine only tells changes, so whoever asks later needs what came before. */
function followTransport(): void {
  if (isFollowing) return;
  isFollowing = true;
  subscribe('transport', (data) => (transport = data as Transport));
}

/** Throws `E_DISCONNECTED` before the connection. `connect` waits for it. */
export function getHostInfo(): HostInfo {
  const hello = getHello();
  if (!hello) throw new R2APError('E_DISCONNECTED', 'The host is not known before the connection');
  const { host, audio } = hello;
  return { ...host, sampleRate: audio?.sampleRate ?? null, latency: audio?.latency ?? null };
}

/**
 * The newest state. Everything is null until the engine answers the first call. The position is the one of the last
 * change, unless someone listens with `position`.
 */
export function getTransport(): Transport {
  followTransport();
  return transport;
}

/** Calls the listener when the host starts, stops or changes. With `position`, also for every frame. */
export function subscribeTransport(
  listener: (transport: Transport) => void,
  { position = false }: { position?: boolean } = {},
): () => void {
  followTransport(); // First, so that the listener finds the new state.
  const stopState = subscribe('transport', () => listener(transport));
  if (!position) return stopState;
  const stopPosition = subscribe('transport.position', (data) => {
    transport = { ...transport, ...(data as Pick<Transport, 'beats' | 'seconds'>) };
    listener(transport);
  });
  return () => {
    stopState();
    stopPosition();
  };
}

/** Listens to the MIDI that reaches the plugin. */
export function subscribeMidi(listener: (events: MidiEvent[]) => void): () => void {
  return subscribe('midi', (data) => listener((data as { events: MidiEvent[] }).events));
}

/** Plays events as if they came from the host. Their times count from the first one, in seconds. */
export function sendMidi(events: MidiEvent[]): void {
  emit('midi.send', { events });
}
