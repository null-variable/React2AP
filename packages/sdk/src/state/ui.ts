import { onMessage } from '../core/bridge.ts';
import { connect, emit, getHello, R2APError } from '../core/index.ts';
import { add, notify, type Listeners } from '../core/listeners.ts';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type UiState = { [key: string]: Json };

const maxUiBytes = 256 * 1024;
const uiDelayMs = 250;

/** What the engine does not have yet. */
let unsentUi: UiState | undefined;
let uiTimer: ReturnType<typeof setTimeout> | undefined;
const listeners: Listeners = new Map();

onMessage('hello', () => notify(listeners, 'ui', undefined));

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
  notify(listeners, 'ui', undefined);
}

/** For the hooks. Calls the listener after `setUiState`, and whenever the engine sends its whole state. */
export function subscribeUiState(listener: () => void): () => void {
  return add(listeners, 'ui', listener);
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
