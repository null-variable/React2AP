// Runs the built command in projects of its own, on both runtimes.
import { afterAll, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { coreFolder } from '../scripts/contracts.ts';

const sdkFolder = fileURLToPath(new URL('..', import.meta.url));
const command = join(sdkFolder, 'dist/cli/main.js');
const folders: string[] = [];
afterAll(() => folders.forEach((folder) => rmSync(folder, { recursive: true, force: true })));

const imports = `import { definePlugin } from '@react2ap/sdk';
import { chain, gain } from '@react2ap/sdk/dsp';
import { parameter } from '@react2ap/sdk/parameters';
`;

// The processor is on line 13 and the parameter on line 12.
const config = (processor: string, max = 12) => `${imports}
export default definePlugin({
  id: 'com.vendor.test',
  name: 'Test',
  vendor: 'Vendor',
  vendorCode: 'Vndr',
  version: '1.0.0',
  kind: 'effect',
  parameters: { level: parameter({ min: -24, max: ${max}, defaultValue: 0, unit: 'dB' }) },
  processor: ${processor},
});
`;

function makeProject(files: Record<string, string>, isModule = true): string {
  const folder = mkdtempSync(join(tmpdir(), 'react2ap-'));
  folders.push(folder);
  mkdirSync(join(folder, 'node_modules/@react2ap'), { recursive: true });
  symlinkSync(sdkFolder, join(folder, 'node_modules/@react2ap/sdk'), 'dir');
  writeFileSync(join(folder, 'package.json'), JSON.stringify(isModule ? { type: 'module' } : {}));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
  return folder;
}

describe.each(['node', 'bun'])('on %s', (runtime) => {
  const run = (folder: string, args = ['check', '--json'], engine = coreFolder) => {
    const env = { ...process.env, REACT2AP_ENGINE: engine };
    const { status, stdout, stderr } = spawnSync(runtime, [command, ...args], { cwd: folder, env, encoding: 'utf8' });
    return { status, stdout, stderr };
  };
  const check = (folder: string) => {
    const { status, stdout } = run(folder);
    return { status, ...JSON.parse(stdout) };
  };

  test('a sound project gives a graph, and the lock file is left alone', () => {
    const folder = makeProject({ 'plugin.config.ts': config(`gain({ id: 'out', db: 'level' })`) });
    expect(check(folder)).toEqual({ status: 0, ok: true, problems: [], warnings: [] });
    const graph = JSON.parse(readFileSync(join(folder, '.react2ap/graph.json'), 'utf8'));
    expect(graph.parameters.map(({ id }: { id: string }) => id)).toEqual(['bypass', 'level']);
    expect(existsSync(join(folder, 'react2ap.lock.json'))).toBe(false);
  });

  test.each([true, false])('problems name the line that made them (type module: %p)', (isModule) => {
    // bun does not map the lines of a config that runs as CommonJS, and a wrong line is worse than none.
    const known = isModule || runtime === 'node';
    const processor = `chain(\n    gain({ id: 'a' }),\n    gain({ id: 'b', db: 'missing' }),\n  )`;
    const node = check(makeProject({ 'plugin.config.ts': config(processor) }, isModule));
    expect(node.status).toBe(1);
    expect(node.problems).toMatchObject([{ code: 'E_PARAM_REF', file: 'plugin.config.ts' }]);
    expect(node.problems[0].line).toBe(known ? 15 : undefined);

    const range = check(makeProject({ 'plugin.config.ts': config(`gain({ id: 'a' })`, -30) }, isModule));
    expect(range.problems).toMatchObject([{ code: 'E_RANGE', file: 'plugin.config.ts' }]);
    expect(range.problems[0].line).toBe(known ? 12 : undefined);
  });

  test('a problem in an imported file names that file', () => {
    const folder = makeProject({
      'plugin.config.ts': `import { nodes } from './nodes.ts';\n${config('nodes')}`,
      'nodes.ts': `import { gain } from '@react2ap/sdk/dsp';\n\nexport const nodes = gain({ id: 'a', db: 100 });\n`,
    });
    expect(check(folder).problems).toMatchObject([{ code: 'E_RANGE', file: 'nodes.ts', line: 3 }]);
  });

  test('the lock file is compared', () => {
    const folder = makeProject({ 'plugin.config.ts': config(`gain({ id: 'a' })`), 'react2ap.lock.json': '{' });
    expect(check(folder).problems).toMatchObject([{ code: 'E_LOCK', file: 'react2ap.lock.json' }]);
    expect(existsSync(join(folder, '.react2ap'))).toBe(false);
  });

  test('a config that cannot be used is a problem, not a crash', () => {
    for (const text of ['export default {', `throw new Error('no');`, 'export default { id: 1 };']) {
      const result = check(makeProject({ 'plugin.config.ts': text }));
      expect(result.status).toBe(1);
      expect(result.problems).toMatchObject([{ code: 'E_CONFIG', file: 'plugin.config.ts' }]);
    }
    expect(check(makeProject({})).problems).toMatchObject([{ code: 'E_CONFIG' }]);
  });

  test('text output and exit codes', () => {
    const folder = makeProject({ 'plugin.config.ts': config(`gain({ db: 100 })`) });
    const { status, stderr } = run(folder, ['check']);
    expect(status).toBe(1);
    expect(stderr).toContain('warning: Node gain_1 has no id of its own');
    expect(stderr).toContain('plugin.config.ts:13: E_RANGE graph.nodes[1].settings.db.const: ');
    expect(run(folder, ['nothing']).status).toBe(2);
    expect(run(folder, ['check', '--wrong']).status).toBe(2);
    expect(run(folder, ['--help']).status).toBe(0);
    expect(run(folder, ['check'], join(folder, 'no-engine')).status).toBe(3);
  });
});
