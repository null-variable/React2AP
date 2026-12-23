import { createHash } from 'node:crypto';

// Changing the namespace would change the VST3 class id of every plugin.
const classIdNamespace = Buffer.from('5875beb226314c268dcc0481769ba230', 'hex');

const codeCharacters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** The number a host knows a parameter by: the FNV-1a hash of the id without its top bit. */
export function makeHostId(id: string): number {
  let hash = 0x811c9dc5;
  for (const byte of Buffer.from(id)) hash = Math.imul(hash ^ byte, 0x01000193);
  return hash & 0x7fffffff;
}

/** A version 5 UUID of the plugin id, as 32 uppercase hex digits. */
export function makeClassId(pluginId: string): string {
  const bytes = createHash('sha1').update(classIdNamespace).update(pluginId).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  return bytes.toString('hex').toUpperCase();
}

/** The Audio Unit subtype of a plugin that declares no `pluginCode`. */
export function makePluginCode(pluginId: string): string {
  const bytes = createHash('sha256').update(pluginId).digest().subarray(0, 4);
  return Array.from(bytes, (byte) => codeCharacters[byte % codeCharacters.length]).join('');
}
