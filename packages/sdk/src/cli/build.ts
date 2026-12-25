// Makes the bundles that hosts load: the prebuilt engine with the graph, the screen and the files of a plugin.
import { availableParallelism } from 'node:os';
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { bundleFormats, checkPlatform, findContents, makeBundle, placeBundle, type BundleFormat } from './bundle.ts';
import { hashPath, hashValue, readCache, writeCache } from './cache.ts';
import { makeGraph, type CheckResult } from './check.ts';
import { addScreenProgram, findBundle, findEngine, findScreenProgram } from './engine.ts';
import type { Graph } from './graph/graph.ts';
import { serializeLock } from './graph/lock.ts';
import { lockName } from './project.ts';
import { buildScreen } from './screen.ts';
import { findSigner, signProblem } from './sign.ts';
import { runTests, type TestResult } from './test.ts';
import { validateBundle, type Validation } from './validate.ts';

const screenFolder = '.react2ap/ui';

export interface BuildOptions {
  formats: BundleFormat[];
  skipTests: boolean;
  /** Signs the bundles in the name of the developer. */
  sign: boolean;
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
  const unsupported = checkPlatform(options.formats);
  if (unsupported.length > 0) return { problems: unsupported, warnings: [], bundles: [] };
  const found = options.sign ? findSigner() : undefined;
  if (found && 'problems' in found) return { ...found, warnings: [], bundles: [] };
  const signer = found?.signer;
  const made = await makeGraph(root, sdkVersion);
  if (made.graph === undefined) return { ...made.result, bundles: [] };
  const graph = JSON.parse(made.graph) as Graph;
  const engine = findEngine();
  const sources = options.formats.map((format) => ({ format, source: findBundle(engine, bundleFormats[format].source) }));

  const { problems, warnings, files } = findContents(root, graph, made.library);
  let result: Omit<BuildResult, 'bundles'> = { problems, warnings: [...made.result.warnings, ...warnings] };
  if (problems.length > 0) return { ...result, bundles: [] };

  if (!options.skipTests) {
    const tested = await runTests(root, sdkVersion, { update: false, filter: undefined, jobs: availableParallelism() });
    result = { ...tested, warnings: [...tested.warnings, ...warnings] };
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

  const screenProgram = graph.plugin.ui ? findScreenProgram(engine) : undefined;
  const contents = [
    sdkVersion,
    made.graph,
    graph.plugin.ui ? cache.screen!.output : null,
    screenProgram === undefined ? null : hashPath(screenProgram),
    files.map(({ from }) => [from, hashPath(join(root, from))]),
  ];
  mkdirSync(options.out, { recursive: true });
  const copies = sources.map(({ format, source }) => {
    const place = placeBundle(options.out, graph.plugin, format);
    const { file, whole } = place;
    const input = hashValue([format, hashPath(source), contents, signer?.id ?? null]);
    const last = cache.bundles[file];
    if (last && last.input === input && last.output === hashPath(whole))
      return { format, file, place, unchanged: true, passed: last.passed };
    const addScreen = (resources: string) => {
      if (!graph.plugin.ui) return;
      cpSync(screen, join(resources, 'ui'), { recursive: true });
      addScreenProgram(engine, resources);
    };
    makeBundle(place, { root, format, source, graph: made.graph!, files, addScreen });
    cache.bundles[file] = { input, output: hashPath(whole)!, passed: false };
    return { format, file, place, unchanged: false, passed: false };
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
  const unsigned = validated.filter(({ unchanged }) => !unchanged);
  if (signer && rejections.length === 0 && unsigned.length > 0) {
    // Forgotten until they are signed, so that the next build does not take them for finished.
    const entries = unsigned.map(({ file, place }) => ({ file, place, entry: cache.bundles[file]! }));
    for (const { file } of entries) delete cache.bundles[file];
    writeCache(root, cache);
    try {
      signer.sign(root, unsigned);
      for (const { file, place, entry } of entries) cache.bundles[file] = { ...entry, output: hashPath(place.whole)! };
      writeCache(root, cache);
    } catch (error) {
      rejections.push(signProblem((error as Error).message));
    }
  }
  // Last, because the ids in it are promised to users from the first finished build on.
  if (rejections.length === 0) writeFileSync(join(root, lockName), serializeLock(made.lock!));
  return {
    ...result,
    problems: rejections,
    warnings: [...result.warnings, ...validated.flatMap((bundle) => bundle.warnings)],
    bundles: validated.map(({ format, file, unchanged, validation }) => ({ format, file, unchanged, validation })),
  };
}
