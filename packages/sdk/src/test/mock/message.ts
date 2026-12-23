// Reads what the screen sends as strictly as the engine does, so that mistakes show up without it.
import { protocolVersion } from '../../core/bridge.ts';
import { R2APError, type ClientMessage, type ClientMessageType, type ErrorCode } from '../../core/index.ts';

const maxMessageBytes = 1024 * 1024;
const maxUiBytes = 256 * 1024;

type Fields = Record<string, unknown>;
type Rule = [fits: (value: unknown) => boolean, wanted: string];

export const isObject = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const isValue = (value: unknown) =>
  typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value);

const isInteger = (value: unknown, min: number, max = Infinity) =>
  Number.isSafeInteger(value) && (value as number) >= min && (value as number) <= max;

const isRequest = (value: unknown) => isInteger(value, 1, 2 ** 31 - 1);

const isMidiEvent = (event: unknown) =>
  Array.isArray(event) &&
  event.length === 4 &&
  Number.isFinite(event[0]) &&
  event[0] >= 0 &&
  isInteger(event[1], 128, 255) &&
  isInteger(event[2], 0, 127) &&
  isInteger(event[3], 0, 127);

const text: Rule = [(value) => typeof value === 'string', 'a string'];
const object: Rule = [isObject, 'an object'];

const rules: Record<ClientMessageType, Record<string, Rule>> = {
  ready: { protocol: text, sdk: text },
  'param.begin': { id: text },
  'param.set': { id: text, value: [isValue, 'a number, a boolean or a string'] },
  'param.end': { id: text },
  call: { req: [isRequest, 'an integer from 1 to 2147483647'], method: text, args: object },
  subscribe: { topic: text },
  unsubscribe: { topic: text },
  'frame.ack': { seq: [(value) => isInteger(value, 1), 'a positive integer'] },
  'ui.set': { data: object },
  'ui.visible': { visible: [(value) => typeof value === 'boolean', 'a boolean'] },
  'midi.send': {
    events: [
      (value) => Array.isArray(value) && value.every(isMidiEvent),
      'an array of [seconds, status from 128 to 255, data 1, data 2]',
    ],
  },
};

const bytesOf = (content: string) => new TextEncoder().encode(content).length;

/** Throws the `R2APError` that the engine answers with. */
export function parseMessage(content: string): ClientMessage {
  if (bytesOf(content) > maxMessageBytes) throw new R2APError('E_TOO_LARGE', 'The message is larger than 1 MB');
  let message: unknown;
  try {
    message = JSON.parse(content);
  } catch (error) {
    throw new R2APError('E_MALFORMED', (error as Error).message);
  }
  if (!isObject(message)) throw new R2APError('E_MALFORMED', 'A message has to be an object');

  const { v, t, req, ...others } = message;
  const fail = (code: ErrorCode, problem: string): never => {
    throw new R2APError(code, problem, isRequest(req) ? (req as number) : undefined);
  };
  const failProtocol = (found: unknown): never => {
    throw new R2APError('E_PROTOCOL', `The engine speaks protocol ${protocolVersion}, the screen ${found}`);
  };
  if (!Number.isSafeInteger(v)) fail('E_MALFORMED', "'v' has to be an integer");
  if (typeof t !== 'string') return fail('E_MALFORMED', "'t' has to be a string");
  if (v !== 1) t === 'ready' ? failProtocol(v) : fail('E_MALFORMED', "'v' has to be 1");
  if (!Object.hasOwn(rules, t)) throw new R2APError('E_UNKNOWN_TYPE', `Unknown message type '${t}'`);
  if (t === 'ready') {
    // Before the other fields, which another version may have changed.
    const major = /^(\d+)\.\d+$/.exec(String(others['protocol']))?.[1];
    if (typeof others['protocol'] !== 'string' || major === undefined)
      fail('E_MALFORMED', `'protocol' has to be a version such as "1.0"`);
    if (Number(major) !== 1) failProtocol(others['protocol']);
  }

  const wanted = rules[t as ClientMessageType];
  for (const name of Object.keys(message))
    if (name !== 'v' && name !== 't' && !Object.hasOwn(wanted, name)) fail('E_MALFORMED', `Unknown field '${name}'`);
  for (const [name, [fits, description]] of Object.entries(wanted)) {
    if (!Object.hasOwn(message, name)) fail('E_MALFORMED', `Missing field '${name}'`);
    if (!fits(message[name])) fail('E_MALFORMED', `'${name}' has to be ${description}`);
  }
  if (t === 'ui.set' && bytesOf(JSON.stringify(others['data'])) > maxUiBytes)
    fail('E_TOO_LARGE', "The screen's state is larger than 256 KB");
  return message as unknown as ClientMessage;
}
