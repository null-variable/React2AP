import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { AudioResult } from '../test/index.ts';
import type { Problem } from './graph/graph.ts';
import { readWav, type Sound } from './wav.ts';

export interface Rendered extends Omit<AudioResult, 'output'> {
  /** In samples. Null when the sound may never end. */
  tail: number | null;
  sound: Sound;
}

/** Renders a job, which is written to `<name>.json`. The sound goes to `<name>.wav`. */
export type Render = (name: string, job: Record<string, unknown>) => Promise<Rendered | { errors: Problem[] }>;

/** Runs at most `jobs` renderings at once. The others wait for their turn. */
export function makeRender(runner: string, jobs: number): Render {
  let free = jobs;
  const waiting: (() => void)[] = [];
  return async (name, job) => {
    if (free > 0) free--;
    else await new Promise<void>((start) => waiting.push(start));
    try {
      return await render(runner, name, job);
    } finally {
      const next = waiting.shift();
      if (next) next();
      else free++;
    }
  };
}

async function render(runner: string, name: string, job: Record<string, unknown>): ReturnType<Render> {
  const jobFile = `${name}.json`;
  const output = `${name}.wav`;
  mkdirSync(dirname(name), { recursive: true });
  writeFileSync(jobFile, JSON.stringify({ ...job, output }, null, 2));
  const result = await new Promise<Omit<Rendered, 'sound'> | { errors: Problem[] }>((done, reject) => {
    execFile(runner, [jobFile], (error, stdout, stderr) => {
      // 1 stands for a job or graph that cannot be used, with the reasons in the output.
      if (!error || error.code === 1) done(JSON.parse(stdout));
      else reject(new Error(`The runner failed: ${stdout.trim() || stderr.trim() || error.message}`));
    });
  });
  if ('errors' in result) return result;
  const sound = readWav(readFileSync(output));
  if (!sound) throw new Error(`The runner wrote a file that cannot be read: ${output}`);
  return { ...result, sound };
}
