import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import type { AudioTest } from '../test/index.ts';
import { runBasicChecks, type CheckOutcome } from './basic-checks.ts';
import { check, graphName, type CheckResult } from './check.ts';
import { ConfigError, runFile } from './config.ts';
import { findEngine, findRunner } from './engine.ts';
import type { Graph, Problem } from './graph/graph.ts';
import type { LocatedProblem } from './project.ts';
import { makeRender, type Render } from './render.ts';
import { compare, readWav, writeWav, type Sound } from './wav.ts';

const testFolder = 'tests';
const suffix = '.audio.ts';
const outputFolder = '.react2ap/test';

export interface TestOptions {
  /** Writes the reference files again. */
  update: boolean;
  /** Only runs the tests with this text in their name or file, without the basic checks. */
  filter: string | undefined;
  jobs: number;
}

/** The largest difference from the reference file. */
export interface Difference {
  /** Null when a sample is not a number. */
  db: number | null;
  seconds: number;
  channel: number;
  /** The sound minus the reference. */
  file: string;
}

export interface TestOutcome {
  name: string;
  file: string;
  /** `written` stands for a new reference file. */
  status: 'passed' | 'failed' | 'written';
  difference?: Difference;
}

export interface TestResult extends CheckResult {
  /** What has to hold for every plugin. */
  checks: CheckOutcome[];
  tests: TestOutcome[];
}

interface LoadedTest {
  /** The path below the test folder, without the ending. */
  id: string;
  name: string;
  file: string;
  test: AudioTest;
}

/** Does the basic checks, and renders the tests of a project and compares them with their reference files. */
export async function runTests(root: string, sdkVersion: string, options: TestOptions): Promise<TestResult> {
  const checked = await check(root, sdkVersion);
  if (checked.problems.length > 0) return { ...checked, checks: [], tests: [] };

  const { loaded, problems } = await loadTests(root);
  const { filter } = options;
  const chosen = loaded.filter(({ name, file }) => !filter || name.includes(filter) || file.includes(filter));
  if (filter && chosen.length === 0) {
    if (problems.length === 0)
      problems.push({ code: 'E_TEST', path: '', message: `No test has "${filter}" in its name or file` });
    return { problems, warnings: checked.warnings, checks: [], tests: [] };
  }

  const render = makeRender(findRunner(findEngine()), options.jobs);
  const graphFile = join(root, graphName);
  const graph = JSON.parse(readFileSync(graphFile, 'utf8')) as Graph;
  const [basic, results] = await Promise.all([
    filter ? { checks: [], problems: [], warnings: [] } : runBasicChecks(root, graph, graphFile, render),
    Promise.all(chosen.map((test) => runTest(root, render, test, options.update))),
  ]);
  return {
    problems: [...problems, ...basic.problems, ...results.flatMap((result) => result.problems)],
    warnings: [...checked.warnings, ...basic.warnings],
    checks: basic.checks,
    tests: results.map(({ outcome }) => outcome),
  };
}

async function loadTests(root: string): Promise<{ loaded: LoadedTest[]; problems: LocatedProblem[] }> {
  const folder = join(root, testFolder);
  const loaded: LoadedTest[] = [];
  const problems: LocatedProblem[] = [];
  if (!existsSync(folder)) return { loaded, problems };
  const paths = readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith(suffix))
    .map((path) => path.split(sep).join('/'))
    .sort();
  for (const path of paths) {
    const file = `${testFolder}/${path}`;
    try {
      const test = (await runFile(root, file)).exported as AudioTest;
      const id = path.slice(0, -suffix.length);
      loaded.push({ id, name: test.name ?? id, file, test });
    } catch (error) {
      if (!(error instanceof ConfigError)) throw error;
      problems.push({ code: 'E_TEST', path: '', message: error.message, ...error.origin });
    }
  }
  return { loaded, problems };
}

async function runTest(
  root: string,
  render: Render,
  { id, name, file, test }: LoadedTest,
  update: boolean,
): Promise<{ outcome: TestOutcome; problems: LocatedProblem[] }> {
  const fail = (problems: Problem[], difference?: Difference) => ({
    outcome: { name, file, status: 'failed' as const, ...(difference && { difference }) },
    problems: problems.map((problem) => ({ ...problem, file })),
  });
  const failTest = (message: string, difference?: Difference) =>
    fail([{ code: 'E_TEST', path: name, message }], difference);
  const done = (status: 'passed' | 'written') => ({ outcome: { name, file, status }, problems: [] });

  const { name: _, tolerance = -90, expect, reference = !expect, ...settings } = test;
  if (!Number.isFinite(tolerance)) return failTest('The tolerance has to be a number');

  const differenceName = `${outputFolder}/${id}.difference.wav`;
  rmSync(join(root, differenceName), { force: true });

  const rendered = await render(join(root, outputFolder, id), {
    input: { signal: 'silence', seconds: 2 },
    ...settings,
    ...resolveFiles(test, dirname(join(root, file))),
    graph: join(root, graphName),
    bundle: root,
  });
  if ('errors' in rendered) return fail(rendered.errors);
  const { sound } = rendered;

  // Before the reference, so that a sound known to be wrong does not become one.
  if (expect) {
    const { sampleRate, latency, peakDb, rmsDb, lufs } = rendered;
    try {
      await expect({ output: sound.channels, sampleRate, latency, peakDb, rmsDb, lufs });
    } catch (error) {
      return failTest(error instanceof Error ? error.message : String(error));
    }
  }
  if (!reference) return done('passed');

  const referenceName = `${testFolder}/${id}.reference.wav`;
  const referenceFile = join(root, referenceName);
  if (update || !existsSync(referenceFile)) {
    writeFileSync(referenceFile, writeWav(sound));
    return done('written');
  }
  const expected = readWav(readFileSync(referenceFile));
  if (!expected) return failTest(`${referenceName} is not a 32-bit float WAV file`);
  if (describeShape(sound) !== describeShape(expected))
    return failTest(`The sound has ${describeShape(sound)}, but ${referenceName} has ${describeShape(expected)}`);

  const { largest, frame, channel, channels } = compare(sound, expected);
  if (largest <= 10 ** (tolerance / 20)) return done('passed');
  writeFileSync(join(root, differenceName), writeWav({ sampleRate: sound.sampleRate, channels }));
  const db = Number.isFinite(largest) ? 20 * Math.log10(largest) : null;
  const seconds = frame / sound.sampleRate;
  const size = db === null ? 'is not a number' : `differs by ${db.toFixed(1)} dBFS`;
  return failTest(
    `The sound ${size} at ${seconds.toFixed(4)} s in channel ${channel + 1}, and ${tolerance} dBFS is allowed. ` +
      `Wrote ${differenceName}`,
    { db, seconds, channel, file: differenceName },
  );
}

/** Paths in a test are relative to its file. */
function resolveFiles({ input, resources }: AudioTest, folder: string): Record<string, unknown> {
  const files = Object.entries(resources ?? {}).filter((entry): entry is [string, string] => entry[1] !== undefined);
  return {
    ...(typeof input === 'string' && { input: resolve(folder, input) }),
    ...(resources && { resources: Object.fromEntries(files.map(([id, path]) => [id, resolve(folder, path)])) }),
  };
}

const describeShape = ({ sampleRate, channels }: Sound) =>
  `${channels.length} channels of ${channels[0]?.length ?? 0} samples at ${sampleRate} Hz`;
