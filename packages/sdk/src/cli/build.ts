// Makes the bundles that hosts load: the prebuilt engine with the graph, the screen and the files of a plugin.
import { availableParallelism } from 'node:os';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { bundleFormats, describeBundle, signBundle, type BundleFormat } from './bundle.ts';
import { hashPath, hashValue, readCache, writeCache } from './cache.ts';
import { makeGraph, type CheckResult } from './check.ts';
import { findBundle, findEngine } from './engine.ts';
import type { Graph, Problem } from './graph/graph.ts';
import { serializeLock } from './graph/lock.ts';
import { checkPresets, presetFolder } from './presets.ts';
import { lockName } from './project.ts';
import { buildScreen } from './screen.ts';
import { runTests, type TestResult } from './test.ts';
import { validateBundle, type Validation } from './validate.ts';

const screenFolder = '.react2ap/ui';

export interface BuildOptions {
  formats: BundleFormat[];
  skipTests: boolean;
  /** An absolute path. */
  out: string;
  /** Keeps the standard output free of Vite's messages. */
  quiet: boolean;
}

export interface BuildResult extends CheckResult, Partial<Pick<TestResult, 'checks' | 'tests'>> {
  /** `unchanged` stands for a bundle of an earlier build that is still right. */
  bundles: { format: BundleFormat; file: string; unchanged: boolean; validation: Validation }[];
}

export async function buildPlugin(root: string, sdkVersion: string, options: BuildOptions): Promise<BuildResult> {
  if (process.platform !== 'darwin') {
    const message = `Bundles can only be made on macOS for now, not on ${process.platform}`;
    return { problems: [{ code: 'E_PLATFORM', path: '', message }], warnings: [], bundles: [] };
  }
  const made = await makeGraph(root, sdkVersion);
  if (made.graph === undefined) return { ...made.result, bundles: [] };
  const graph = JSON.parse(made.graph) as Graph;
  const engine = findEngine();
  const sources = options.formats.map((format) => ({ format, source: findBundle(engine, bundleFormats[format].source) }));

  const presets = checkPresets(root, graph);
  const files = graph.graph.resources.flatMap((resource) => resource.default ?? []);
  const problems = [...findMissing(root, graph), ...presets.problems];
  let result: Omit<BuildResult, 'bundles'> = { problems, warnings: [...made.result.warnings, ...presets.warnings] };
  if (problems.length > 0) return { ...result, bundles: [] };

  if (!options.skipTests) {
    const tested = await runTests(root, sdkVersion, { update: false, filter: undefined, jobs: availableParallelism() });
    result = { ...tested, warnings: [...tested.warnings, ...presets.warnings] };
    if (tested.problems.length > 0) return { ...result, bundles: [] };
  }

  const cache = readCache(root);
  const screen = join(root, screenFolder);
  if (graph.plugin.ui) {
    const { out, quiet } = options;
    const built = await buildScreen({ root, entry: made.entry!, sdkVersion, folder: screen, out, quiet }, cache.screen);
    if (!built.entry) return { ...result, problems: built.problems, bundles: [] };
    cache.screen = built.entry;
    writeCache(root, cache);
  }

  const contents = [
    sdkVersion,
    made.graph,
    graph.plugin.ui ? cache.screen!.output : null,
    [...files, ...presets.names.map((name) => `${presetFolder}/${name}`)].map((path) => [path, hashPath(join(root, path))]),
  ];
  mkdirSync(options.out, { recursive: true });
  const copies = sources.map(({ format, source }) => {
    const file = join(options.out, fileNameOf(graph.plugin.name) + bundleFormats[format].extension);
    const input = hashValue([format, hashPath(source), contents]);
    const last = cache.bundles[file];
    if (last && last.input === input && last.output === hashPath(file))
      return { format, file, unchanged: true, passed: last.passed };
    rmSync(file, { recursive: true, force: true });
    cpSync(source, file, { recursive: true });
    const resources = join(file, bundleFormats[format].plugin, 'Contents/Resources');
    mkdirSync(resources, { recursive: true });
    writeFileSync(join(resources, 'graph.json'), made.graph!);
    if (graph.plugin.ui) cpSync(screen, join(resources, 'ui'), { recursive: true });
    for (const path of files) {
      mkdirSync(dirname(join(resources, path)), { recursive: true });
      cpSync(join(root, path), join(resources, path));
    }
    for (const name of presets.names) {
      mkdirSync(join(resources, 'presets'), { recursive: true });
      cpSync(join(root, presetFolder, name), join(resources, 'presets', name));
    }
    describeBundle(file, format, graph.plugin);
    signBundle(file, format);
    cache.bundles[file] = { input, output: hashPath(file)!, passed: false };
    return { format, file, unchanged: false, passed: false };
  });
  writeCache(root, cache);

  const validated = await Promise.all(
    copies.map(async ({ passed, ...copy }) => {
      if (passed) return { ...copy, validation: { status: 'passed' as const }, problems: [], warnings: [] };
      const validated = await validateBundle(root, copy.file, copy.format, graph.plugin);
      cache.bundles[copy.file]!.passed = validated.validation.status === 'passed';
      return { ...copy, ...validated };
    }),
  );
  writeCache(root, cache);
  const rejections = validated.flatMap((bundle) => bundle.problems);
  // Last, because the ids in it are promised to users from the first finished build on.
  if (rejections.length === 0) writeFileSync(join(root, lockName), serializeLock(made.lock!));
  return {
    ...result,
    problems: rejections,
    warnings: [...result.warnings, ...validated.flatMap((bundle) => bundle.warnings)],
    bundles: validated.map(({ format, file, unchanged, validation }) => ({ format, file, unchanged, validation })),
  };
}

function findMissing(root: string, graph: Graph): Problem[] {
  return graph.graph.resources.flatMap(({ default: file }, index) =>
    file === null || existsSync(join(root, file))
      ? []
      : [{ code: 'E_RESOURCE', path: `graph.resources[${index}].default`, message: `There is no file ${file}` }],
  );
}

/** Names may have characters that files cannot have. */
const fileNameOf = (name: string) => name.replace(/[\p{Cc}/\\:*?"<>|]/gu, '_').replace(/^\./, '_');
