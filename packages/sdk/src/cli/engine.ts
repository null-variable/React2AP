import { cpSync, existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import type { Catalog } from './graph/catalog.ts';

const packages: Partial<Record<NodeJS.Platform, string>> = {
  darwin: '@react2ap/engine-darwin',
  win32: '@react2ap/engine-win32-x64',
  linux: '@react2ap/engine-linux-x64',
};

export interface Engine {
  /** The package it comes from, or REACT2AP_ENGINE. */
  source: string;
  folder: string;
}

/** contracts/versions.json of an engine. */
export interface EngineVersions {
  engine: string;
  protocol: string;
  graph: string;
}

/** The engine for this system. REACT2AP_ENGINE points to the folder of another one, such as a checkout. */
export function findEngine(): Engine {
  const chosen = process.env['REACT2AP_ENGINE'];
  if (chosen) return { source: 'REACT2AP_ENGINE', folder: resolve(chosen) };
  const name = packages[process.platform];
  if (!name) throw new Error(`There is no engine for ${process.platform}. Set REACT2AP_ENGINE to the folder of one`);
  try {
    return { source: name, folder: dirname(createRequire(import.meta.url).resolve(`${name}/package.json`)) };
  } catch {
    throw new Error(`${name} is not installed. Install the optional dependencies of @react2ap/sdk`);
  }
}

/** The program that renders a graph without a window or an audio device. */
export function findRunner({ folder }: Engine): string {
  const file = findProgram(folder, 'react2ap_runner');
  if (!existsSync(file)) throw new Error(`The engine has no runner: ${file}`);
  return file;
}

const findProgram = (folder: string, name: string) =>
  join(folder, 'bin', process.platform === 'win32' ? `${name}.exe` : name);

/** The program that shows a plugin in a window and plays it. */
export function findHost({ folder }: Engine): string {
  const file = findProgram(folder, 'react2ap_devhost');
  if (!existsSync(file)) throw new Error(`The engine has no development host: ${file}`);
  return file;
}

/** The program that shows the screen of a plugin on Linux. Other systems show it without one. */
export function findScreenProgram({ folder }: Engine): string | undefined {
  if (process.platform !== 'linux') return undefined;
  const file = findProgram(folder, 'react2ap_screen');
  if (!existsSync(file)) throw new Error(`The engine has no program for screens: ${file}`);
  return file;
}

/** Puts the program for screens where the plugin looks for it. */
export function addScreenProgram(engine: Engine, resources: string): void {
  const file = findScreenProgram(engine);
  if (file !== undefined) cpSync(file, join(resources, 'react2ap_screen'));
}

/** A prebuilt plugin without a graph. */
export function findBundle({ folder }: Engine, name: string): string {
  const file = join(folder, 'plugins', name);
  if (!existsSync(file)) throw new Error(`The engine has no plugin to copy: ${file}`);
  return file;
}

const readContract = ({ folder }: Engine, name: string): unknown =>
  JSON.parse(readFileSync(join(folder, 'contracts', name), 'utf8'));

export const readCatalog = (engine: Engine) => readContract(engine, 'blocks.json') as Catalog;
export const readVersions = (engine: Engine) => readContract(engine, 'versions.json') as EngineVersions;
