// Builds C++ blocks of projects with the compiler of the system and runs them, on both runtimes.
import { afterAll, describe, expect, test } from 'bun:test';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { coreFolder, linkPlugins, runnerFile } from '../scripts/contracts.ts';

const sdkFolder = fileURLToPath(new URL('..', import.meta.url));
const command = join(sdkFolder, 'dist/cli/main.js');
const compiler = join(sdkFolder, '../../node_modules/typescript/bin/tsc');
const libraryName = { darwin: 'blocks.dylib', win32: 'blocks.dll' }[process.platform as string] ?? 'blocks.so';
const folders: string[] = [];
afterAll(() => folders.forEach((folder) => rmSync(folder, { recursive: true, force: true })));

function makeFolder(): string {
  const folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'react2ap own ')));
  folders.push(folder);
  return folder;
}

const engine = makeFolder();
symlinkSync(join(coreFolder, 'contracts'), join(engine, 'contracts'), 'junction');
symlinkSync(join(coreFolder, 'include'), join(engine, 'include'), 'junction');
mkdirSync(join(engine, 'bin'));
copyFileSync(runnerFile, join(engine, 'bin', basename(runnerFile)));
linkPlugins(engine);

const boost = (name = 'boost', versions = '1') => `#include <cmath>
#include "react2ap/block.h"

using namespace react2ap::own;

struct Boost : Block {
    static constexpr const char* name = "${name}";
    static constexpr int32_t versions[] = {${versions}};
    static constexpr const char* shapes[] = {"clean", "inverted"};
    static constexpr react2ap_setting settings[] = {
        number("amount", "dB", -24, 24, 0), choice("shape", shapes, 0), toggle("mute", false)};

    void process(const react2ap_process_info& info) override {
        const Value amount(info, 0), shape(info, 1), mute(info, 2);
        const double gain = mute[0] > 0 ? 0 : shape[0] > 0 ? -1 : 1;
        for (int c = 0; c < info.output_channels; ++c)
            for (int i = 0; i < info.frames; ++i)
                info.output[c][i] = static_cast<float>(info.input[c][i] * gain * std::pow(10, amount[i] / 20));
    }
};
REACT2AP_BLOCKS(Boost)
`;

// The processor is on line 13.
const config = (processor: string) => `import { definePlugin } from '@react2ap/sdk';
import { chain, gain, lfo, modulate, ownBlock } from '@react2ap/sdk/dsp';
import { parameter } from '@react2ap/sdk/parameters';
export default definePlugin({
  id: 'com.vendor.test',
  name: 'Test',
  vendor: 'Vendor',
  vendorCode: 'Vndr',
  version: '1.0.0',
  kind: 'effect',
  parameters: { level: parameter({ min: -24, max: 24, defaultValue: 6, unit: 'dB' }) },
  processor:
    ${processor},
});
void [chain, gain, lfo, modulate, ownBlock];
`;
const boosted = `ownBlock('boost', { id: 'own', settings: { amount: 'level' } })`;

function makeProject(processor: string, blocks: Record<string, string>): string {
  const folder = makeFolder();
  mkdirSync(join(folder, 'node_modules/@react2ap'), { recursive: true });
  symlinkSync(sdkFolder, join(folder, 'node_modules/@react2ap/sdk'), 'junction');
  mkdirSync(join(folder, 'blocks'));
  mkdirSync(join(folder, 'tests'));
  writeFileSync(join(folder, 'package.json'), JSON.stringify({ type: 'module' }));
  writeFileSync(join(folder, 'plugin.config.ts'), config(processor));
  for (const [name, text] of Object.entries(blocks)) writeFileSync(join(folder, 'blocks', name), text);
  return folder;
}

describe.each(['node', 'bun'])('own blocks on %s', (runtime) => {
  const run = (folder: string, args: string[], variables: Record<string, string> = {}) => {
    const env: NodeJS.ProcessEnv = { ...process.env, REACT2AP_ENGINE: engine, ...variables };
    delete env['NODE_ENV'];
    const { status, stdout, stderr } = spawnSync(runtime, [command, ...args, '--json'], { cwd: folder, env, encoding: 'utf8' });
    if (stdout === '') throw new Error(stderr);
    return { status, ...JSON.parse(stdout) };
  };

  test('are compiled, checked, typed and heard', () => {
    const folder = makeProject(boosted, { 'boost.cpp': boost() });
    writeFileSync(
      join(folder, 'tests/a.audio.ts'),
      `import { audioTest } from '@react2ap/sdk/test';
export default audioTest({
  input: { signal: 'sine', seconds: 0.5, level: -12 },
  expect: ({ peakDb }) => { if (Math.abs(peakDb + 6) > 0.01) throw new Error(String(peakDb)); },
});
`,
    );
    expect(run(folder, ['test'])).toMatchObject({ status: 0, problems: [], tests: [{ status: 'passed' }] });

    // It is only compiled again after a change.
    const library = join(folder, '.react2ap', libraryName);
    const { mtimeMs } = statSync(library);
    expect(run(folder, ['check'])).toMatchObject({ status: 0, problems: [] });
    expect(statSync(library).mtimeMs).toBe(mtimeMs);
    writeFileSync(join(folder, 'blocks/boost.cpp'), boost().replace('? -1 : 1', '? -1 : 0.5'));
    expect(run(folder, ['test'])).toMatchObject({ status: 1, tests: [{ status: 'failed' }] });

    const options = { strict: true, noEmit: true, module: 'nodenext', target: 'es2022', types: [], skipLibCheck: true };
    writeFileSync(join(folder, 'tsconfig.json'), JSON.stringify({ compilerOptions: options, files: ['use.ts', '.react2ap/types.d.ts'] }));
    writeFileSync(
      join(folder, 'use.ts'),
      `import { lfo, modulate, ownBlock } from '@react2ap/sdk/dsp';
export const good = [
  ownBlock('boost'),
  ownBlock('boost', { settings: { amount: modulate(0, lfo(), 0.5), shape: 'inverted', mute: true } }),
];
export const bad = [
  // @ts-expect-error
  ownBlock('missing'),
  // @ts-expect-error
  ownBlock('boost', { settings: { wrong: 1 } }),
  // @ts-expect-error
  ownBlock('boost', { settings: { mute: modulate(0, lfo(), 0.5) } }),
  // @ts-expect-error
  ownBlock('boost', { settings: { amount: true } }),
];
`,
    );
    const typed = spawnSync(process.execPath, [compiler, '-p', folder], { encoding: 'utf8' });
    expect({ status: typed.status, stdout: typed.stdout }).toEqual({ status: 0, stdout: '' });

    // Without the files, the library goes too.
    rmSync(join(folder, 'blocks'), { recursive: true });
    writeFileSync(join(folder, 'plugin.config.ts'), config(`gain({ id: 'out' })`));
    expect(run(folder, ['check']).status).toBe(0);
    expect(existsSync(library)).toBe(false);
  }, 180_000);

  test('that are wrong give problems with their place', () => {
    const folder = makeProject(boosted, { 'boost.cpp': boost().replace('info.frames', 'info.wrong') });
    const broken = run(folder, ['check']);
    expect(broken).toMatchObject({ status: 1, problems: [{ code: 'E_COMPILE', file: 'blocks/boost.cpp', line: 17 }] });
    expect(broken.problems[0].message).toContain('wrong');

    writeFileSync(join(folder, 'blocks/boost.cpp'), boost('gain'));
    expect(run(folder, ['check'])).toMatchObject({ status: 1, problems: [{ code: 'E_BLOCK_LIBRARY', file: 'blocks' }] });

    writeFileSync(join(folder, 'blocks/boost.cpp'), boost());
    writeFileSync(join(folder, 'plugin.config.ts'), config(`ownBlock('boost', { id: 'own', settings: { amount: 100 } })`));
    expect(run(folder, ['check'])).toMatchObject({
      status: 1,
      problems: [{ code: 'E_RANGE', file: 'plugin.config.ts', line: 13 }],
    });

    if (process.platform !== 'win32')
      expect(run(folder, ['check'], { CXX: join(folder, 'no-compiler') })).toMatchObject({
        status: 1,
        problems: [{ code: 'E_COMPILER', file: 'blocks' }],
      });
  }, 180_000);

  test('go into the bundles and keep their versions', () => {
    const folder = makeProject(boosted, { 'boost.cpp': boost() });
    const build = () => run(folder, ['build', '--skip-tests', '--format', 'clap,vst3']);
    const first = build();
    expect(first).toMatchObject({ status: 0, problems: [], bundles: [{ unchanged: false }, { unchanged: false }] });
    for (const { format, file } of first.bundles as { format: string; file: string }[]) {
      const isFile = process.platform !== 'darwin' && format === 'clap';
      const resources = isFile ? join(dirname(file), 'Resources') : join(file, 'Contents/Resources');
      // The runner takes the library next to the graph.
      const job = { graph: join(resources, 'graph.json'), input: { signal: 'sine', seconds: 0.5, level: -12 }, output: join(folder, 'out.wav') };
      writeFileSync(join(folder, 'job.json'), JSON.stringify(job));
      const { stdout } = spawnSync(runnerFile, [join(folder, 'job.json')], { encoding: 'utf8' });
      expect(JSON.parse(stdout).peakDb).toBeCloseTo(-6, 2);
      if (process.platform === 'darwin') {
        expect(spawnSync('codesign', ['--verify', '--deep', '--strict', file]).status).toBe(0);
        const { stdout: kinds } = spawnSync('lipo', ['-archs', join(resources, libraryName)], { encoding: 'utf8' });
        expect(kinds.trim().split(' ').sort()).toEqual(['arm64', 'x86_64']);
      }
    }
    expect(build()).toMatchObject({ status: 0, bundles: [{ unchanged: true }, { unchanged: true }] });

    writeFileSync(join(folder, 'blocks/boost.cpp'), boost('boost', '1, 2'));
    expect(build()).toMatchObject({ status: 0, bundles: [{ unchanged: false }, { unchanged: false }] });
    const version = () => JSON.parse(readFileSync(join(folder, 'react2ap.lock.json'), 'utf8')).blocks.own;
    expect(version()).toBe(1);
    expect(run(folder, ['upgrade-blocks'])).toMatchObject({ status: 0, changes: [{ id: 'own', type: 'boost', from: 1, to: 2 }] });
    expect(version()).toBe(2);
  }, 240_000);

  test('are compiled again by dev when their files change', async () => {
    const folder = makeProject(boosted, { 'boost.cpp': boost() });
    const env = { ...process.env, REACT2AP_ENGINE: engine };
    const args = [command, 'dev', '--format', 'clap', '--json'];
    const server = spawn(runtime, args, { cwd: folder, env, stdio: ['ignore', 'pipe', 'ignore'] });
    let output = '';
    server.stdout.setEncoding('utf8').on('data', (text: string) => (output += text));
    const nextResult = async () => {
      for (const end = performance.now() + 60_000; !output.includes('\n'); await Bun.sleep(10))
        if (performance.now() > end) throw new Error('The server says nothing');
      const line = output.slice(0, output.indexOf('\n'));
      output = output.slice(line.length + 1);
      return JSON.parse(line);
    };
    const change = (text: string) => {
      writeFileSync(join(folder, 'blocks/boost.cpp'), text);
      return nextResult();
    };
    try {
      const { ok, bundle } = await nextResult();
      expect(ok).toBe(true);
      const resources = process.platform === 'darwin' ? join(bundle, 'Contents/Resources') : join(dirname(bundle), 'Resources');
      const library = () => readFileSync(join(resources, libraryName));
      const before = library();

      expect(await change(boost().replace('info.frames', 'info.wrong'))).toMatchObject({
        ok: false,
        problems: [{ code: 'E_COMPILE', file: 'blocks/boost.cpp', line: 17 }],
      });
      expect(library().equals(before)).toBe(true);

      expect(await change(boost().replace('? -1 : 1', '? -1 : 0.5'))).toMatchObject({ ok: true, bundle });
      expect(library().equals(before)).toBe(false);
    } finally {
      server.kill();
    }
  }, 180_000);
});
