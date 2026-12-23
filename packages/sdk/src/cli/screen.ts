// How Vite serves and bundles the screen of a project.
import react from '@vitejs/plugin-react';
import { Console } from 'node:console';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { build, createLogger, normalizePath, resolveConfig, type InlineConfig, type Plugin } from 'vite';
import type { Problem } from './graph/graph.ts';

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

/** Bundles the screen into `folder`, which is emptied first. */
export async function buildScreen(root: string, entry: string, folder: string, quiet: boolean): Promise<Problem[]> {
  try {
    const config = await makeScreenConfig(root, entry, 'build', quiet);
    await build({
      ...config,
      base: './',
      build: { outDir: folder, emptyOutDir: true },
      // Vite writes the progress of a build straight to the standard output, past the logger.
      ...(quiet ? { logLevel: 'warn' } : {}),
    });
    return [];
  } catch (error) {
    const message = stripVTControlCharacters(error instanceof Error ? error.message : String(error));
    return [{ code: 'E_SCREEN', path: '', message }];
  }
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
