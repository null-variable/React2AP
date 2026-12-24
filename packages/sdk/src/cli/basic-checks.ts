// What has to hold for every plugin, without any test files.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Graph, Parameter, Problem } from './graph/graph.ts';
import type { Render, Rendered } from './render.ts';
import { compare, writeWav, type Sound } from './wav.ts';

const outputFolder = '.react2ap/checks';
/** States of all versions of the plugin, one file for each. */
export const stateFolder = 'tests/states';
const stateSuffix = '.state';

const sampleRates = [44100, 48000, 96000];
const blockSizes = [512, 1, 37, 4096];
const mainRate = 48000;
/** Of the noise and impulses that go in. In dBFS, like the other levels. */
const inputLevel = -12;
const highestLevel = 24;
const tolerance = -90;
const longestTailSeconds = 20;
/** What an instrument plays: notes that overlap, and one that goes on to the end. */
const notes = [
  [0.01, 0x90, 48, 100],
  [0.1, 0x90, 60, 127],
  [0.2, 0x80, 48, 0],
  [0.25, 0x90, 67, 40],
  [0.35, 0x80, 60, 0],
];

const toLevel = (db: number) => 10 ** (db / 20);

export interface CheckOutcome {
  name: string;
  status: 'passed' | 'failed' | 'skipped';
  /** Why it was skipped. */
  reason?: string;
}

/** Ends a check. */
class CheckFailure extends Error {}
class CheckSkipped extends Error {}

/** The runner cannot use the plugin at all. */
class Unusable extends Error {
  readonly problems: Problem[];
  constructor(problems: Problem[]) {
    super('The runner cannot use the plugin');
    this.problems = problems;
  }
}

export async function runBasicChecks(
  root: string,
  graph: Graph,
  graphFile: string,
  renderJob: Render,
): Promise<{ checks: CheckOutcome[]; problems: Problem[]; warnings: string[] }> {
  const folder = join(root, outputFolder);
  const mainBus = (direction: 'in' | 'out') =>
    graph.buses.find((bus) => bus.direction === direction && bus.kind === 'audio' && bus.main);
  const inputBus = mainBus('in');
  const warnings: string[] = [];
  if (!mainBus('out')) return { checks: [], problems: [], warnings };
  mkdirSync(folder, { recursive: true });

  const render = async (name: string, job: Record<string, unknown>): Promise<Rendered> => {
    const input = { signal: 'noise', seconds: 0.5, level: inputLevel };
    const midi = graph.plugin.kind === 'instrument' ? notes : [];
    const result = await renderJob(join(folder, name), { input, midi, ...job, graph: graphFile, bundle: root });
    if ('errors' in result) throw new Unusable(result.errors);
    return result;
  };
  const requireInput = () => {
    if (!inputBus) throw new CheckSkipped('The plugin has no main audio input');
    return inputBus.channels ?? 2;
  };
  /** Writes noise with silence after it, and returns it with its file. */
  const makeInput = (name: string, channelCount: number, soundFrames: number, frames: number) => {
    const sound = { sampleRate: mainRate, channels: makeNoise(channelCount, soundFrames, frames) };
    const file = join(folder, `${name}-input.wav`);
    writeFileSync(file, writeWav(sound));
    return { file, sound };
  };

  // Whatever stops this rendering would stop all the others too.
  let first: Rendered;
  try {
    first = await render('first', { sampleRate: mainRate });
  } catch (error) {
    if (error instanceof Unusable) return { checks: [], problems: error.problems, warnings };
    throw error;
  }

  const renderings = Promise.all(
    sampleRates.map(async (sampleRate) => ({
      sampleRate,
      results: await Promise.all(
        blockSizes.map(async (blockSize) => {
          const { sound } = await render(`${sampleRate}-${blockSize}`, { sampleRate, blockSize });
          return { blockSize, sound };
        }),
      ),
    })),
  );

  const checks: Record<string, () => Promise<void>> = {
    level: async () => {
      for (const { sampleRate, results } of await renderings)
        for (const { blockSize, sound } of results)
          checkLevel(sound, `At ${sampleRate} Hz with buffers of ${blockSize} samples`);
    },

    'buffer size': async () => {
      for (const { sampleRate, results } of await renderings) {
        const [expected, ...others] = results;
        for (const { blockSize, sound } of others)
          checkSame(
            sound,
            expected!.sound,
            `At ${sampleRate} Hz, buffers of ${blockSize} and ${expected!.blockSize} samples sound different`,
          );
      }
    },

    // Sound that comes later than reported may be meant that way, as in a delay. Sound that comes earlier
    // cannot. Linear phase filters have up to half of their energy before the latency.
    latency: async () => {
      requireInput();
      const { latency } = first;
      const seconds = latency / mainRate + 1;
      const { sound } = await render('latency', {
        sampleRate: mainRate,
        input: { signal: 'impulse', seconds, level: inputLevel },
      });
      let early = 0;
      let total = 0;
      for (const samples of sound.channels)
        samples.forEach((sample, i) => {
          total += sample * sample;
          // One sample of room, for latencies that are not whole numbers.
          if (i < latency - 1) early += sample * sample;
        });
      if (early > total / 2)
        throw new CheckFailure(`The plugin reports a latency of ${latency} samples, but the sound comes earlier`);
    },

    tail: async () => {
      const channelCount = requireInput();
      const { latency, tail } = first;
      if (tail === null) throw new CheckSkipped('The sound may never end');
      if (tail > longestTailSeconds * mainRate)
        throw new CheckSkipped(`The tail is longer than ${longestTailSeconds} seconds`);
      const soundFrames = mainRate / 10;
      // The last few samples are the late copy of the input in filters without a tail of their own.
      const end = soundFrames + latency + tail + 7;
      const { file } = makeInput('tail', channelCount, soundFrames, end + mainRate / 10);
      const { sound } = await render('tail', { sampleRate: mainRate, input: file });
      const { largest, frame } = findPeak(sound, end);
      if (largest > toLevel(tolerance))
        throw new CheckFailure(
          `The plugin reports a tail of ${tail} samples, but ${frame - soundFrames - latency} samples after ` +
            `the input there is still sound at ${describeLevel(largest)}`,
        );
    },

    state: async () => {
      const saveState = join(folder, 'state');
      // Other values than the defaults, which a plugin has without a state too.
      const parameters = Object.fromEntries(
        graph.parameters.filter(({ flags }) => !flags.includes('bypass')).map((p) => [p.id, otherValue(p)]),
      );
      const saved = await render('state-saved', { sampleRate: mainRate, parameters, saveState });
      const loaded = await render('state-loaded', { sampleRate: mainRate, state: saveState });
      checkSame(loaded.sound, saved.sound, 'The plugin sounds different after saving and loading its state');

      // Later versions of the plugin are checked with it.
      const bytes = readFileSync(saveState);
      const kept = join(root, stateFolder, `${graph.plugin.version}${stateSuffix}`);
      if (existsSync(kept) && readFileSync(kept).equals(bytes)) return;
      mkdirSync(join(root, stateFolder), { recursive: true });
      writeFileSync(kept, bytes);
    },

    'earlier states': async () => {
      if (graph.migrations.length === 0) throw new CheckSkipped('The plugin has no migrations');
      const names = existsSync(join(root, stateFolder)) ? readdirSync(join(root, stateFolder)) : [];
      const versions = names
        .filter((name) => name.endsWith(stateSuffix))
        .map((name) => name.slice(0, -stateSuffix.length))
        .filter((version) => version !== graph.plugin.version)
        .sort();
      if (versions.length === 0) {
        warnings.push(`There are migrations, but no states of earlier versions in ${stateFolder} to check them with`);
        throw new CheckSkipped('There are no states of earlier versions');
      }
      await Promise.all(
        versions.map(async (version) => {
          const saveState = join(folder, `from-${version}${stateSuffix}`);
          const state = join(root, stateFolder, `${version}${stateSuffix}`);
          const from = `With the state of version ${version}`;
          let moved: Rendered;
          try {
            moved = await render(`from-${version}`, { sampleRate: mainRate, state, saveState });
          } catch (error) {
            if (!(error instanceof Unusable)) throw error;
            throw new CheckFailure(`${from}: ${error.problems.map(({ message }) => message).join(', ')}`);
          }
          checkLevel(moved.sound, from);
          const again = await render(`from-${version}-again`, { sampleRate: mainRate, state: saveState });
          checkSame(again.sound, moved.sound, `${from}, the plugin sounds different after saving and loading`);
        }),
      );
    },

    bypass: async () => {
      const channelCount = requireInput();
      const bypass = graph.parameters.find(({ flags }) => flags.includes('bypass'));
      if (!bypass) throw new CheckSkipped('The plugin has no bypass');
      const frames = first.latency + mainRate / 2;
      const { file, sound: input } = makeInput('bypass', channelCount, frames, frames);
      const { sound, latency } = await render('bypass', {
        sampleRate: mainRate,
        input: file,
        parameters: { [bypass.id]: true },
      });
      const [left, right = left] = input.channels as [Float32Array, Float32Array?];
      const isMono = sound.channels.length === 1;
      const channels = sound.channels.map((samples, channel) =>
        samples.map((_, i) => {
          if (i < latency) return 0;
          const [l, r] = [left[i - latency]!, right[i - latency]!];
          return isMono ? (l + r) / 2 : channel === 0 ? l : r;
        }),
      );
      checkSame(sound, { sampleRate: mainRate, channels }, 'The bypassed plugin does not give its input');
    },
  };

  const problems: Problem[] = [];
  const outcomes = await Promise.all(
    Object.entries(checks).map(async ([name, check]): Promise<CheckOutcome> => {
      try {
        await check();
        return { name, status: 'passed' };
      } catch (error) {
        if (error instanceof CheckSkipped) return { name, status: 'skipped', reason: error.message };
        if (error instanceof CheckFailure) problems.push({ code: 'E_TEST', path: name, message: error.message });
        else if (error instanceof Unusable) problems.push(...error.problems);
        else throw error;
        return { name, status: 'failed' };
      }
    }),
  );
  return { checks: outcomes, problems, warnings };
}

/** The same noise every time, and other noise in each channel. */
function makeNoise(channelCount: number, soundFrames: number, frames: number): Float32Array[] {
  let seed = 1;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 31 - 1;
  };
  return Array.from({ length: channelCount }, () =>
    Float32Array.from({ length: frames }, (_, i) => (i < soundFrames ? next() * toLevel(inputLevel) : 0)),
  );
}

/** A value between the default and the end of the range, or another option. */
function otherValue(parameter: Parameter): number | boolean | string {
  switch (parameter.type) {
    case 'bool':
      return !parameter.default;
    case 'choice':
      return parameter.options.find((option) => option !== parameter.default) ?? parameter.default;
    case 'int':
      return parameter.default > parameter.min ? parameter.default - 1 : Math.min(parameter.default + 1, parameter.max);
    case 'float':
      return (parameter.default + (parameter.default > parameter.min ? parameter.min : parameter.max)) / 2;
  }
}

/** The largest sample from a frame on. One that is not a number counts as infinite. */
function findPeak({ channels }: Sound, from = 0): { largest: number; frame: number } {
  let largest = 0;
  let frame = from;
  for (const samples of channels)
    for (let i = from; i < samples.length; i++) {
      const size = Number.isNaN(samples[i]) ? Infinity : Math.abs(samples[i]!);
      if (size > largest) [largest, frame] = [size, i];
    }
  return { largest, frame };
}

const describeLevel = (level: number) =>
  Number.isFinite(level) ? `${(20 * Math.log10(level)).toFixed(1)} dBFS` : 'no finite level';

function checkLevel(sound: Sound, where: string): void {
  const { largest, frame } = findPeak(sound);
  if (largest <= toLevel(highestLevel)) return;
  const seconds = (frame / sound.sampleRate).toFixed(4);
  throw new CheckFailure(
    Number.isFinite(largest)
      ? `${where}, the sound reaches ${describeLevel(largest)} at ${seconds} s from noise at ${inputLevel} dBFS`
      : `${where}, the sound is not a finite number at ${seconds} s`,
  );
}

function checkSame(sound: Sound, expected: Sound, message: string): void {
  const { largest, frame } = compare(sound, expected);
  // Rounding grows with the level.
  if (largest <= toLevel(tolerance) * Math.max(1, findPeak(expected).largest)) return;
  const seconds = (frame / sound.sampleRate).toFixed(4);
  throw new CheckFailure(`${message}: the difference at ${seconds} s has ${describeLevel(largest)}`);
}
