import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { R2APError, type ParamId, type ParamValue } from '../core/index.ts';
import {
  getParameter,
  setParameter,
  setParameterNormalized,
  subscribeParameter,
  type ParamState,
} from '../parameters/index.ts';
import { rangeOf } from '../parameters/scale.ts';
import { waitForHello } from './common.ts';

export interface ParamInfoWithState<K extends ParamId = ParamId> {
  /** For a bool or a choice, the range of the index. */
  min: number;
  max: number;
  defaultValue: ParamValue<K>;
  unit: string | null;
  /** Empty unless the parameter is a choice. */
  options: readonly ParamValue<K>[];
  /** The value as the engine and the host show it. */
  text: string;
  /** From 0 to 1, along the scale of the parameter. */
  normalized: number;
  setNormalized(normalized: number): void;
  reset(): void;
}

/** The state of a parameter. Renders again only when this parameter changes. */
export function useParamState<K extends ParamId>(id: K): ParamState<K> {
  try {
    getParameter(id);
  } catch (error) {
    // Only when the page came without the defaults.
    if (error instanceof R2APError && error.code === 'E_DISCONNECTED') waitForHello();
    throw error;
  }
  const subscribe = useCallback((listener: () => void) => subscribeParameter(id, listener), [id]);
  return useSyncExternalStore(subscribe, () => getParameter(id));
}

/** Like `useState`, for a parameter in its own unit. */
export function useParameter<K extends ParamId>(
  id: K,
): [value: ParamValue<K>, setValue: (value: ParamValue<K>) => void, info: ParamInfoWithState<K>] {
  const { value, text, normalized, info } = useParamState(id);
  const actions = useMemo(
    () => ({
      setValue: (next: ParamValue<K>) => setParameter(id, next),
      setNormalized: (next: number) => setParameterNormalized(id, next),
      reset: () => setParameter(id, getParameter(id).info.default as ParamValue<K>),
    }),
    [id],
  );
  const [min, max] = rangeOf(info);
  return [
    value,
    actions.setValue,
    {
      min,
      max,
      defaultValue: info.default as ParamValue<K>,
      unit: 'unit' in info ? info.unit : null,
      options: (info.type === 'choice' ? info.options : []) as ParamValue<K>[],
      text,
      normalized,
      setNormalized: actions.setNormalized,
      reset: actions.reset,
    },
  ];
}
