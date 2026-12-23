import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { Catalog } from './graph/catalog.ts';

const packages: Partial<Record<NodeJS.Platform, string>> = {
  darwin: '@react2ap/engine-darwin',
  win32: '@react2ap/engine-win32-x64',
};

/** The folder of the engine for this system. REACT2AP_ENGINE points to another one, such as a checkout. */
export function findEngine(): string {
  const chosen = process.env['REACT2AP_ENGINE'];
  if (chosen) return chosen;
  const name = packages[process.platform];
  if (!name) throw new Error(`There is no engine for ${process.platform}. Set REACT2AP_ENGINE to the folder of one`);
  try {
    return dirname(createRequire(import.meta.url).resolve(`${name}/package.json`));
  } catch {
    throw new Error(`${name} is not installed. Install the optional dependencies of @react2ap/sdk`);
  }
}

export function readCatalog(engine: string): Catalog {
  return JSON.parse(readFileSync(join(engine, 'contracts', 'blocks.json'), 'utf8')) as Catalog;
}
