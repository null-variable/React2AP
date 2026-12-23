import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { onMessage } from '../core/bridge.ts';
import { onEvent, type MidiEvent, type Transport } from '../core/index.ts';
import { getHostInfo, getTransport, sendMidi, subscribeMidi, subscribeTransport, type HostInfo } from '../host/index.ts';
import { useLatest, waitForHello } from './common.ts';

let lastInfo: HostInfo | undefined;

/** The same object as long as nothing changed. */
function readHostInfo(): HostInfo {
  const info = getHostInfo();
  if (!lastInfo || JSON.stringify(info) !== JSON.stringify(lastInfo)) lastInfo = info;
  return lastInfo;
}

function subscribeHostInfo(listener: () => void): () => void {
  const stopHellos = onMessage('hello', listener);
  const stopLatency = onEvent('latency', listener);
  return () => {
    stopHellos();
    stopLatency();
  };
}

/** Suspends until the engine answers. */
export function useHostInfo(): HostInfo {
  waitForHello();
  return useSyncExternalStore(subscribeHostInfo, readHostInfo);
}

/** Renders when the host starts, stops or changes. With `position`, on every frame. */
export function useTransport({ position = false }: { position?: boolean } = {}): Transport {
  const subscribe = useCallback((listener: () => void) => subscribeTransport(listener, { position }), [position]);
  return useSyncExternalStore(subscribe, getTransport);
}

const midi = { send: sendMidi };

/** Listens to the MIDI that reaches the plugin, without rendering. */
export function useMidi(listener: (events: MidiEvent[]) => void): { send: (events: MidiEvent[]) => void } {
  const latest = useLatest(listener);
  useEffect(() => subscribeMidi((events) => latest.current(events)), [latest]);
  return midi;
}
