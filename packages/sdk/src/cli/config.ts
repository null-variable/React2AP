import { existsSync, readFileSync } from 'node:fs';
import { SourceMap } from 'node:module';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { loadConfigFromFile, normalizePath } from 'vite';
import type { PluginDeclaration } from '../core/index.ts';
import { originHook } from '../core/origin.ts';
import type { Problem } from './graph/graph.ts';

export const configName = 'plugin.config.ts';

/** A place in the project's own code. `file` is relative to the project. The line is left out when it is not known. */
export interface Origin {
  file: string;
  line?: number;
}

/** A problem with the line it comes from, when that is known. */
export type LocatedProblem = Problem & Partial<Origin>;

export interface LoadedConfig {
  declaration: PluginDeclaration;
  /** The lines that made the declaration, its parameters and its nodes. */
  origins: WeakMap<object, Origin>;
  /** The project's files that the declaration is made from, as absolute paths with forward slashes. */
  files: string[];
}

/** The config or a test is missing, cannot be run, or exports something else. */
export class ConfigError extends Error {
  readonly origin: Origin;

  constructor(message: string, origin: Origin = { file: configName }) {
    super(message);
    this.origin = origin;
  }
}

/** Runs the `plugin.config.ts` of a project. `root` has to be a real path, without symbolic links. */
export async function loadConfig(root: string): Promise<LoadedConfig> {
  if (!existsSync(join(root, configName))) throw new ConfigError(`There is no ${configName} in ${root}`);

  const origins = new WeakMap<object, Origin>();
  const globals = globalThis as { [originHook]?: (part: object) => void };
  globals[originHook] = (part) => {
    const origin = findOrigin(new Error().stack, root);
    if (origin) origins.set(part, origin);
  };
  try {
    const { exported, files } = await runFile(root, configName);
    return { declaration: checkShape(exported), origins, files };
  } finally {
    delete globals[originHook];
  }
}

/** Runs a TypeScript file of a project the way Vite runs its config. Gives the object it exports and the files it is made from. */
export async function runFile(root: string, name: string): Promise<{ exported: object; files: string[] }> {
  // Makes Node write the lines of the TypeScript files into stack traces.
  process.setSourceMapsEnabled?.(true);
  try {
    const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' }, join(root, name), root, 'silent');
    const files = [join(root, name), ...(loaded?.dependencies ?? [])].map((file) => normalizePath(resolve(file)));
    return { exported: loaded?.config ?? {}, files: [...new Set(files)] };
  } catch (error) {
    const message = stripVTControlCharacters(error instanceof Error ? error.message : String(error));
    throw new ConfigError(message, (error instanceof Error && findOrigin(error.stack, root)) || { file: name });
  } finally {
    process.setSourceMapsEnabled?.(false);
  }
}

// Only what the compiler needs to run. The graph check looks at everything else.
function checkShape(config: unknown): PluginDeclaration {
  const { id, parameters, processor } = (config ?? {}) as Partial<Record<keyof PluginDeclaration, unknown>>;
  const isObject = (value: unknown) => typeof value === 'object' && value !== null;
  if (typeof id !== 'string' || !isObject(parameters) || !isObject(processor))
    throw new ConfigError('The default export has to be definePlugin({ ... }) with an id, parameters and a processor');
  return config as PluginDeclaration;
}

// Finds the innermost line of the project's own code in a stack trace.
function findOrigin(stack: string | undefined, root: string): Origin | undefined {
  for (const text of stack?.split('\n') ?? []) {
    const match = /(?:\(|\bat (?:async )?)((?:file:\/\/|\/|[A-Za-z]:[\\/])[^()]*):(\d+):(\d+)\)?$/.exec(text.trim());
    if (!match) continue;
    let file = match[1]!.startsWith('file:') ? fileURLToPath(match[1]!) : match[1]!;
    let line = Number(match[2]);
    // Vite runs the config from a temporary bundle, and bun does not apply its source map.
    if (file.includes('.timestamp-')) {
      const entry = readSourceMap(file)?.findEntry(line - 1, Number(match[3]) - 1);
      if (!entry || !('originalSource' in entry)) continue;
      file = entry.originalSource;
      line = entry.originalLine + 1;
    } else if (process.versions['bun']) {
      // In a project without "type": "module", bun gives lines of the bundle under the name of the config.
      continue;
    }
    const path = relative(root, file);
    if (path.startsWith('..') || isAbsolute(path) || path.split(sep).includes('node_modules')) continue;
    return { file: path.split(sep).join('/'), line };
  }
  return undefined;
}

function readSourceMap(file: string): SourceMap | undefined {
  if (!existsSync(file)) return undefined; // Vite removes the bundle after running it.
  const encoded = /\/\/# sourceMappingURL=data:application\/json[^,]*;base64,([\w+/=]+)\s*$/.exec(readFileSync(file, 'utf8'));
  return encoded ? new SourceMap(JSON.parse(Buffer.from(encoded[1]!, 'base64').toString())) : undefined;
}
