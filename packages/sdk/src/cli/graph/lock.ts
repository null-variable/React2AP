import type { Migration } from '../../core/index.ts';
import { isIdentifier } from './check.ts';
import type { PluginInfo, Problem } from './graph.ts';
import { makeHostId } from './identifiers.ts';

/** The contents of `react2ap.lock.json`: what a released plugin has promised to the projects of its users. */
export interface Lock {
  formats: PluginInfo['formats'];
  /** Host ids by parameter id. Ids that are gone stay, so that their numbers are not used again. */
  parameters: Record<string, number>;
  /** Block versions by node id. */
  blocks: Record<string, number>;
}

/** The text of the file. The same lock always gives the same bytes. */
export function serializeLock({ formats, parameters, blocks }: Lock): string {
  return `${JSON.stringify({ formats, parameters: sortKeys(parameters), blocks: sortKeys(blocks) }, null, 2)}\n`;
}

/** Reads the text of a lock file. Without a lock, the problem says why it cannot be used. */
export function parseLock(text: string): { lock: Lock } | { problem: Problem } {
  try {
    const root = readObject(JSON.parse(text), '', ['formats', 'parameters', 'blocks']);
    const formats = readObject(root['formats'], 'formats', ['clap', 'vst3', 'au']);
    const clap = readObject(formats['clap'], 'formats.clap', ['id']);
    const vst3 = readObject(formats['vst3'], 'formats.vst3', ['classId']);
    const au = readObject(formats['au'], 'formats.au', ['type', 'subtype', 'manufacturer']);
    return {
      lock: {
        formats: {
          clap: { id: readText(clap['id'], 'formats.clap.id') },
          vst3: { classId: readText(vst3['classId'], 'formats.vst3.classId') },
          au: {
            type: readText(au['type'], 'formats.au.type'),
            subtype: readText(au['subtype'], 'formats.au.subtype'),
            manufacturer: readText(au['manufacturer'], 'formats.au.manufacturer'),
          },
        },
        parameters: readNumbers(root['parameters'], 'parameters', 0),
        blocks: readNumbers(root['blocks'], 'blocks', 1),
      },
    };
  } catch (error) {
    if (error instanceof LockError) return { problem: { code: 'E_LOCK', path: error.path, message: error.message } };
    if (error instanceof SyntaxError)
      return { problem: { code: 'E_LOCK', path: '', message: `The lock file is not valid JSON: ${error.message}` } };
    throw error;
  }
}

export interface HostIds {
  /** The host ids of all parameters there are or have been. */
  hostIds: Map<string, number>;
  problems: Problem[];
}

/** Gives each parameter its locked host id, that of the parameter it was renamed from, or a new one. */
export function assignHostIds(ids: string[], migrations: Migration[], locked: Record<string, number>): HostIds {
  const problems: Problem[] = [];
  const fail = (code: string, path: string, message: string) => problems.push({ code, path, message });
  const declared = new Set(ids);
  const hostIds = new Map(Object.entries(locked));
  const dismissed = new Set<string>();

  const find = (id: string, path: string): number | undefined => {
    const hostId = hostIds.get(id);
    if (hostId === undefined) fail('E_MIGRATION', path, `No parameter in the lock file has the id ${id}`);
    return hostId;
  };
  migrations.forEach((migration, index) => {
    const path = `migrations[${index}]`;
    if ('rename' in migration) {
      // Looked up first, because the renames of one rule happen at the same time.
      const renames = Object.entries(migration.rename).map(([from, to]) => {
        const at = `${path}.rename.${from}`;
        return { from, to, at, hostId: find(from, at) };
      });
      for (const { from, to, at, hostId } of renames) {
        if (hostId === undefined) continue;
        dismissed.add(from);
        if ((hostIds.get(to) ?? hostId) !== hostId)
          fail('E_HOST_ID', at, `${to} already has a host id in the lock file, so it cannot take over that of ${from}`);
        else hostIds.set(to, hostId);
      }
    } else if ('map' in migration) {
      for (const id of Object.keys(migration.map)) find(id, `${path}.map.${id}`);
    } else if ('remove' in migration) {
      migration.remove.forEach((id, item) => {
        if (find(id, `${path}.remove[${item}]`) !== undefined) dismissed.add(id);
      });
    }
  });

  const goneIds = new Map<number, string>();
  for (const [id, hostId] of hostIds) {
    if (declared.has(id)) continue;
    goneIds.set(hostId, id);
    if (!dismissed.has(id))
      fail('E_LOCK', 'parameters', `Parameter ${id} is gone, and no migration renames or removes it`);
  }
  for (const id of ids) {
    if (hostIds.has(id)) continue;
    const hostId = makeHostId(id);
    const owner = goneIds.get(hostId);
    if (owner !== undefined)
      fail('E_HOST_ID', 'parameters', `The host id of ${id} belonged to ${owner}. Choose another id`);
    hostIds.set(id, hostId);
  }
  return { hostIds, problems };
}

class LockError extends Error {
  readonly path: string;

  constructor(path: string, message: string) {
    super(message);
    this.path = path;
  }
}

function readObject(value: unknown, path: string, names?: string[]): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new LockError(path, 'Expected an object in the lock file');
  const fields = value as Record<string, unknown>;
  const at = (name: string) => (path === '' ? name : `${path}.${name}`);
  for (const name of names ?? [])
    if (!Object.hasOwn(fields, name)) throw new LockError(at(name), 'Missing in the lock file');
  for (const name of Object.keys(fields))
    if (names && !names.includes(name)) throw new LockError(at(name), 'Unknown field in the lock file');
  return fields;
}

function readText(value: unknown, path: string): string {
  if (typeof value !== 'string' || value === '') throw new LockError(path, 'Expected a string in the lock file');
  return value;
}

function readNumbers(value: unknown, path: string, least: number): Record<string, number> {
  const fields = readObject(value, path);
  for (const [id, number] of Object.entries(fields)) {
    if (!isIdentifier(id)) throw new LockError(`${path}.${id}`, 'Not a valid id in the lock file');
    if (typeof number !== 'number' || !Number.isInteger(number) || number < least || number > 0x7fffffff)
      throw new LockError(`${path}.${id}`, `Expected an integer from ${least} to 2147483647 in the lock file`);
  }
  return fields as Record<string, number>;
}

// Sorted, so that the file does not change when parameters or blocks change places.
function sortKeys(numbers: Record<string, number>): Record<string, number> {
  return Object.fromEntries(Object.entries(numbers).sort(([a], [b]) => (a < b ? -1 : 1)));
}
