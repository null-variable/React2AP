// Tests the plugins in `examples/` with the built command, and checks the types of their files.
import { afterAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { coreFolder, runnerFile } from '../scripts/contracts.ts';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const command = join(root, 'packages/sdk/dist/cli/main.js');
const compiler = join(root, 'node_modules/typescript/bin/tsc');

const engine = realpathSync(mkdtempSync(join(tmpdir(), 'react2ap-examples-')));
afterAll(() => rmSync(engine, { recursive: true, force: true }));
symlinkSync(join(coreFolder, 'contracts'), join(engine, 'contracts'), 'junction');
mkdirSync(join(engine, 'bin'));
copyFileSync(runnerFile, join(engine, 'bin', basename(runnerFile)));

test.each(readdirSync(join(root, 'examples')))(
  'the example %s works',
  (name) => {
    const cwd = join(root, 'examples', name);
    const env: NodeJS.ProcessEnv = { ...process.env, REACT2AP_ENGINE: engine };
    delete env['NODE_ENV'];
    const tested = spawnSync('node', [command, 'test', '--json'], { cwd, env, encoding: 'utf8' });
    expect(JSON.parse(tested.stdout)).toMatchObject({ ok: true, problems: [], warnings: [] });

    const types = spawnSync('node', [compiler], { cwd, encoding: 'utf8' });
    expect({ status: types.status, output: types.stdout }).toEqual({ status: 0, output: '' });
  },
  120_000,
);
