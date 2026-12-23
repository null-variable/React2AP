import { onMessage } from '../core/bridge.ts';
import {
  connect,
  emit,
  getHello,
  invoke,
  onEvent,
  R2APError,
  type Preset,
  type ResourceId,
  type ResourceStatus,
} from '../core/index.ts';

export type { Preset, ResourceStatus };

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type UiState = { [key: string]: Json };

const maxUiBytes = 256 * 1024;
const uiDelayMs = 250;

/** What the engine does not have yet. */
let unsentUi: UiState | undefined;
let uiTimer: ReturnType<typeof setTimeout> | undefined;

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

/** What `setUiState` stored, also before the window was closed. Undefined when there is nothing. */
export function getUiState<T extends UiState>(): T | undefined {
  const ui = unsentUi ?? getHello()?.ui;
  return ui && Object.keys(ui).length > 0 ? (ui as T) : undefined;
}

/**
 * Replaces the state of the screen, which is saved with the project. For what rarely changes, like the open tab.
 * The engine gets the last value when no other came for 250 ms.
 */
export function setUiState<T extends UiState>(data: T): void {
  const text = JSON.stringify(data);
  if (storedSize(text) > maxUiBytes)
    throw new R2APError('E_TOO_LARGE', "The screen's state is larger than 256 KB");
  unsentUi = JSON.parse(text); // Later changes to the object must not get in.
  clearTimeout(uiTimer);
  uiTimer = setTimeout(sendUi, uiDelayMs);
}

/** The engine stores everything outside of ASCII as \uXXXX, and puts a space after each colon and comma. */
function storedSize(json: string): number {
  const separators = json.replace(/"(?:[^"\\]|\\.)*"/g, '').match(/[:,]/g)?.length ?? 0;
  return json.replace(/[^\x20-\x7e]/g, '\\u0000').length + separators;
}

async function sendUi(): Promise<void> {
  try {
    const hello = await connect();
    if (!unsentUi) return;
    emit('ui.set', { data: unsentUi });
    hello.ui = unsentUi;
    unsentUi = undefined;
  } catch (error) {
    console.error(error);
  }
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
