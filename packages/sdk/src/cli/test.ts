import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import type { AudioResult, AudioTest } from '../test/index.ts';
import { check, graphName, type CheckResult } from './check.ts';
import { ConfigError, runFile } from './config.ts';
import { findEngine, findRunner } from './engine.ts';
import type { Problem } from './graph/graph.ts';
import type { LocatedProblem } from './project.ts';
import { readWav, writeWav, type Sound } from './wav.ts';

const testFolder = 'tests';
const suffix = '.audio.ts';
const outputFolder = '.react2ap/test';

export interface TestOptions {
  /** Writes the reference files again. */
  update: boolean;
  /** Only runs the tests with this text in their name or file. */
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
  tests: TestOutcome[];
}

interface LoadedTest {
  /** The path below the test folder, without the ending. */
  id: string;
  name: string;
  file: string;
  test: AudioTest;
}

/** Renders the tests of a project and compares them with their reference files. */
export async function runTests(root: string, sdkVersion: string, options: TestOptions): Promise<TestResult> {
  const checked = await check(root, sdkVersion);
  if (checked.problems.length > 0) return { ...checked, tests: [] };

  const { loaded, problems } = await loadTests(root);
  const { filter } = options;
  const chosen = loaded.filter(({ name, file }) => !filter || name.includes(filter) || file.includes(filter));
  if (filter && chosen.length === 0 && problems.length === 0)
    problems.push({ code: 'E_TEST', path: '', message: `No test has "${filter}" in its name or file` });

  const results: Awaited<ReturnType<typeof runTest>>[] = [];
  if (chosen.length > 0) {
    const runner = findRunner(findEngine());
    let next = 0;
    const work = async () => {
      while (next < chosen.length) {
        const index = next++;
        results[index] = await runTest(root, runner, chosen[index]!, options.update);
      }
    };
    await Promise.all(Array.from({ length: Math.min(options.jobs, chosen.length) }, work));
  }
  return {
    problems: [...problems, ...results.flatMap((result) => result.problems)],
    warnings: checked.warnings,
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
      const test = (await runFile(root, file)) as AudioTest;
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
  runner: string,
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

  const outputFile = join(root, outputFolder, `${id}.wav`);
  const differenceName = `${outputFolder}/${id}.difference.wav`;
  mkdirSync(dirname(outputFile), { recursive: true });
  rmSync(join(root, differenceName), { force: true });

  const rendered = await render(runner, join(root, outputFolder, `${id}.json`), {
    input: { signal: 'silence', seconds: 2 },
    ...settings,
    ...resolveFiles(test, dirname(join(root, file))),
    graph: join(root, graphName),
    bundle: root,
    output: outputFile,
  });
  if ('errors' in rendered) return fail(rendered.errors);
  const bytes = readFileSync(outputFile);
  const sound = readWav(bytes);
  if (!sound) throw new Error(`The runner wrote a file that cannot be read: ${outputFile}`);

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
    writeFileSync(referenceFile, bytes);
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

/** The sounds have the same shape. A sample that is not a number counts as an infinite difference. */
function compare(sound: Sound, expected: Sound) {
  let largest = 0;
  let frame = 0;
  let channel = 0;
  const channels = sound.channels.map((samples, c) =>
    samples.map((sample, i) => {
      const difference = sample - expected.channels[c]![i]!;
      const size = Number.isNaN(difference) ? Infinity : Math.abs(difference);
      if (size > largest) [largest, frame, channel] = [size, i, c];
      return difference;
    }),
  );
  return { largest, frame, channel, channels };
}

type Rendered = Omit<AudioResult, 'output'> | { errors: Problem[] };

function render(runner: string, jobFile: string, job: Record<string, unknown>): Promise<Rendered> {
  writeFileSync(jobFile, JSON.stringify(job, null, 2));
  return new Promise((done, reject) => {
    execFile(runner, [jobFile], (error, stdout, stderr) => {
      // 1 stands for a job or graph that cannot be used, with the reasons in the output.
      if (!error || error.code === 1) done(JSON.parse(stdout) as Rendered);
      else reject(new Error(`The runner failed: ${stdout.trim() || stderr.trim() || error.message}`));
    });
  });
}
