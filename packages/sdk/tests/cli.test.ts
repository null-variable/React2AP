// Runs the built command in projects of its own, on both runtimes.
import { afterAll, describe, expect, test } from 'bun:test';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import type { Readable } from 'node:stream';
import { basename, delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { coreFolder, linkPlugins, readContract, runnerFile } from '../scripts/contracts.ts';
import type { Catalog } from '../src/cli/graph/catalog.ts';
import { compile as compileGraph } from '../src/cli/graph/compile.ts';
import { serializeLock } from '../src/cli/graph/lock.ts';
import { readWav } from '../src/cli/wav.ts';
import { chain, gain } from '../src/dsp/index.ts';
import { parameter } from '../src/parameters/index.ts';

const sdkFolder = fileURLToPath(new URL('..', import.meta.url));
const command = join(sdkFolder, 'dist/cli/main.js');
const compiler = join(sdkFolder, '../../node_modules/.bin/tsc');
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
  symlinkSync(sdkFolder, join(folder, 'node_modules/@react2ap/sdk'), 'junction');
  writeFileSync(join(folder, 'package.json'), JSON.stringify(isModule ? { type: 'module' } : {}));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
  return folder;
}

describe.each(['node', 'bun'])('on %s', (runtime) => {
  const run = (folder: string, args = ['check', '--json'], engine = coreFolder, tools = '') => {
    const env: NodeJS.ProcessEnv = { ...process.env, REACT2AP_ENGINE: engine, PATH: `${tools}${delimiter}${process.env['PATH']}` };
    // bun test sets it, and the shell of a developer does not.
    delete env['NODE_ENV'];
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

  test('the generated types know the ids of the plugin', () => {
    const options = { strict: true, noEmit: true, module: 'nodenext', target: 'es2022', types: [] };
    const folder = makeProject({
      'plugin.config.ts': `import { definePlugin } from '@react2ap/sdk';
import { analyzer, chain, meter } from '@react2ap/sdk/dsp';
import { bool, choice, int, parameter } from '@react2ap/sdk/parameters';

export default definePlugin({
  id: 'com.vendor.test',
  name: 'Test',
  vendor: 'Vendor',
  vendorCode: 'Vndr',
  version: '1.0.0',
  kind: 'effect',
  parameters: {
    level: parameter({ min: -24, max: 12, defaultValue: 0, unit: 'dB' }),
    steps: int({ min: 1, max: 8, defaultValue: 4 }),
    invert: bool({ defaultValue: false }),
    mode: choice({ options: ['clean', 'it\\'s "hot"'], defaultValue: 'clean' }),
  },
  processor: chain(analyzer({ id: 'spectrum' }), meter({ id: 'out' })),
  resources: { ir: { kind: 'impulse' } },
});
`,
      'tsconfig.json': JSON.stringify({ compilerOptions: options, files: ['screen.ts', '.react2ap/types.d.ts'] }),
      'tsconfig.bare.json': JSON.stringify({ compilerOptions: options, files: ['bare.ts'] }),
      // An error that is expected but missing is an error too.
      'screen.ts': `import { definePlugin, type ParamId, type ParamValue, type ResourceId, type StreamId } from '@react2ap/sdk';

export const ids: ParamId[] = ['bypass', 'level', 'steps', 'invert', 'mode'];
export const level: ParamValue<'level'> = 1;
export const bypass: ParamValue<'bypass'> = true;
export const mode: ParamValue<'mode'> = 'it\\'s "hot"';
export const spectrum: StreamId<'spectrum'> = 'spectrum';
export const streams: StreamId[] = ['spectrum', 'out'];
export const ir: ResourceId = 'ir';
export const kept = definePlugin;
// @ts-expect-error
export const wrongId: ParamId = 'missing';
// @ts-expect-error
export const wrongValue: ParamValue<'level'> = 'loud';
// @ts-expect-error
export const wrongOption: ParamValue<'mode'> = 'cold';
// @ts-expect-error
export const wrongKind: StreamId<'spectrum'> = 'out';
// @ts-expect-error
export const wrongResource: ResourceId = 'room';
`,
      'bare.ts': `import type { ParamId, ParamValue, ResourceId, StreamId } from '@react2ap/sdk';

export const id: ParamId = 'anything' as string;
export const value: ParamValue<'anything'>[] = [1, true, 'text'];
export const stream: StreamId<'meter'> = 'anything' as string;
export const resource: ResourceId = 'anything' as string;
`,
    });
    const compile = (project: string) => {
      const { status, stdout } = spawnSync(compiler, ['-p', project], { cwd: folder, encoding: 'utf8' });
      return { status, stdout };
    };

    expect(check(folder)).toMatchObject({ status: 0, problems: [] });
    expect(compile('tsconfig.json')).toEqual({ status: 0, stdout: '' });
    expect(compile('tsconfig.bare.json')).toEqual({ status: 0, stdout: '' });

    const text = readFileSync(join(folder, '.react2ap/types.d.ts'), 'utf8');
    check(folder);
    expect(readFileSync(join(folder, '.react2ap/types.d.ts'), 'utf8')).toBe(text);
  });

  test('upgrade-blocks moves only the versions that the lock file keeps', () => {
    const catalog = readContract('blocks.json') as Catalog;
    const { lock } = compileGraph(
      {
        id: 'com.vendor.test',
        name: 'Test',
        vendor: 'Vendor',
        vendorCode: 'Vndr',
        version: '1.0.0',
        kind: 'effect',
        parameters: { level: parameter({ min: -24, max: 12, defaultValue: 0, unit: 'dB' }) },
        processor: chain(gain({ id: 'a' }), gain({ id: 'pinned' }), gain({ id: 'gone' })),
      },
      catalog,
      '0.1.0',
    );
    const before = serializeLock(lock);
    catalog.blocks['gain']!.versions = [1, 2];
    const engine = makeProject({});
    mkdirSync(join(engine, 'contracts'));
    writeFileSync(join(engine, 'contracts/blocks.json'), JSON.stringify(catalog));

    const processor = `chain(gain({ id: 'a' }), gain({ id: 'pinned', version: 1 }), gain({ id: 'added' }))`;
    const folder = makeProject({ 'plugin.config.ts': config(processor), 'react2ap.lock.json': before });
    const readLock = () => readFileSync(join(folder, 'react2ap.lock.json'), 'utf8');
    const upgrade = (...args: string[]) => run(folder, ['upgrade-blocks', ...args], engine);
    const changes = [{ id: 'a', type: 'gain', from: 1, to: 2 }];

    const dry = upgrade('--dry-run');
    expect(dry.status).toBe(0);
    expect(dry.stdout).toBe('a (gain): 1 -> 2\nNothing was written\n');
    expect(readLock()).toBe(before);

    const done = upgrade('--json');
    expect(done.status).toBe(0);
    expect(JSON.parse(done.stdout)).toEqual({ ok: true, problems: [], warnings: [], changes, locked: true });
    expect(readLock()).toBe(serializeLock({ ...lock, blocks: { ...lock.blocks, a: 2 } }));
    expect(upgrade().stdout).toBe('All blocks have their newest version\n');

    // Nothing is written when the plugin has problems.
    writeFileSync(join(folder, 'react2ap.lock.json'), before);
    writeFileSync(join(folder, 'plugin.config.ts'), config(`gain({ id: 'a', db: 100 })`));
    const broken = upgrade();
    expect(broken.status).toBe(1);
    expect(broken.stderr).toContain('plugin.config.ts:13: E_RANGE');
    expect(readLock()).toBe(before);
  });

  test('upgrade-blocks has nothing to do before the first build', () => {
    const folder = makeProject({ 'plugin.config.ts': config(`gain({ id: 'a' })`) });
    const { status, stdout } = run(folder, ['upgrade-blocks']);
    expect(status).toBe(0);
    expect(stdout).toContain('There is no react2ap.lock.json yet');
    expect(existsSync(join(folder, 'react2ap.lock.json'))).toBe(false);
  });

  test('info shows the versions of the installed engine, outside a project too', () => {
    const folder = mkdtempSync(join(tmpdir(), 'react2ap-'));
    const engine = mkdtempSync(join(tmpdir(), 'react2ap-'));
    folders.push(folder, engine);
    const { version: sdk } = JSON.parse(readFileSync(join(sdkFolder, 'package.json'), 'utf8'));
    const info = (args: string[], from = engine) => run(folder, ['info', ...args], from);

    const missing = info(['--json']);
    expect(missing.status).toBe(0);
    expect(JSON.parse(missing.stdout)).toMatchObject({ ok: true, sdk, engine: null });
    expect(JSON.parse(missing.stdout).problem).toContain(engine);
    expect(info([]).stdout).toContain('missing: ');

    // Not the versions of the real engine, which a copy in the SDK could have too.
    const versions = { engine: '7.8.9', protocol: '1.5', graph: '1.6' };
    mkdirSync(join(engine, 'contracts'));
    writeFileSync(join(engine, 'contracts/versions.json'), JSON.stringify(versions));
    const found = { source: 'REACT2AP_ENGINE', folder: engine, versions };
    expect(JSON.parse(info(['--json']).stdout)).toEqual({ ok: true, sdk, engine: found, problem: null });
    const { stdout } = info([]);
    for (const text of [sdk, '7.8.9', '1.5', '1.6', engine]) expect(stdout).toContain(text);

    expect(JSON.parse(info(['--json'], coreFolder).stdout).engine.versions).toEqual(readContract('versions.json'));
  });

  describe('test', () => {
    const audioTest = (options: string) =>
      `import { audioTest } from '@react2ap/sdk/test';\n\nexport default audioTest(${options});\n`;
    const sine = `input: { signal: 'sine', seconds: 0.1, level: -12 }`;
    const makeTests = (tests: Record<string, string>) => {
      const folder = makeProject({ 'plugin.config.ts': config(`gain({ id: 'out', db: 'level' })`) });
      mkdirSync(join(folder, 'tests/deep'), { recursive: true });
      for (const [name, options] of Object.entries(tests))
        writeFileSync(join(folder, 'tests', `${name}.audio.ts`), audioTest(options));
      return folder;
    };
    // An engine as it is installed.
    const makeEngine = () => {
      const engine = makeProject({});
      symlinkSync(join(coreFolder, 'contracts'), join(engine, 'contracts'), 'junction');
      mkdirSync(join(engine, 'bin'));
      copyFileSync(runnerFile, join(engine, 'bin', basename(runnerFile)));
      return engine;
    };
    const runTests = (folder: string, ...args: string[]) => {
      const { status, stdout } = run(folder, ['test', '--json', ...args], makeEngine());
      return { status, ...JSON.parse(stdout) };
    };

    test('the first run writes the references, and later ones compare with them', () => {
      const folder = makeTests({ a: `{ ${sine} }`, 'deep/b': `{ name: 'Second', ${sine} }` });
      const statuses = (status: string) => [
        { name: 'a', file: 'tests/a.audio.ts', status },
        { name: 'Second', file: 'tests/deep/b.audio.ts', status },
      ];
      expect(runTests(folder)).toMatchObject({ status: 0, ok: true, problems: [], warnings: [], tests: statuses('written') });
      expect(runTests(folder, '--jobs', '1')).toMatchObject({ status: 0, tests: statuses('passed') });
      expect(runTests(folder, '--filter', 'Sec').tests).toMatchObject([{ name: 'Second' }]);
      expect(runTests(folder, '--filter', 'nothing')).toMatchObject({ status: 1, problems: [{ code: 'E_TEST' }] });

      // Twice the sound: the difference is the sound of before, with its peak of -12 dBFS.
      const db = 20 * Math.log10(2);
      writeFileSync(join(folder, 'tests/a.audio.ts'), audioTest(`{ ${sine}, parameters: { level: ${db} } }`));
      const changed = runTests(folder);
      expect(changed.status).toBe(1);
      expect(changed.problems).toMatchObject([{ code: 'E_TEST', path: 'a', file: 'tests/a.audio.ts' }]);
      const [{ difference }, second] = changed.tests;
      expect(second.status).toBe('passed');
      expect(difference.db).toBeCloseTo(-12, 2);
      const { channels, sampleRate } = readWav(readFileSync(join(folder, difference.file)))!;
      const peak = Math.abs(channels[difference.channel]![Math.round(difference.seconds * sampleRate)]!);
      expect(20 * Math.log10(peak)).toBeCloseTo(difference.db, 4);

      expect(runTests(folder, '--update').status).toBe(0);
      expect(runTests(folder).status).toBe(0);
      expect(existsSync(join(folder, difference.file))).toBe(false);
    });

    test('the tolerance decides which differences count', () => {
      const folder = makeTests({ a: `{ ${sine} }` });
      runTests(folder);
      const louder = (tolerance: number) =>
        audioTest(`{ ${sine}, parameters: { level: 0.1 }, tolerance: ${tolerance} }`);
      // 0.1 dB more than -12 dBFS is a difference of about -50.7 dBFS.
      writeFileSync(join(folder, 'tests/a.audio.ts'), louder(-50));
      expect(runTests(folder).status).toBe(0);
      writeFileSync(join(folder, 'tests/a.audio.ts'), louder(-51));
      expect(runTests(folder).status).toBe(1);
    });

    test('expect checks the result instead of a reference, or before it', () => {
      const wrong = `expect: () => { throw new Error('too quiet'); }`;
      const folder = makeTests({
        good: `{ ${sine}, expect: ({ output, peakDb, sampleRate, latency }) => {
          if (output.length !== 2 || output[0].length !== 4800 || sampleRate !== 48000) throw new Error('shape');
          if (Math.abs(peakDb + 12) > 0.01 || latency !== 0) throw new Error('level');
        } }`,
        wrong: `{ ${sine}, reference: true, ${wrong} }`,
      });
      const result = runTests(folder, '--update');
      expect(result.status).toBe(1);
      expect(result.tests).toMatchObject([{ status: 'passed' }, { status: 'failed' }]);
      expect(result.problems).toMatchObject([{ path: 'wrong', message: 'too quiet' }]);
      for (const name of ['good', 'wrong'])
        expect(existsSync(join(folder, `tests/${name}.reference.wav`))).toBe(false);
    });

    test('files are relative to the test', () => {
      const folder = makeTests({ a: `{ ${sine} }` });
      runTests(folder);
      writeFileSync(
        join(folder, 'tests/deep/b.audio.ts'),
        audioTest(`{ input: '../a.reference.wav', expect: ({ peakDb }) => { if (peakDb < -13) throw new Error('no input'); } }`),
      );
      expect(runTests(folder)).toMatchObject({ status: 0, problems: [] });
    });

    test('tests that cannot run are problems of their files', () => {
      const folder = makeTests({ a: `{ ${sine}, parameters: { missing: 1 } }`, b: `{ ${sine}, wrong: 1 }` });
      writeFileSync(join(folder, 'tests/c.audio.ts'), `throw new Error('no');`);
      const { status, problems } = runTests(folder);
      expect(status).toBe(1);
      expect(problems).toMatchObject([
        { code: 'E_TEST', file: 'tests/c.audio.ts', message: 'no' },
        { code: 'E_UNKNOWN_PARAM', path: 'parameters.missing', file: 'tests/a.audio.ts' },
        { code: 'E_BAD_JOB', path: 'wrong', file: 'tests/b.audio.ts' },
      ]);
    });

    test('without tests or a runner', () => {
      expect(runTests(makeTests({}))).toMatchObject({ status: 0, tests: [] });
      const { status, stderr } = run(makeTests({ a: `{ ${sine} }` }), ['test'], coreFolder);
      expect(status).toBe(3);
      expect(stderr).toContain('The engine has no runner');
      expect(run(makeTests({}), ['test', '--jobs', '0']).status).toBe(2);
    });
  });

  // Their stand-in for the runner is a script, which Windows does not run.
  describe.skipIf(process.platform === 'win32')('the basic checks', () => {
    const names = ['level', 'buffer size', 'latency', 'tail', 'state', 'earlier states', 'bypass'];
    // Runs the real runner, and then `change` on its result, to see that the checks notice.
    const makeEngine = (change = '') => {
      const engine = makeProject({});
      symlinkSync(join(coreFolder, 'contracts'), join(engine, 'contracts'), 'junction');
      mkdirSync(join(engine, 'bin'));
      const script = `#!/usr/bin/env node
Promise.all([import('node:fs'), import('node:child_process')]).then(([fs, { spawnSync }]) => {
  const job = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const { status, stdout } = spawnSync(${JSON.stringify(runnerFile)}, [process.argv[2]], { encoding: 'utf8' });
  const result = JSON.parse(stdout);
  if (status === 0) {
    const wav = fs.readFileSync(job.output);
    const scale = (by) => {
      for (let at = wav.indexOf('data') + 8; at < wav.length; at += 4) wav.writeFloatLE(wav.readFloatLE(at) * by, at);
    };
    ${change}
    fs.writeFileSync(job.output, wav);
  }
  console.log(JSON.stringify(result));
  process.exitCode = status;
});
`;
      writeFileSync(join(engine, 'bin/react2ap_runner'), script, { mode: 0o755 });
      return engine;
    };
    const runChecks = (folder: string, change?: string) => {
      const { status, stdout } = run(folder, ['test', '--json'], makeEngine(change));
      const result = JSON.parse(stdout);
      const named = (wanted: string) =>
        result.checks.filter((c: { status: string }) => c.status === wanted).map((c: { name: string }) => c.name);
      return { status, ...result, failed: named('failed'), skipped: named('skipped') };
    };
    const plugin = (processor = `gain({ id: 'out', db: 'level' })`) => makeProject({ 'plugin.config.ts': config(processor) });

    test('a sound plugin passes, and keeps a state for its later versions', () => {
      const folder = plugin();
      const result = runChecks(folder);
      expect(result).toMatchObject({ status: 0, problems: [], skipped: ['earlier states'] });
      expect(result.checks.map((c: { name: string }) => c.name)).toEqual(names);
      expect(existsSync(join(folder, 'tests/states/1.0.0.state'))).toBe(true);
    });

    test.each([
      ['a sample that is not a number', `if (job.blockSize === 1) wav.writeFloatLE(NaN, wav.length - 4);`, ['level', 'buffer size']],
      ['a runaway level', `if (job.sampleRate === 96000) scale(1000);`, ['level']],
      ['sound that depends on the buffer size', `if (job.blockSize === 37) scale(1.001);`, ['buffer size']],
      ['a latency that is not there', `result.latency += 100;`, ['latency', 'bypass']],
      ['sound after the tail', `if (String(job.input).endsWith('tail-input.wav')) wav.writeFloatLE(0.001, wav.length - 4);`, ['tail']],
      ['a state that is not loaded', `if (job.state) scale(1.001);`, ['state']],
      ['a bypass that changes the sound', `if (job.parameters?.bypass) scale(1.001);`, ['bypass']],
    ])('%s fails', (_, change, failed) => {
      const result = runChecks(plugin(), change);
      expect(result.status).toBe(1);
      expect(result.failed).toEqual(failed);
      expect(result.problems.map((p: { path: string }) => p.path).sort()).toEqual([...failed].sort());
    });

    test('states of earlier versions go through the migrations', () => {
      const folder = plugin();
      runChecks(folder);
      const { lock } = compileGraph(
        {
          id: 'com.vendor.test',
          name: 'Test',
          vendor: 'Vendor',
          vendorCode: 'Vndr',
          version: '1.0.0',
          kind: 'effect',
          parameters: { level: parameter({ min: -24, max: 12, defaultValue: 0, unit: 'dB' }) },
          processor: gain({ id: 'out', db: 'level' }),
        },
        readContract('blocks.json') as Catalog,
        '0.1.0',
      );
      writeFileSync(join(folder, 'react2ap.lock.json'), serializeLock(lock));
      const file = join(folder, 'plugin.config.ts');
      const next = readFileSync(file, 'utf8')
        .replaceAll('level', 'volume')
        .replace(`version: '1.0.0'`, `version: '2.0.0', migrations: [{ before: '2.0.0', rename: { level: 'volume' } }]`);
      expect(next).toContain('migrations');
      writeFileSync(file, next);
      expect(runChecks(folder)).toMatchObject({ status: 0, warnings: [], skipped: [] });

      writeFileSync(join(folder, 'tests/states/1.0.0.state'), 'damaged');
      const damaged = runChecks(folder);
      expect(damaged.failed).toEqual(['earlier states']);
      expect(damaged.problems[0].message).toContain('With the state of version 1.0.0');

      rmSync(join(folder, 'tests/states/1.0.0.state'));
      const missing = runChecks(folder);
      expect(missing.skipped).toEqual(['earlier states']);
      expect(missing.warnings).toHaveLength(1);
    });
  });

  /** Gives the next line of JSON on each call. */
  const readResults = (stream: Readable) => {
    let output = '';
    stream.setEncoding('utf8').on('data', (text: string) => (output += text));
    return async () => {
      for (const end = performance.now() + 10_000; !output.includes('\n'); await Bun.sleep(10))
        if (performance.now() > end) throw new Error('The server says nothing');
      const line = output.slice(0, output.indexOf('\n'));
      output = output.slice(line.length + 1);
      return JSON.parse(line);
    };
  };

  test('dev --mock serves the screen and follows the declaration', async () => {
    const processor = `gain({ id: 'out', db: 'level' })`;
    const folder = makeProject({ 'plugin.config.ts': config(processor) });
    mkdirSync(join(folder, 'src'));
    writeFileSync(join(folder, 'src/main.tsx'), `document.title = 'Test';\n`);
    const env = { ...process.env, REACT2AP_ENGINE: coreFolder };
    const server = spawn(runtime, [command, 'dev', '--mock', '--json'], { cwd: folder, env, stdio: ['ignore', 'pipe', 'ignore'] });
    try {
      const nextResult = readResults(server.stdout);
      const { ok, url } = await nextResult();
      expect(ok).toBe(true);

      const html = await (await fetch(url, { headers: { accept: 'text/html' } })).text();
      const scripts = [...html.matchAll(/src="([^"]+)"/g)].map((match) => match[1]!);
      expect(scripts[0]).toContain('react2ap:mock');
      expect(scripts.at(-1)).toBe('/src/main.tsx');
      const mock = async () => (await fetch(new URL(scripts[0]!, url))).text();
      expect(await mock()).toContain('createMockBridge');

      const change = (max: number) => {
        writeFileSync(join(folder, 'plugin.config.ts'), config(processor, max));
        return nextResult();
      };
      const before = await mock();
      expect(await change(6)).toMatchObject({ ok: true });
      const after = await mock();
      expect(after).not.toBe(before);
      expect(await change(-30)).toMatchObject({ ok: false, problems: [{ code: 'E_RANGE', file: 'plugin.config.ts' }] });
      expect(await mock()).toBe(after);

      // The last of two quick changes counts, though the watcher may not tell of it. The first may have a result too.
      expect(await change(6)).toMatchObject({ ok: true });
      writeFileSync(join(folder, 'plugin.config.ts'), config(processor, 7));
      await Bun.sleep(30);
      let last = await change(-30);
      if (last.ok) last = await nextResult();
      expect(last).toMatchObject({ ok: false, problems: [{ code: 'E_RANGE' }] });

      const taken = run(folder, ['dev', '--mock', '--json', '--port', new URL(url).port]);
      expect(taken.status).toBe(1);
      // The declaration has to be sound to get as far as the port.
      expect(JSON.parse(taken.stdout).problems).toMatchObject([{ code: 'E_RANGE' }]);
      expect(await change(6)).toMatchObject({ ok: true });
      const again = run(folder, ['dev', '--mock', '--json', '--port', new URL(url).port]);
      expect(again.status).toBe(1);
      expect(JSON.parse(again.stdout).problems).toMatchObject([{ code: 'E_PORT' }]);
    } finally {
      server.kill();
    }
    expect(run(folder, ['dev', '--mock', '--format', 'clap']).status).toBe(2);
    expect(run(folder, ['dev', '--format', 'clap,vst3']).status).toBe(2);
    expect(run(folder, ['dev', '--format', 'auv3']).status).toBe(2);
    expect(run(folder, ['dev', '--format', 'standalone']).status).toBe(2);
    expect(run(folder, ['dev', '--mock', '--port', '70000']).status).toBe(2);
  }, 30_000);

  // All of the engine, which needs `cmake --build --preset release` in its checkout.
  const linkEngine = () => {
    const engine = makeProject({});
    mkdirSync(join(engine, 'bin'));
    symlinkSync(join(coreFolder, 'contracts'), join(engine, 'contracts'), 'junction');
    linkPlugins(engine);
    copyFileSync(runnerFile, join(engine, 'bin', basename(runnerFile)));
    if (process.platform === 'linux')
      copyFileSync(join(coreFolder, 'build/release/react2ap_screen'), join(engine, 'bin/react2ap_screen'));
    return engine;
  };

  test.if(process.platform === 'darwin')('dev --format keeps a bundle for a DAW up to date', async () => {
    const declare = (max: number, name = 'Test') =>
      config(`gain({ id: 'out', db: 'level' })`, max)
        .replace(`name: 'Test'`, `name: '${name}'`)
        .replace(`version: '1.0.0'`, `version: '1.0.0', ui: { width: 640, height: 400 }`);
    const folder = makeProject({ 'plugin.config.ts': declare(12) });
    mkdirSync(join(folder, 'src'));
    writeFileSync(join(folder, 'src/main.tsx'), `document.title = 'Test';\n`);
    const env = { ...process.env, REACT2AP_ENGINE: linkEngine() };
    const args = [command, 'dev', '--format', 'clap', '--json'];
    const server = spawn(runtime, args, { cwd: folder, env, stdio: ['ignore', 'pipe', 'ignore'] });
    try {
      const nextResult = readResults(server.stdout);
      const { ok, url, bundle } = await nextResult();
      expect(ok).toBe(true);
      expect(bundle).toEndWith('.react2ap/dev/clap/Test.clap');
      const read = (file: string, name: string) => readFileSync(join(file, 'Contents/Resources', name), 'utf8');
      expect(JSON.parse(read(bundle, 'dev.json'))).toEqual({ url });
      expect(existsSync(join(bundle, 'Contents/Resources/ui'))).toBe(false);
      expect(spawnSync('codesign', ['--verify', '--deep', '--strict', bundle]).status).toBe(0);
      // The page talks to the real engine.
      const html = await (await fetch(url, { headers: { accept: 'text/html' } })).text();
      expect(html).toContain('/src/main.tsx');
      expect(html).not.toContain('mock');

      const change = (text: string) => {
        writeFileSync(join(folder, 'plugin.config.ts'), text);
        return nextResult();
      };
      const before = read(bundle, 'graph.json');
      expect(await change(declare(6))).toMatchObject({ ok: true, url, bundle });
      const after = read(bundle, 'graph.json');
      expect(after).not.toBe(before);
      expect(await change(declare(-30))).toMatchObject({ ok: false, problems: [{ code: 'E_RANGE' }] });
      expect(read(bundle, 'graph.json')).toBe(after);

      const renamed = await change(declare(6, 'Other'));
      expect(renamed.bundle).toEndWith('Other.clap');
      expect(existsSync(bundle)).toBe(false);

      const withoutScreen = await change(declare(6, 'Other').replace(', ui: { width: 640, height: 400 }', ''));
      expect(withoutScreen.ok).toBe(true);
      expect(withoutScreen.url).toBeUndefined();
      expect(existsSync(join(withoutScreen.bundle, 'Contents/Resources/dev.json'))).toBe(false);
      expect(existsSync(join(folder, 'react2ap.lock.json'))).toBe(false);
    } finally {
      server.kill();
    }
  }, 60_000);

  test.skipIf(process.platform === 'win32')('dev keeps the plugin in the development host up to date', async () => {
    const declare = (max: number, name = 'Test') =>
      config(`gain({ id: 'out', db: 'level' })`, max)
        .replace(`name: 'Test'`, `name: '${name}'`)
        .replace(`version: '1.0.0'`, `version: '1.0.0', ui: { width: 640, height: 400 }`);
    const folder = makeProject({ 'plugin.config.ts': declare(12) });
    mkdirSync(join(folder, 'src'));
    writeFileSync(join(folder, 'src/main.tsx'), `document.title = 'Test';\n`);
    const engine = linkEngine();
    // Stands in for the window. The files next to the bundle tell it what to do.
    const script = `#!/bin/sh
cd "$1/.."
echo $$ > pid
echo '{"loaded":"com.vendor.test"}'
while [ ! -e close ]; do
  if [ -e fail ]; then rm fail; echo '{"errors":[{"code":"E_SCHEMA","path":"plugin","message":"Broken"}]}'; fi
  sleep 0.05
done
exit $(cat close)
`;
    writeFileSync(join(engine, 'bin/react2ap_devhost'), script, { mode: 0o755 });
    const hostFolder = join(folder, '.react2ap/dev/host');
    const read = (name: string) => readFileSync(join(hostFolder, 'Plugin.clap/Contents/Resources', name), 'utf8');
    const start = async () => {
      rmSync(hostFolder, { recursive: true, force: true });
      const env = { ...process.env, REACT2AP_ENGINE: engine };
      const server = spawn(runtime, [command, 'dev', '--json'], { cwd: folder, env, stdio: ['ignore', 'pipe', 'ignore'] });
      const ended = new Promise<number | null>((resolve) => server.on('exit', resolve));
      const nextResult = readResults(server.stdout);
      const first = await nextResult();
      const pidFile = join(hostFolder, 'pid');
      for (const end = performance.now() + 5000; !existsSync(pidFile) || readFileSync(pidFile, 'utf8') === ''; await Bun.sleep(10))
        if (performance.now() > end) throw new Error('The host does not start');
      return { server, ended, nextResult, first, pid: Number(readFileSync(pidFile, 'utf8')) };
    };
    const isRunning = (pid: number) => {
      try {
        return process.kill(pid, 0);
      } catch {
        return false;
      }
    };

    const { server, ended, nextResult, first, pid } = await start();
    try {
      expect(first.ok).toBe(true);
      expect(first.bundle).toBeUndefined();
      expect(JSON.parse(read('dev.json'))).toEqual({ url: first.url });

      const change = (text: string) => {
        writeFileSync(join(folder, 'plugin.config.ts'), text);
        return nextResult();
      };
      const before = read('graph.json');
      expect(await change(declare(6, 'Other'))).toMatchObject({ ok: true, url: first.url });
      const after = read('graph.json');
      expect(after).not.toBe(before);
      expect(await change(declare(-30))).toMatchObject({ ok: false, problems: [{ code: 'E_RANGE' }] });
      expect(read('graph.json')).toBe(after);

      writeFileSync(join(hostFolder, 'fail'), '');
      expect(await nextResult()).toMatchObject({ ok: false, problems: [{ code: 'E_SCHEMA', message: 'Broken' }] });
      expect(isRunning(pid)).toBe(true);
      await change(declare(12));

      writeFileSync(join(hostFolder, 'close'), '0');
      expect(await ended).toBe(0);
    } finally {
      server.kill();
    }

    const crashing = await start();
    try {
      writeFileSync(join(hostFolder, 'close'), '1');
      expect(await crashing.nextResult()).toMatchObject({ ok: false, problems: [{ code: 'E_INTERNAL' }] });
      expect(await crashing.ended).toBe(3);
    } finally {
      crashing.server.kill();
    }

    for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) {
      const stopped = await start();
      stopped.server.kill(signal);
      await stopped.ended;
      for (const end = performance.now() + 2000; isRunning(stopped.pid) && performance.now() < end; ) await Bun.sleep(10);
      expect(isRunning(stopped.pid)).toBe(false);
    }
  }, 60_000);

  test.if(process.platform === 'darwin')('build makes signed bundles', () => {
    const engine = linkEngine();
    const declaration = config(`gain({ id: 'out', db: 'level' })`)
      .replace(`name: 'Test'`, `name: 'A/B'`)
      .replace(`version: '1.0.0'`, `version: '1.2.3-beta.1', pluginCode: 'Bld1', ui: { width: 640, height: 400 }`);
    const folder = makeProject({ 'plugin.config.ts': declaration });
    mkdirSync(join(folder, 'src'));
    writeFileSync(join(folder, 'src/main.tsx'), `document.title = 'Test';\n`);
    // Stand-ins for the validators, so that the test does not depend on what is installed.
    const tools = makeProject({});
    const setTool = (name: string, output: string, code = 0) =>
      writeFileSync(join(tools, name), `#!/bin/sh\ncat <<'EOF'\n${output}\nEOF\nexit ${code}\n`, { mode: 0o755 });
    const setClapResult = (code: string, id = 'com.vendor.test') => {
      const test = { 'plugin-instance': { test: 'some-test', plugin_id: id } };
      setTool('clap-validator', JSON.stringify({ results: [{ test, status: { code, details: null } }] }));
    };
    setClapResult('success');
    setTool('pluginval', 'SUCCESS');
    const build = (...args: string[]) => {
      const { status, stdout } = run(folder, ['build', '--json', ...args], engine, tools);
      return { status, ...JSON.parse(stdout) };
    };

    // A failed test stops the build before anything is made.
    mkdirSync(join(folder, 'tests'));
    writeFileSync(join(folder, 'tests/broken.audio.ts'), `throw new Error('no');\n`);
    expect(build()).toMatchObject({ status: 1, ok: false, bundles: [] });
    expect(existsSync(join(folder, 'dist'))).toBe(false);
    expect(existsSync(join(folder, 'react2ap.lock.json'))).toBe(false);

    // Neither does a bundle that a validator rejects count as finished.
    setTool('pluginval', 'Starting\n!!! Test 1 failed: No sound\nFAILURE', 1);
    const rejected = build('--skip-tests', '--format', 'vst3');
    expect(rejected).toMatchObject({ status: 1, bundles: [{ validation: { status: 'failed' } }] });
    expect(rejected.problems).toMatchObject([{ code: 'E_VALIDATOR', path: 'vst3' }]);
    expect(rejected.problems[0].message).toContain('No sound');
    expect(readFileSync(join(folder, '.react2ap/validate/vst3.txt'), 'utf8')).toContain('Starting');
    expect(existsSync(join(folder, 'react2ap.lock.json'))).toBe(false);
    setTool('pluginval', 'SUCCESS');

    // clap-validator ends without an error when there is no plugin to test.
    for (const [code, id] of [['failed'], ['crashed'], ['success', 'com.vendor.other']] as [string, string?][]) {
      setClapResult(code, id);
      expect(build('--skip-tests', '--format', 'clap').problems).toMatchObject([{ code: 'E_VALIDATOR', path: 'clap' }]);
    }
    setClapResult('success');

    const made = build('--skip-tests');
    expect(made).toMatchObject({ status: 0, ok: true, problems: [], warnings: [] });
    const statuses = made.bundles.map(({ validation }: { validation: { status: string } }) => validation.status);
    expect(statuses).toEqual(['passed', 'passed', 'passed', 'skipped']);
    expect(made.bundles.map(({ format }: { format: string }) => format)).toEqual(['clap', 'vst3', 'au', 'auv3']);
    expect(existsSync(join(folder, 'react2ap.lock.json'))).toBe(true);
    const graph = readFileSync(join(folder, '.react2ap/graph.json'), 'utf8');
    for (const { format, file } of made.bundles as { format: string; file: string }[]) {
      const plugin = format === 'auv3' ? join(file, 'Contents/PlugIns/React2AP.appex') : file;
      expect(readFileSync(join(plugin, 'Contents/Resources/graph.json'), 'utf8')).toBe(graph);
      const page = readFileSync(join(plugin, 'Contents/Resources/ui/index.html'), 'utf8');
      expect(page).toContain('src="./assets/');
      expect(page).not.toContain('mock');
      expect(spawnSync('codesign', ['--verify', '--deep', '--strict', file]).status).toBe(0);
    }
    // Without it, the system gives the app no sound to work on.
    const shown = spawnSync('codesign', ['--display', '--entitlements', '-', '--xml', join(folder, 'dist/A_B.app')], { encoding: 'utf8' });
    expect(shown.stdout).toContain('com.apple.security.device.audio-input');
    expect(build('--skip-tests', '--format', 'standalone')).toMatchObject({ status: 1, problems: [{ code: 'E_PLATFORM' }] });
    const plist = join(folder, 'dist/A_B.component/Contents/Info.plist');
    const info = JSON.parse(spawnSync('plutil', ['-convert', 'json', '-o', '-', plist], { encoding: 'utf8' }).stdout);
    expect(info).toMatchObject({
      CFBundleIdentifier: 'com.vendor.test.component',
      CFBundleName: 'A/B',
      CFBundleShortVersionString: '1.2.3',
      AudioComponents: [{ type: 'aufx', subtype: 'Bld1', manufacturer: 'Vndr', name: 'Vendor: A/B', version: 0x10203 }],
    });

    // Nothing changed, so not even the validators run again.
    setTool('pluginval', 'FAILURE', 1);
    const rebuild = (...args: string[]) => {
      const result = build('--skip-tests', '--format', 'clap,vst3', ...args);
      return { ...result, unchanged: result.bundles.map((bundle: { unchanged: boolean }) => bundle.unchanged) };
    };
    const screenTime = () => statSync(join(folder, '.react2ap/ui/index.html')).mtimeMs;
    const madeAt = screenTime();
    expect(rebuild()).toMatchObject({ status: 0, unchanged: [true, true] });
    expect(screenTime()).toBe(madeAt);
    setTool('pluginval', 'SUCCESS');

    const readScreen = () => {
      const ui = join(folder, 'dist/A_B.clap/Contents/Resources/ui');
      const script = /src="([^"]+)"/.exec(readFileSync(join(ui, 'index.html'), 'utf8'))![1]!;
      return readFileSync(join(ui, script), 'utf8');
    };
    writeFileSync(join(folder, 'src/main.tsx'), `document.title = 'Changed';\n`);
    expect(rebuild()).toMatchObject({ status: 0, unchanged: [false, false] });
    expect(readScreen()).toContain('Changed');

    // A bundle that someone changed is made again, and only that one.
    writeFileSync(join(folder, 'dist/A_B.clap/Contents/Resources/graph.json'), '{');
    expect(rebuild()).toMatchObject({ status: 0, unchanged: [false, true] });
    expect(readFileSync(join(folder, 'dist/A_B.clap/Contents/Resources/graph.json'), 'utf8')).toBe(graph);

    writeFileSync(join(folder, 'plugin.config.ts'), declaration.replace('max: 12', 'max: 6'));
    expect(rebuild()).toMatchObject({ status: 0, unchanged: [false, false] });
    writeFileSync(join(folder, '.react2ap/cache/build.json'), '{');
    expect(rebuild()).toMatchObject({ status: 0, unchanged: [false, false] });
    expect(rebuild()).toMatchObject({ status: 0, unchanged: [true, true] });

    const one = build('--skip-tests', '--format', 'clap', '--out', 'other');
    expect(one.bundles).toMatchObject([{ format: 'clap' }]);
    expect(existsSync(join(folder, 'other/A_B.clap'))).toBe(true);
    expect(run(folder, ['build', '--format', 'nothing'], engine).status).toBe(2);

    mkdirSync(join(folder, 'resources/presets'), { recursive: true });
    writeFileSync(join(folder, 'resources/presets/Bad.r2preset'), 'damaged');
    const damaged = build('--skip-tests');
    expect(damaged.status).toBe(1);
    expect(damaged.problems).toMatchObject([{ code: 'E_PRESET', file: 'resources/presets/Bad.r2preset' }]);
  }, 180_000);

  test.skipIf(process.platform === 'darwin')('build makes plugins for Windows and Linux', () => {
    const isWindows = process.platform === 'win32';
    const engine = linkEngine();
    const declaration = config(`gain({ id: 'out', db: 'level' })`)
      .replace(`name: 'Test'`, `name: 'A/B.'`)
      .replace(`version: '1.0.0'`, `version: '1.0.0', ui: { width: 640, height: 400 }`);
    const folder = makeProject({ 'plugin.config.ts': declaration });
    mkdirSync(join(folder, 'src'));
    writeFileSync(join(folder, 'src/main.tsx'), `document.title = 'Test';\n`);
    const build = (...args: string[]) => {
      const { status, stdout } = run(folder, ['build', '--json', ...args], engine);
      return { status, ...JSON.parse(stdout) };
    };
    const made = build();
    expect(made).toMatchObject({ status: 0, ok: true, problems: [] });
    const dist = join(realpathSync.native(folder), 'dist');
    const clap = join(dist, 'A_B_/A_B..clap');
    const vst3 = join(dist, 'A_B..vst3');
    const app = join(dist, 'A_B. App', isWindows ? 'A_B..exe' : 'A_B.');
    expect(made.bundles.map(({ file }: { file: string }) => file)).toEqual([clap, vst3, app]);
    expect(statSync(app).isFile()).toBe(true);
    expect(statSync(clap).isFile()).toBe(true);
    const linuxFolder = process.arch === 'arm64' ? 'aarch64-linux' : 'x86_64-linux';
    const program = isWindows ? 'x86_64-win/A_B..vst3' : `${linuxFolder}/A_B..so`;
    expect(statSync(join(vst3, 'Contents', program)).isFile()).toBe(true);
    const graph = readFileSync(join(folder, '.react2ap/graph.json'), 'utf8');
    for (const resources of [join(dist, 'A_B_/Resources'), join(vst3, 'Contents/Resources'), join(dist, 'A_B. App/Resources')]) {
      expect(readFileSync(join(resources, 'graph.json'), 'utf8')).toBe(graph);
      expect(existsSync(join(resources, 'ui/index.html'))).toBe(true);
      const screen = join(resources, 'react2ap_screen');
      expect(existsSync(screen)).toBe(!isWindows);
      if (!isWindows) expect(statSync(screen).mode & 0o111).not.toBe(0);
    }
    const unchanged = (result: { bundles: { unchanged: boolean }[] }) => result.bundles.map((bundle) => bundle.unchanged);
    expect(unchanged(build('--skip-tests'))).toEqual([true, true, true]);

    // The program stays when only the declaration changes, as a DAW may have it loaded.
    const madeAt = statSync(clap).mtimeMs;
    writeFileSync(join(folder, 'plugin.config.ts'), declaration.replace('max: 12', 'max: 6'));
    expect(unchanged(build('--skip-tests'))).toEqual([false, false, false]);
    expect(statSync(clap).mtimeMs).toBe(madeAt);
    expect(readFileSync(join(folder, 'dist/A_B_/Resources/graph.json'), 'utf8')).not.toBe(graph);

    expect(build('--format', 'clap,au')).toMatchObject({ status: 1, problems: [{ code: 'E_PLATFORM' }] });
    if (!isWindows) expect(build('--sign')).toMatchObject({ status: 1, bundles: [], problems: [{ code: 'E_SIGN' }] });
  }, 180_000);

  // Needs a screen. CI has a virtual one on Linux.
  const hasWindows = process.platform === 'win32' || (process.platform === 'linux' && process.env['DISPLAY'] !== undefined);
  test.if(hasWindows)('dev opens the development host', async () => {
    const folder = makeProject({
      'plugin.config.ts': config(`gain({ id: 'out', db: 'level' })`).replace(
        `version: '1.0.0'`,
        `version: '1.0.0', ui: { width: 640, height: 400 }`,
      ),
    });
    mkdirSync(join(folder, 'src'));
    writeFileSync(join(folder, 'src/main.tsx'), `document.title = 'Test';\n`);
    const engine = linkEngine();
    const isWindows = process.platform === 'win32';
    const host = isWindows ? 'react2ap_devhost.exe' : 'react2ap_devhost';
    copyFileSync(join(coreFolder, 'build/release', host), join(engine, 'bin', host));
    const hostFile = join(engine, 'bin', host);
    const stop = (force: boolean) =>
      isWindows
        ? spawnSync('taskkill', [...(force ? ['/F'] : []), '/IM', host], { encoding: 'utf8' })
        : spawnSync('pkill', [force ? '-KILL' : '-TERM', '-f', hostFile], { encoding: 'utf8' });
    // On Linux, SIGTERM closes the window only once the host handles it. Before that it kills the host.
    const isReady = () => {
      if (isWindows) return true;
      const pid = spawnSync('pgrep', ['-f', hostFile], { encoding: 'utf8' }).stdout.trim();
      if (!/^\d+$/.test(pid)) return false;
      const caught = /^SigCgt:\s*([0-9a-f]+)$/m.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))![1];
      return ((BigInt(`0x${caught}`) >> 14n) & 1n) === 1n;
    };
    const env = { ...process.env, REACT2AP_ENGINE: engine };
    const server = spawn(runtime, [command, 'dev', '--json'], { cwd: folder, env, stdio: ['ignore', 'pipe', 'ignore'] });
    const ended = new Promise<number | null>((resolve) => server.on('exit', resolve));
    const nextResult = readResults(server.stdout);
    try {
      expect(await nextResult()).toMatchObject({ ok: true });
      writeFileSync(join(folder, 'plugin.config.ts'), readFileSync(join(folder, 'plugin.config.ts'), 'utf8').replace('max: 12', 'max: 6'));
      expect(await nextResult()).toMatchObject({ ok: true });
      for (const end = performance.now() + 20_000; !isReady(); await Bun.sleep(20))
        if (performance.now() > end) throw new Error('The window does not open');
      // Asks the window to close until there is one that does.
      for (const end = performance.now() + 30_000; server.exitCode === null; await Bun.sleep(500)) {
        const { stdout, stderr } = stop(false);
        if (performance.now() > end) throw new Error(`The command does not end: ${stdout}${stderr}`);
      }
      expect(await ended).toBe(0);
    } finally {
      server.kill();
      stop(true);
    }
  }, 60_000);

  test.skipIf(process.platform === 'linux')('build --sign signs in the name of the developer', () => {
    const isWindows = process.platform === 'win32';
    const engine = linkEngine();
    const folder = makeProject({ 'plugin.config.ts': config(`gain({ id: 'out', db: 'level' })`) });
    const build = (variables: Record<string, string>, ...args: string[]) => {
      const env: NodeJS.ProcessEnv = { ...process.env, REACT2AP_ENGINE: engine, ...variables };
      delete env['NODE_ENV'];
      const all = [command, 'build', '--json', '--skip-tests', '--format', 'vst3', ...args];
      const { status, stdout } = spawnSync(runtime, all, { cwd: folder, env, encoding: 'utf8' });
      return { status, text: stdout, ...JSON.parse(stdout) };
    };
    const none = { REACT2AP_SIGN_IDENTITY: '', REACT2AP_NOTARY_PROFILE: '', REACT2AP_SIGN_COMMAND: '' };
    const missing = build(none, '--sign');
    expect(missing).toMatchObject({ status: 1, bundles: [], problems: [{ code: 'E_SIGN' }] });
    expect(missing.problems[0].message).toContain(isWindows ? 'REACT2AP_SIGN_COMMAND' : 'REACT2AP_NOTARY_PROFILE');
    expect(existsSync(join(folder, 'dist'))).toBe(false);

    if (isWindows) {
      // Stands in for signtool: it adds to the file.
      writeFileSync(join(folder, 'sign.cjs'), `if (process.argv[2] !== 'secret') process.exit(1);
require('node:fs').appendFileSync(process.argv[3], 'signed');\n`);
      const program = join(folder, 'dist/Test.vst3/Contents/x86_64-win/Test.vst3');
      const failed = build({ REACT2AP_SIGN_COMMAND: 'node sign.cjs wrong-secret' }, '--sign');
      expect(failed).toMatchObject({ status: 1, problems: [{ code: 'E_SIGN' }] });
      expect(failed.text).not.toContain('wrong-secret');
      const good = { REACT2AP_SIGN_COMMAND: 'node sign.cjs secret' };
      expect(build(good, '--sign')).toMatchObject({ status: 0, bundles: [{ unchanged: false }] });
      expect(readFileSync(program, 'latin1')).toEndWith('signed');
      expect(build(good, '--sign')).toMatchObject({ status: 0, bundles: [{ unchanged: true }] });
      expect(readFileSync(join(folder, '.react2ap/cache/build.json'), 'utf8')).not.toContain('secret');
      expect(build(none)).toMatchObject({ status: 0, bundles: [{ unchanged: false }] });
      expect(readFileSync(program, 'latin1')).not.toEndWith('signed');
      expect(build(good, '--sign', '--format', 'standalone')).toMatchObject({ status: 0 });
      expect(readFileSync(join(folder, 'dist/Test App/Test.exe'), 'latin1')).toEndWith('signed');
    } else {
      // Notarization needs an account. Without one it fails, after the bundle has been signed.
      const variables = { REACT2AP_SIGN_IDENTITY: '-', REACT2AP_NOTARY_PROFILE: 'react2ap-test-without-account' };
      const failed = build(variables, '--sign');
      expect(failed).toMatchObject({ status: 1, problems: [{ code: 'E_SIGN' }] });
      expect(failed.problems[0].message).toContain('react2ap-test-without-account');
      const file = join(folder, 'dist/Test.vst3');
      const signature = () => spawnSync('codesign', ['--display', '--verbose=2', file], { encoding: 'utf8' }).stderr;
      expect(signature()).toMatch(/flags=.*runtime/);
      expect(spawnSync('codesign', ['--verify', '--deep', '--strict', file]).status).toBe(0);
      expect(build(none)).toMatchObject({ status: 0, bundles: [{ unchanged: false }] });
      expect(signature()).not.toMatch(/flags=.*runtime/);
    }
    expect(existsSync(join(folder, '.react2ap/sign'))).toBe(false);
  }, 120_000);

  test('text output and exit codes', () => {
    const folder = makeProject({ 'plugin.config.ts': config(`gain({ db: 100 })`) });
    const { status, stderr } = run(folder, ['check']);
    expect(status).toBe(1);
    expect(stderr).toContain('warning: Node gain_1 has no id of its own');
    expect(stderr).toContain('plugin.config.ts:13: E_RANGE graph.nodes[1].settings.db.const: ');
    expect(run(folder, ['nothing']).status).toBe(2);
    expect(run(folder, ['check', '--wrong']).status).toBe(2);
    expect(run(folder, ['check', '--dry-run']).status).toBe(2);
    expect(run(folder, ['--help']).status).toBe(0);
    expect(run(folder, ['check'], join(folder, 'no-engine')).status).toBe(3);
  });
});
