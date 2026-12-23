import { useCallback, useMemo, useRef, useSyncExternalStore } from 'react';
import { onMessage } from '../core/bridge.ts';
import type { Hello, Preset, ResourceId, ResourceStatus } from '../core/index.ts';
import { add, notify, type Listeners } from '../core/listeners.ts';
import {
  chooseResource,
  deletePreset,
  getResource,
  getUiState,
  listPresets,
  loadPreset,
  resetResource,
  savePreset,
  setUiState,
  subscribeResource,
  type Json,
} from '../state/index.ts';
import { subscribeUiState } from '../state/ui.ts';
import { useLatest, waitForHello } from './common.ts';

interface PresetState {
  presets: readonly Preset[];
  currentId: string | null;
}

let presetState: PresetState = { presets: [], currentId: null };
let lastAudio: Hello['audio'] | undefined;
const presetListeners: Listeners = new Map();

function changePresets(changes: Partial<PresetState>): void {
  presetState = { ...presetState, ...changes };
  notify(presetListeners, 'presets', undefined);
}

onMessage('hello', ({ audio }) => {
  // The engine also says hello for new audio settings, which leave the preset as it is. Otherwise the host restored
  // a state, or a preset was loaded: then its answer comes next and names it.
  const isNewAudio =
    audio?.sampleRate !== lastAudio?.sampleRate || audio?.maxBlockSize !== lastAudio?.maxBlockSize;
  lastAudio = audio && { ...audio };
  if (!isNewAudio && presetState.currentId !== null) changePresets({ currentId: null });
});

async function refreshPresets(): Promise<void> {
  try {
    changePresets({ presets: await listPresets() });
  } catch (error) {
    console.error(error);
  }
}

function subscribePresets(listener: () => void): () => void {
  if (!presetListeners.has('presets')) void refreshPresets();
  return add(presetListeners, 'presets', listener);
}

const presetActions = {
  async load(id: string): Promise<void> {
    await loadPreset(id);
    changePresets({ currentId: id });
  },
  /** Replaces a preset of the user with the same name. */
  async save(name: string): Promise<Preset> {
    const preset = await savePreset(name);
    await refreshPresets();
    changePresets({ currentId: preset.id });
    return preset;
  },
  async remove(id: string): Promise<void> {
    await deletePreset(id);
    await refreshPresets();
  },
};

/** `current` is the preset that this screen loaded or saved last, also after changes to the parameters. */
export function usePreset(): typeof presetActions & { presets: readonly Preset[]; current: Preset | null } {
  const { presets, currentId } = useSyncExternalStore(subscribePresets, () => presetState);
  return { presets, current: presets.find(({ id }) => id === currentId) ?? null, ...presetActions };
}

/**
 * Like `useState`, for one key of the state that is saved with the project. The value has to be JSON.
 * Suspends until the engine answers, so that the stored value is there from the start.
 */
export function usePluginState<T>(
  key: string,
  initial: T,
): [value: T, setValue: (value: T | ((previous: T) => T)) => void] {
  waitForHello();
  const last = useRef<{ value: unknown; text: string | undefined }>({ value: undefined, text: undefined });
  // Every change copies the whole state. Only a different content counts.
  const read = () => {
    const value: unknown = getUiState()?.[key];
    if (value === last.current.value) return value;
    const text = JSON.stringify(value);
    if (text !== last.current.text) last.current = { value, text };
    return last.current.value;
  };
  const stored = useSyncExternalStore(subscribeUiState, read) as T | undefined;
  const latestInitial = useLatest(initial);
  const setValue = useCallback(
    (value: T | ((previous: T) => T)) => {
      const ui = getUiState();
      const previous = (ui?.[key] as T | undefined) ?? latestInitial.current;
      const next = typeof value === 'function' ? (value as (previous: T) => T)(previous) : value;
      setUiState({ ...ui, [key]: next as Json });
    },
    [key, latestInitial],
  );
  return [stored === undefined ? initial : stored, setValue];
}

/** Suspends until the engine answers. */
export function useResource(
  id: ResourceId,
): [status: ResourceStatus, actions: { choose(): Promise<ResourceStatus | null>; reset(): Promise<ResourceStatus> }] {
  waitForHello();
  const subscribe = useCallback((listener: () => void) => subscribeResource(id, listener), [id]);
  const status = useSyncExternalStore(subscribe, () => getResource(id));
  const actions = useMemo(() => ({ choose: () => chooseResource(id), reset: () => resetResource(id) }), [id]);
  return [status, actions];
}
