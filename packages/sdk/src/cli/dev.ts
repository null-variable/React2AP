// Serves the screen of a project while it is being made: to a browser with the mock bridge in place of the engine, or
// to a bundle in a DAW.
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, normalizePath, type Plugin } from 'vite';
import { bundleFormats, bundleName, checkPlatform, findContents, makeBundle, type BundleFormat } from './bundle.ts';
import { hashPath, hashValue } from './cache.ts';
import { makeGraph, type CheckResult, type MadeGraph } from './check.ts';
import { findBundle, findEngine } from './engine.ts';
import type { Graph } from './graph/graph.ts';
import { lockName } from './project.ts';
import { makeScreenConfig } from './screen.ts';

const bundleFolder = '.react2ap/dev';

export interface DevOptions {
  /** The bundle to make for a DAW. Without it, the screen is for a browser. */
  format: BundleFormat | undefined;
  /** The first free one from Vite's standard port on, when left out. */
  port: number | undefined;
  /** Keeps the standard output free of Vite's messages. */
  quiet: boolean;
  /** Gets the result each time the declaration has changed. */
  onCheck: (result: DevResult) => void;
}

export interface DevResult extends CheckResult {
  /** The address of the screen. Missing when there are problems, as nothing runs then, and for a bundle without a screen. */
  url?: string;
  /** The path of the bundle that was made. */
  bundle?: string;
}

/** What the server shows. */
interface Made extends MadeGraph {
  /** Stands for the contents of the files that go into the bundle. */
  contents?: string;
  /** Makes the bundle and returns its path. The screen comes from `url`. */
  bundle?: (url: string) => string;
}

/** Starts the server, which keeps the process running. */
export async function startDev(root: string, sdkVersion: string, options: DevOptions): Promise<DevResult> {
  const { format, port, quiet, onCheck } = options;
  const unsupported = format === undefined ? [] : checkPlatform();
  if (unsupported.length > 0) return { problems: unsupported, warnings: [] };
  const make = async (): Promise<Made> => {
    const made = await makeGraph(root, sdkVersion);
    return format === undefined ? made : addBundle(root, format, made);
  };
  const first = await make();
  if (first.graph === undefined) return first.result;

  // Changes wait until the first bundle is there.
  let start = (_url: string) => {};
  const started = new Promise<string>((resolve) => (start = resolve));
  const describe = ({ result, graph, bundle }: Made, url: string): DevResult => {
    const hasScreen = (JSON.parse(graph!) as Graph).plugin.ui !== null;
    return { ...result, ...(format === undefined || hasScreen ? { url } : {}), ...(bundle ? { bundle: bundle(url) } : {}) };
  };

  const current = { graph: first.graph };
  const config = await makeScreenConfig(root, first.entry!, 'serve', quiet);
  const server = await createServer({
    ...config,
    server: { ...(port === undefined ? {} : { port, strictPort: true }), watch: { ignored: ['**/.react2ap/**'] } },
    plugins: [
      followDeclaration(first, current, make, async (made) =>
        onCheck(made.bundle ? describe(made, await started) : made.result),
      ),
      ...(format === undefined ? [mockBridge(current)] : []),
      ...config.plugins!,
    ],
  });
  try {
    await server.listen();
  } catch (error) {
    await server.close();
    if (port === undefined || !(error as Error).message.includes('already in use')) throw error;
    return { problems: [{ code: 'E_PORT', path: '', message: `Port ${port} is already in use` }], warnings: [] };
  }
  const url = server.resolvedUrls!.local[0];
  // The engine takes no other addresses.
  if (url === undefined || (format !== undefined && !/^http:\/\/(127\.0\.0\.1|localhost|\[::1\])[:/]/.test(url))) {
    await server.close();
    const message = 'The server has to have an http address of this computer. See server.host and server.https of Vite';
    return { problems: [{ code: 'E_HOST', path: '', message }], warnings: [] };
  }
  try {
    const result = describe(first, url);
    start(url);
    return result;
  } catch (error) {
    await server.close();
    throw error;
  }
}

/** Finds what goes into the bundle besides the graph. */
function addBundle(root: string, format: BundleFormat, made: MadeGraph): Made {
  if (made.graph === undefined) return made;
  const source = findBundle(findEngine(), bundleFormats[format].source);
  const text = made.graph;
  const graph = JSON.parse(text) as Graph;
  const { problems, warnings, files } = findContents(root, graph);
  const result = { problems, warnings: [...made.result.warnings, ...warnings] };
  // Without `files`, as a new file may solve the problem too.
  if (problems.length > 0) return { result };
  const folder = join(root, bundleFolder, format);
  return {
    ...made,
    result,
    files: [...made.files!, ...files.map(({ from }) => normalizePath(join(root, from)))],
    contents: hashValue(files.map(({ from }) => [from, hashPath(join(root, from))])),
    bundle: (url) => {
      // The plugin may have had another name.
      rmSync(folder, { recursive: true, force: true });
      const file = join(folder, bundleName(graph.plugin, format));
      const addScreen = (resources: string) => {
        if (graph.plugin.ui) writeFileSync(join(resources, 'dev.json'), JSON.stringify({ url }));
      };
      makeBundle(file, { root, format, source, graph: text, files, addScreen });
      return file;
    },
  };
}

/** Makes the graph again when the declaration changes. `current` always has the last good one. */
function followDeclaration(
  first: Made,
  current: { graph: string },
  make: () => Promise<Made>,
  onMade: (made: Made) => void | Promise<void>,
): Plugin {
  let { files } = first;
  let hasProblems = false;
  const describe = ({ result, graph, contents }: Made) => JSON.stringify([result, graph, contents]);
  let told = describe(first);

  return {
    name: 'react2ap:declaration',
    // `localhost` has two addresses. When one is in use, bun takes the other, and two servers have the same URL.
    config: ({ server }) => (server?.host === undefined ? { server: { host: '127.0.0.1' } } : undefined),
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
        await onMade(made);
        if (made.graph === undefined) {
          hasProblems = true;
          const message = made.result.problems
            .map(({ file, line, code, message }) => `${[file, line].filter(Boolean).join(':')}: ${code}: ${message}`)
            .join('\n');
          hot.send({ type: 'error', err: { message, stack: '', plugin: 'react2ap' } });
          return;
        }
        if (files) server.watcher.add(files);
        if (made.graph === current.graph && !hasProblems) return;
        current.graph = made.graph;
        hasProblems = false;
        const module = moduleGraph.getModuleById(mockId);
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

const mockName = 'react2ap:mock';
const mockId = `\0${mockName}`;

/** Puts the mock bridge into the page. */
function mockBridge(current: { graph: string }): Plugin {
  // By its path, so that Vite does not find a new dependency and load the page twice.
  const mockFile = normalizePath(fileURLToPath(new URL('../test/mock/index.js', import.meta.url)));
  let base = '/';
  return {
    name: mockName,
    configResolved(config) {
      base = config.base;
    },
    resolveId: (source) => (source === mockId ? mockId : undefined),
    load: (source) =>
      source === mockId
        ? `import { createMockBridge } from ${JSON.stringify(mockFile)};
createMockBridge({ graph: ${JSON.stringify(current.graph)} }).install();`
        : undefined,
    transformIndexHtml: {
      order: 'post',
      // Modules run in the order of the page, so this one is ahead of the screen.
      handler: () => [
        { tag: 'script', attrs: { type: 'module', src: `${base}@id/__x00__${mockName}` }, injectTo: 'head-prepend' },
      ],
    },
  };
}
