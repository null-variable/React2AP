// How Vite serves and bundles the screen of a project.
import react from '@vitejs/plugin-react';
import { Console } from 'node:console';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import {
  build,
  createLogger,
  normalizePath,
  resolveConfig,
  version as viteVersion,
  type InlineConfig,
  type Plugin,
} from 'vite';
import { bundleFormats } from './bundle.ts';
import { hashPath, hashValue, type ScreenEntry } from './cache.ts';
import type { Problem } from './graph/graph.ts';
import { lockName } from './project.ts';

const makePage = (entry: string) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/${entry}"></script>
  </body>
</html>
`;

/** The settings that a project does not have to make itself. `quiet` keeps the standard output free of Vite's messages. */
export async function makeScreenConfig(
  root: string,
  entry: string,
  command: 'serve' | 'build',
  quiet: boolean,
): Promise<InlineConfig> {
  const plugins: Plugin[] = existsSync(join(root, 'index.html')) ? [] : standardPage(root, entry);
  const config: InlineConfig = {
    root,
    clearScreen: false,
    plugins,
    ...(quiet ? { customLogger: createLogger('info', { console: new Console(process.stderr) as typeof console }) } : {}),
  };
  return (await needsReactPlugin(root, config, command)) ? { ...config, plugins: [...plugins, react()] } : config;
}

export interface ScreenOptions {
  root: string;
  entry: string;
  sdkVersion: string;
  /** Where the screen goes. It is emptied first. */
  folder: string;
  /** Where the bundles go, which are not part of the screen. */
  out: string;
  quiet: boolean;
}

/** Bundles the screen, unless `last` was made from the same. */
export async function buildScreen(
  options: ScreenOptions,
  last: ScreenEntry | undefined,
): Promise<{ problems: Problem[]; entry?: ScreenEntry }> {
  const { root, entry, folder, quiet } = options;
  // Read before the build, because Vite sets NODE_ENV in it.
  const variables = Object.entries(process.env)
    .filter(([name]) => name === 'NODE_ENV' || name.startsWith('VITE_'))
    .sort(([a], [b]) => (a < b ? -1 : 1));
  if (last && last.input === hashInput(options, variables, last.files) && last.output === hashPath(folder))
    return { problems: [], entry: last };

  const files = new Set<string>();
  try {
    const config = await makeScreenConfig(root, entry, 'build', quiet);
    await build({
      ...config,
      base: './',
      build: { outDir: folder, emptyOutDir: true },
      plugins: [...config.plugins!, collectFiles(files)],
      // Vite writes the progress of a build straight to the standard output, past the logger.
      ...(quiet ? { logLevel: 'warn' } : {}),
    });
  } catch (error) {
    const message = stripVTControlCharacters(error instanceof Error ? error.message : String(error));
    return { problems: [{ code: 'E_SCREEN', path: '', message }] };
  }
  const found = [...files].sort();
  return { problems: [], entry: { files: found, input: hashInput(options, variables, found), output: hashPath(folder)! } };
}

/**
 * All files of the project count, because a new one can change what an import or a glob finds. `files` adds those
 * from elsewhere, and the lock files of the package managers stand for the packages that only Vite uses.
 */
function hashInput({ root, entry, sdkVersion, out }: ScreenOptions, variables: unknown, files: string[]): string {
  const outPath = relative(root, out).split(sep).join('/');
  const skipped = new Set(['.git', '.react2ap', 'dist', 'tests', lockName, outPath]);
  const endings = Object.values(bundleFormats).flatMap(({ extension }) => extension || []);
  const skip = (path: string) =>
    skipped.has(path) || /(^|\/)node_modules$/.test(path) || endings.some((ending) => path.endsWith(ending));
  return hashValue([
    sdkVersion,
    viteVersion,
    entry,
    variables,
    hashPath(root, skip),
    [...files, ...packageLocks(root)].map((file) => [file, hashPath(file)]),
  ]);
}

/** Those of the folders above count too, as a project can be part of a workspace. */
function packageLocks(folder: string): string[] {
  const names = ['package-lock.json', 'bun.lock', 'bun.lockb', 'pnpm-lock.yaml', 'yarn.lock'];
  const files = names.map((name) => join(folder, name));
  const parent = dirname(folder);
  return parent === folder ? files : [...files, ...packageLocks(parent)];
}

/** Notes what a build reads. */
function collectFiles(files: Set<string>): Plugin {
  return {
    name: 'react2ap:files',
    configResolved({ configFileDependencies, envDir, mode, publicDir }) {
      for (const file of configFileDependencies) files.add(file);
      if (publicDir) files.add(publicDir);
      if (envDir) for (const end of ['', '.local', `.${mode}`, `.${mode}.local`]) files.add(join(envDir, `.env${end}`));
    },
    generateBundle() {
      for (const id of this.getModuleIds()) {
        const file = id.replace(/[?#].*$/, '');
        if (isAbsolute(file) && existsSync(file)) files.add(file);
      }
    },
  };
}

/** The `vite.config.ts` of a project may bring the plugin itself, and it does not work twice. */
async function needsReactPlugin(root: string, config: InlineConfig, command: 'serve' | 'build'): Promise<boolean> {
  try {
    createRequire(join(root, 'package.json')).resolve('react');
  } catch {
    return false;
  }
  // Vite sets NODE_ENV here, and React picks its development or production code by it.
  const mode = command === 'build' ? 'production' : 'development';
  const { plugins } = await resolveConfig(config, command, mode, mode);
  return !plugins.some(({ name }) => name.startsWith('vite:react'));
}

/** Stands in for a missing `index.html`. */
function standardPage(root: string, entry: string): Plugin[] {
  const page = makePage(entry);
  const file = normalizePath(join(root, 'index.html'));
  return [
    {
      name: 'react2ap:page',
      apply: 'serve',
      config: () => ({ optimizeDeps: { entries: [entry] } }),
      configureServer: (server) => () => {
        server.middlewares.use(async (request, response, next) => {
          // Vite has already turned the addresses of pages into this one.
          if (request.url?.split('?')[0] !== '/index.html') return next();
          try {
            const html = await server.transformIndexHtml('/index.html', page, request.originalUrl);
            response.setHeader('Content-Type', 'text/html');
            response.end(html);
          } catch (error) {
            next(error);
          }
        });
      },
    },
    {
      name: 'react2ap:built-page',
      apply: 'build',
      enforce: 'pre',
      resolveId: (source) => (normalizePath(source) === file ? file : undefined),
      load: (id) => (id === file ? page : undefined),
    },
  ];
}
