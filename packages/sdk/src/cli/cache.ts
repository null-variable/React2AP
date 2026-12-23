// Remembers what the last build was made from. Contents count, not times, which a checkout changes.
import { createHash, type Hash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const cacheName = '.react2ap/cache/build.json';
// Goes up when the entries change their meaning.
const cacheVersion = 1;

export interface ScreenEntry {
  /** What went into the screen, besides the files of the project. */
  files: string[];
  input: string;
  output: string;
}

export interface BundleEntry {
  input: string;
  output: string;
  /** Whether its validator accepted it. */
  passed: boolean;
}

export interface BuildCache {
  screen?: ScreenEntry;
  /** By the path of the bundle. */
  bundles: Record<string, BundleEntry>;
}

/** A cache that cannot be read is an empty one. */
export function readCache(root: string): BuildCache {
  try {
    const { version, screen, bundles } = JSON.parse(readFileSync(join(root, cacheName), 'utf8'));
    if (version !== cacheVersion || typeof bundles !== 'object' || bundles === null) return { bundles: {} };
    return { bundles, ...(Array.isArray(screen?.files) ? { screen } : {}) };
  } catch {
    return { bundles: {} };
  }
}

export function writeCache(root: string, cache: BuildCache): void {
  const file = join(root, cacheName);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ version: cacheVersion, ...cache }));
}

export const hashValue = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex');

/** Hashes a file, or a folder with all that is in it. `skip` gets paths below the folder. Null when nothing is there. */
export function hashPath(path: string, skip: (path: string) => boolean = () => false): string | null {
  const hash = createHash('sha256');
  try {
    if (statSync(path).isDirectory()) addFolder(hash, path, '', skip);
    else hash.update(readFileSync(path));
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code === 'ENOENT' || code === 'ENOTDIR') return null;
    throw error;
  }
  return hash.digest('hex');
}

function addFolder(hash: Hash, root: string, folder: string, skip: (path: string) => boolean): void {
  for (const name of readdirSync(join(root, folder)).sort()) {
    const path = folder === '' ? name : `${folder}/${name}`;
    if (skip(path)) continue;
    const file = join(root, path);
    const info = lstatSync(file);
    const add = (kind: string, content: string | Buffer) =>
      // The length keeps the end of one file apart from the start of the next.
      hash.update(JSON.stringify([kind, path, content.length])).update(content);
    if (info.isDirectory()) {
      add('folder', '');
      addFolder(hash, root, path, skip);
    } else if (info.isSymbolicLink()) add('link', readlinkSync(file));
    else if (info.isFile()) add(info.mode & 0o100 ? 'program' : 'file', readFileSync(file));
  }
}
