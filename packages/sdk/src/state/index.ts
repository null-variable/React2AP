import { onMessage } from '../core/bridge.ts';
import {
  getHello,
  invoke,
  onEvent,
  R2APError,
  type Preset,
  type ResourceId,
  type ResourceStatus,
} from '../core/index.ts';

export type { Preset, ResourceStatus };
export { getUiState, setUiState, type Json, type UiState } from './ui.ts';

/** The presets of the plugin and those of the user. */
export function listPresets(): Promise<Preset[]> {
  return invoke('preset.list', {});
}

export async function loadPreset(id: string): Promise<void> {
  await invoke('preset.load', { id });
}

/** Saves the current state for the user, and replaces a preset of the same name. */
export function savePreset(name: string): Promise<Preset> {
  return invoke('preset.save', { name });
}

export async function deletePreset(id: string): Promise<void> {
  await invoke('preset.delete', { id });
}

/** Throws `E_DISCONNECTED` before the connection. `connect` waits for it. */
export function getResource(id: ResourceId): ResourceStatus {
  const hello = getHello();
  if (!hello) throw new R2APError('E_DISCONNECTED', `Resource '${id}' is not known before the connection`);
  const found = hello.resources.find((resource) => resource.id === id);
  if (!found) throw new R2APError('E_UNKNOWN_RESOURCE', `There is no resource '${id}'`);
  return found;
}

/** Lets the user choose a file. Null when the user cancels. */
export function chooseResource(id: ResourceId): Promise<ResourceStatus | null> {
  return invoke('resource.choose', { id });
}

/** Goes back to the file that came with the plugin. */
export function resetResource(id: ResourceId): Promise<ResourceStatus> {
  return invoke('resource.reset', { id });
}

/** Calls the listener when the resource changes, and whenever the engine sends its whole state. */
export function subscribeResource(id: ResourceId, listener: (status: ResourceStatus) => void): () => void {
  const pass = (status: ResourceStatus) => {
    if (status.id === id) listener(status);
  };
  const stopEvents = onEvent('resource', pass);
  const stopHellos = onMessage('hello', ({ resources }) => resources.forEach(pass));
  return () => {
    stopEvents();
    stopHellos();
  };
}

/** Asks the host for another size of the window. Gives the size that the window got. */
export function resizeWindow(width: number, height: number): Promise<{ width: number; height: number }> {
  return invoke('ui.resize', { width, height });
}
