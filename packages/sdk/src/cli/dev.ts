// Serves the screen of a project while it is being made: to the development host, to a bundle in a DAW, or to a browser
// with the mock bridge in place of the engine.
import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createServer, normalizePath, type Plugin } from 'vite';
import {
  bundleFormats,
  checkPlatform,
  findContents,
  makeBundle,
  placeBundle,
  retry,
  writeResources,
  type BundleFormat,
} from './bundle.ts';
import { hashPath, hashValue } from './cache.ts';
import { makeGraph, type CheckResult, type MadeGraph } from './check.ts';
import { addScreenProgram, findBundle, findEngine, findHost } from './engine.ts';
import type { Graph, Problem } from './graph/graph.ts';
import { blocksFolder } from './own-blocks.ts';
import { lockName } from './project.ts';
import { makeScreenConfig } from './screen.ts';

const bundleFolder = '.react2ap/dev';
/** Has the same name for every plugin, so that the host finds it again after the plugin gets another name. */
const hostBundle = `${bundleFolder}/host/Plugin.clap`;

/** Where the screen is shown: in the development host, in a browser, or in a DAW by a bundle of a format. */
export type DevTarget = 'host' | 'mock' | BundleFormat;

export interface DevOptions {
  target: DevTarget;
  /** The first free one from Vite's standard port on, when left out. */
  port: number | undefined;
  /** Keeps the standard output free of Vite's messages. */
  quiet: boolean;
  /** Gets the result each time the declaration has changed, and the problems that the development host has. */
  onCheck: (result: DevResult) => void;
}

export interface DevResult extends CheckResult {
  /** The address of the screen. Missing when there are problems, as nothing runs then, and for a bundle without a screen. */
  url?: string;
  /** The path of the bundle that was made for a DAW. */
  bundle?: string;
}

/** What the server shows. */
interface Made extends MadeGraph {
  /** Stands for the contents of the files that go into the bundle. */
  contents?: string;
  /** Makes the bundle and returns its path. The screen comes from `url`. */
  bundle?: (url: string) => string;
}

/** Starts the server, which keeps the process running. With the development host, the process ends with its window. */
export async function startDev(root: string, sdkVersion: string, options: DevOptions): Promise<DevResult> {
  const { target, port, quiet, onCheck } = options;
  const unsupported = target === 'mock' ? [] : checkPlatform(target === 'host' ? [] : [target]);
  if (unsupported.length > 0) return { problems: unsupported, warnings: [] };
  const hostProgram = target === 'host' ? findHost(findEngine()) : undefined;
  const make = async (): Promise<Made> => {
    const made = await makeGraph(root, sdkVersion);
    return target === 'mock' ? made : addBundle(root, target, made);
  };
  const first = await make();
  if (first.graph === undefined) return first.result;

  // Changes wait until the first bundle is there.
  let start = (_url: string) => {};
  const started = new Promise<string>((resolve) => (start = resolve));
  const describe = ({ result, graph, bundle }: Made, url: string): DevResult => {
    const hasScreen = (JSON.parse(graph!) as Graph).plugin.ui !== null;
    const file = bundle?.(url);
    return {
      ...result,
      ...(target === 'mock' || hasScreen ? { url } : {}),
      ...(file === undefined || target === 'host' ? {} : { bundle: file }),
    };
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
      ...(target === 'mock' ? [mockBridge(current)] : []),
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
  if (url === undefined || (target !== 'mock' && !/^http:\/\/(127\.0\.0\.1|localhost|\[::1\])[:/]/.test(url))) {
    await server.close();
    const message = 'The server has to have an http address of this computer. See server.host and server.https of Vite';
    return { problems: [{ code: 'E_HOST', path: '', message }], warnings: [] };
  }
  try {
    const result = describe(first, url);
    start(url);
    if (hostProgram !== undefined) {
      runHost(
        hostProgram,
        join(root, hostBundle),
        (problems) => onCheck({ problems, warnings: [] }),
        (code) => void server.close().finally(() => process.exit(code)),
      );
    }
    return result;
  } catch (error) {
    await server.close();
    throw error;
  }
}

/** Opens the window of the development host, which follows the changes of `bundle` by itself. */
function runHost(
  program: string,
  bundle: string,
  onProblems: (problems: Problem[]) => void,
  onEnd: (exitCode: number) => void,
): void {
  const host = spawn(program, [bundle], { stdio: ['ignore', 'pipe', 'inherit'] });
  // A line for each time it has loaded the bundle.
  createInterface({ input: host.stdout }).on('line', (line) => {
    const { errors } = JSON.parse(line) as { errors?: Problem[] };
    if (errors) onProblems(errors);
  });
  const fail = (reason: string) => {
    onProblems([{ code: 'E_INTERNAL', path: '', message: `The development host ${reason}` }]);
    onEnd(3);
  };
  let isRunning = true;
  host.on('error', ({ message }) => {
    if (isRunning) fail(`does not run: ${message}`);
    isRunning = false;
  });
  host.on('close', (code, signal) => {
    if (!isRunning) return;
    isRunning = false;
    if (code === 0) onEnd(0);
    else fail(`ended with ${signal ?? `exit code ${code}`}`);
  });

  // The window does not outlive the command. Vite itself ends the process on SIGTERM.
  process.once('exit', () => {
    isRunning = false;
    host.kill();
  });
  process.once('SIGINT', () => process.exit(130));
  process.once('SIGHUP', () => process.exit(129));
}

/** Finds what goes into the bundle besides the graph. */
function addBundle(root: string, target: 'host' | BundleFormat, made: MadeGraph): Made {
  if (made.graph === undefined) return made;
  const text = made.graph;
  const graph = JSON.parse(text) as Graph;
  const { problems, warnings, files } = findContents(root, graph, made.library);
  const result = { problems, warnings: [...made.result.warnings, ...warnings] };
  // Without `files`, as a new file may solve the problem too.
  if (problems.length > 0) return { result };
  return {
    ...made,
    result,
    files: [...made.files!, ...files.map(({ from }) => normalizePath(join(root, from)))],
    contents: hashValue(files.map(({ from }) => [from, hashPath(join(root, from))])),
    bundle: (url) => {
      const addScreen = (resources: string) => {
        if (!graph.plugin.ui) return;
        writeFileSync(join(resources, 'dev.json'), JSON.stringify({ url }));
        addScreenProgram(findEngine(), resources);
      };
      const parts = { root, graph: text, files, addScreen };
      if (target === 'host') {
        // The host has an engine of its own and only reads the resources. It never sees them half written.
        const file = join(root, hostBundle);
        const resources = join(file, 'Contents/Resources');
        const next = `${file}.next`;
        rmSync(next, { recursive: true, force: true });
        writeResources(next, parts);
        retry(() => rmSync(resources, { recursive: true, force: true }));
        mkdirSync(dirname(resources), { recursive: true });
        retry(() => renameSync(next, resources));
        return file;
      }
      const folder = join(root, bundleFolder, target);
      const place = placeBundle(folder, graph.plugin, target);
      mkdirSync(folder, { recursive: true });
      // The plugin may have had another name.
      for (const name of readdirSync(folder))
        if (name !== basename(place.whole)) rmSync(join(folder, name), { recursive: true, force: true });
      const source = findBundle(findEngine(), bundleFormats[target].source);
      makeBundle(place, { ...parts, format: target, source });
      return place.file;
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
      const ownBlocks = `${normalizePath(join(server.config.root, blocksFolder))}/`;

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
      // Vite watches the whole project, but may miss changes right after the start.
      server.watcher.add(join(server.config.root, blocksFolder));
      server.watcher.on('all', (event, file) => {
        if (event === 'addDir' || event === 'unlinkDir') return;
        const changed = normalizePath(file);
        // It is not known what a declaration that does not run is made from, so any file may repair it.
        if (files && changed !== lockFile && !changed.startsWith(ownBlocks) && !files.includes(changed)) return;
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
