// Serves the screen of a project to a browser, with the mock bridge in place of the engine.
import react from '@vitejs/plugin-react';
import { Console } from 'node:console';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLogger, createServer, normalizePath, resolveConfig, type InlineConfig, type Plugin } from 'vite';
import { makeGraph, type CheckResult, type MadeGraph } from './check.ts';
import { lockName } from './project.ts';

export interface DevOptions {
  /** The first free one from Vite's standard port on, when left out. */
  port: number | undefined;
  /** Keeps the standard output free of Vite's messages. */
  quiet: boolean;
  /** Gets the result each time the declaration has changed. */
  onCheck: (result: CheckResult) => void;
}

export interface DevResult extends CheckResult {
  /** Missing when there are problems, as nothing runs then. */
  url?: string;
}

const entry = 'src/main.tsx';
const page = `<!doctype html>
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

/** Starts the server, which keeps the process running. */
export async function startMockDev(root: string, sdkVersion: string, options: DevOptions): Promise<DevResult> {
  const first = await makeGraph(root, sdkVersion);
  if (first.graph === undefined) return first.result;

  const { port, quiet, onCheck } = options;
  const hasPage = existsSync(join(root, 'index.html'));
  const config: InlineConfig = {
    root,
    clearScreen: false,
    server: { ...(port === undefined ? {} : { port, strictPort: true }), watch: { ignored: ['**/.react2ap/**'] } },
    plugins: [mockBridge(first, () => makeGraph(root, sdkVersion), onCheck), ...(hasPage ? [] : [standardPage()])],
    ...(quiet ? { customLogger: createLogger('info', { console: new Console(process.stderr) as typeof console }) } : {}),
  };
  if (await needsReactPlugin(root, config)) config.plugins!.push(react());

  const server = await createServer(config);
  try {
    await server.listen();
  } catch (error) {
    await server.close();
    if (port === undefined || !(error as Error).message.includes('already in use')) throw error;
    return { problems: [{ code: 'E_PORT', path: '', message: `Port ${port} is already in use` }], warnings: [] };
  }
  return { ...first.result, url: server.resolvedUrls!.local[0]! };
}

/** The `vite.config.ts` of a project may bring the plugin itself, and it does not work twice. */
async function needsReactPlugin(root: string, config: InlineConfig): Promise<boolean> {
  try {
    createRequire(join(root, 'package.json')).resolve('react');
  } catch {
    return false;
  }
  const { plugins } = await resolveConfig(config, 'serve');
  return !plugins.some(({ name }) => name.startsWith('vite:react'));
}

/** Stands in for a missing `index.html`. */
function standardPage(): Plugin {
  return {
    name: 'react2ap:page',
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
  };
}

function mockBridge(first: MadeGraph, make: () => Promise<MadeGraph>, onCheck: DevOptions['onCheck']): Plugin {
  const name = 'react2ap:mock';
  const id = `\0${name}`;
  // By its path, so that Vite does not find a new dependency and load the page twice.
  const mockFile = normalizePath(fileURLToPath(new URL('../test/mock/index.js', import.meta.url)));
  let base = '/';
  let { graph, files } = first;
  let hasProblems = false;
  const describe = ({ result, graph }: MadeGraph) => JSON.stringify([result, graph]);
  let told = describe(first);

  return {
    name,
    // `localhost` has two addresses. When one is in use, bun takes the other, and two servers have the same URL.
    config: ({ server }) => (server?.host === undefined ? { server: { host: '127.0.0.1' } } : undefined),
    configResolved(config) {
      base = config.base;
    },
    resolveId: (source) => (source === id ? id : undefined),
    load: (source) =>
      source === id
        ? `import { createMockBridge } from ${JSON.stringify(mockFile)};
createMockBridge({ graph: ${JSON.stringify(graph)} }).install();`
        : undefined,
    transformIndexHtml: {
      order: 'post',
      // Modules run in the order of the page, so this one is ahead of the screen.
      handler: () => [
        { tag: 'script', attrs: { type: 'module', src: `${base}@id/__x00__${name}` }, injectTo: 'head-prepend' },
      ],
    },
    configureServer(server) {
      const { hot, moduleGraph } = server.environments.client;
      const lockFile = normalizePath(join(server.config.root, lockName));

      const update = async () => {
        const made = await make();
        files = made.files;
        // The watcher may tell of one change twice.
        const next = describe(made);
        if (next === told) return;
        told = next;
        onCheck(made.result);
        if (made.graph === undefined) {
          hasProblems = true;
          const message = made.result.problems
            .map(({ file, line, code, message }) => `${[file, line].filter(Boolean).join(':')}: ${code}: ${message}`)
            .join('\n');
          hot.send({ type: 'error', err: { message, stack: '', plugin: 'react2ap' } });
          return;
        }
        if (files) server.watcher.add(files);
        if (made.graph === graph && !hasProblems) return;
        graph = made.graph;
        hasProblems = false;
        const module = moduleGraph.getModuleById(id);
        if (module) moduleGraph.invalidateModule(module);
        hot.send({ type: 'full-reload' });
      };

      // One at a time. Changes during a run lead to one more.
      let last = Promise.resolve();
      let timer: NodeJS.Timeout | undefined;
      if (files) server.watcher.add(files);
      server.watcher.on('all', (event, file) => {
        if (event === 'addDir' || event === 'unlinkDir') return;
        const changed = normalizePath(file);
        // It is not known what a declaration that does not run is made from, so any file may repair it.
        if (files && changed !== lockFile && !files.includes(changed)) return;
        // The watcher drops changes of a file for 50 ms after it has told of one, so the files are read after that.
        clearTimeout(timer);
        timer = setTimeout(() => {
          last = last.then(update).catch((error: Error) => server.config.logger.error(error.message, { error }));
        }, 100);
      });
    },
  };
}
