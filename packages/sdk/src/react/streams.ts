import { useEffect } from 'react';
import type { StreamId } from '../core/index.ts';
import {
  subscribeCorrelation,
  subscribeMeter,
  subscribeSpectrum,
  subscribeWaveform,
  type CorrelationData,
  type MeterData,
} from '../dsp/index.ts';
import { useLatest } from './common.ts';

/** `dt` is the time since the last call in milliseconds, and 0 for the first one. */
type Draw<T> = (data: T, dt: number) => void;

/** Calls `draw` in an animation frame whenever data came, without rendering. */
function useDraw<Id extends string, T>(
  subscribe: (id: Id, listener: (data: T) => void) => () => void,
  id: Id,
  draw: Draw<T>,
): void {
  const latest = useLatest(draw);
  useEffect(() => {
    let last: number | undefined;
    return subscribe(id, (data) => {
      const now = performance.now();
      const dt = last === undefined ? 0 : now - last;
      last = now;
      latest.current(data, dt);
    });
  }, [subscribe, id, latest]);
}

/** Draws the level of each frequency bin in dB. The next frame overwrites the array. */
export function useSpectrum(id: StreamId<'spectrum'>, draw: Draw<Float32Array>): void {
  useDraw(subscribeSpectrum, id, draw);
}

export function useMeter(id: StreamId<'meter'>, draw: Draw<MeterData>): void {
  useDraw(subscribeMeter, id, draw);
}

/** Draws the samples of each channel. The next frame overwrites the arrays. */
export function useWaveform(id: StreamId<'waveform'>, draw: Draw<Float32Array[]>): void {
  useDraw(subscribeWaveform, id, draw);
}

/** The next frame overwrites the points. */
export function useCorrelation(id: StreamId<'correlation'>, draw: Draw<CorrelationData>): void {
  useDraw(subscribeCorrelation, id, draw);
}
