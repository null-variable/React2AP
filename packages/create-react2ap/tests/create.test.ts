// Runs the built command on both runtimes, and the commands of the SDK in what it makes.
import { afterAll, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { coreFolder, linkPlugins, runnerFile } from '../../sdk/scripts/contracts.ts';

const packages = fileURLToPath(new URL('../..', import.meta.url));
const modules = join(packages, '../node_modules');
const command = join(packages, 'create-react2ap/dist/main.js');
const sdkCommand = join(packages, 'sdk/dist/cli/main.js');
const folders: string[] = [];
afterAll(() => folders.forEach((folder) => rmSync(folder, { recursive: true, force: true })));

function makeFolder(): string {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'create-react2ap-')));
  folders.push(folder);
  return folder;
}

/** The parts of an engine package that checks and tests need. */
const engine = makeFolder();
symlinkSync(join(coreFolder, 'contracts'), join(engine, 'contracts'), 'junction');
mkdirSync(join(engine, 'bin'));
copyFileSync(runnerFile, join(engine, 'bin', basename(runnerFile)));

describe.each(['node', 'bun'])('on %s', (runtime) => {
  const run = (cwd: string, args: string[], file = command, agent = 'npm/11.0.0 node/v24.0.0') => {
    const env: NodeJS.ProcessEnv = { ...process.env, REACT2AP_ENGINE: engine, npm_config_user_agent: agent };
    delete env['NODE_ENV'];
    const { status, stdout, stderr } = spawnSync(runtime, [file, ...args], { cwd, env, encoding: 'utf8' });
    return { status, stdout, stderr };
  };

  test.each([
    { template: 'effect', tests: [{ status: 'passed' }] },
    { template: 'instrument', tests: [{ status: 'passed' }] },
    { template: 'midi', tests: [] }, // The runner only renders sound.
  ])('a new project from the template $template passes its checks, tests and type check', ({ template, tests }) => {
    const parent = makeFolder();
    const options = template === 'effect' ? [] : ['--template', template];
    const made = run(parent, ['warm-filter', '--vendor', `Bob's "Café" $& Co`, ...options]);
    expect(made).toMatchObject({ status: 0, stderr: '' });
    expect(made.stdout).toContain('cd warm-filter\n  npm install\n  npm run dev');
    const folder = join(parent, 'warm-filter');
    expect(readdirSync(folder).sort()).toEqual(
      ['.gitignore', 'installer', 'package.json', 'plugin.config.ts', 'src', ...(tests.length > 0 ? ['tests'] : []), 'tsconfig.json'],
    );
    const { name, dependencies } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
    const { version } = JSON.parse(readFileSync(join(packages, 'sdk/package.json'), 'utf8'));
    expect([name, dependencies['@react2ap/sdk']]).toEqual(['warm-filter', `^${version}`]);

    for (const scope of ['@react2ap', '@types']) mkdirSync(join(folder, 'node_modules', scope), { recursive: true });
    symlinkSync(join(packages, 'sdk'), join(folder, 'node_modules/@react2ap/sdk'), 'junction');
    for (const module of ['react', 'react-dom', '@types/react', '@types/react-dom'])
      symlinkSync(join(modules, module), join(folder, 'node_modules', module), 'junction');

    const tested = run(folder, ['test', '--json'], sdkCommand);
    expect(JSON.parse(tested.stdout)).toMatchObject({ ok: true, problems: [], warnings: [], tests });
    const { plugin } = JSON.parse(readFileSync(join(folder, '.react2ap/graph.json'), 'utf8'));
    expect(plugin).toMatchObject({ kind: template, id: 'com.bob-s-cafe-co.warm-filter', name: 'Warm Filter', vendor: `Bob's "Café" $& Co` });

    const types = spawnSync(join(modules, '.bin/tsc'), [], { cwd: folder, encoding: 'utf8' });
    expect({ status: types.status, output: types.stdout }).toEqual({ status: 0, output: '' });
  }, 60_000);

  // Installs a plugin on the computer for a moment, so not on that of a developer.
  test.if(process.platform === 'win32' && process.env['CI'] !== undefined)('the installer for Windows installs and removes the plugin', async () => {
    const parent = makeFolder();
    expect(run(parent, ['warm-filter', '--vendor', `Bob's "Café" {Co}`]).status).toBe(0);
    const folder = join(parent, 'warm-filter');
    for (const scope of ['@react2ap', '@types']) mkdirSync(join(folder, 'node_modules', scope), { recursive: true });
    symlinkSync(join(packages, 'sdk'), join(folder, 'node_modules/@react2ap/sdk'), 'junction');
    for (const module of ['react', 'react-dom']) symlinkSync(join(modules, module), join(folder, 'node_modules', module), 'junction');
    if (!existsSync(join(engine, 'plugins'))) linkPlugins(engine);

    const built = run(folder, ['build', '--json', '--skip-tests'], sdkCommand);
    expect(built.status).toBe(0);
    const made = spawnSync(runtime, ['installer/windows.js'], { cwd: folder, input: built.stdout, encoding: 'utf8' });
    expect({ status: made.status, output: made.status === 0 ? '' : made.stdout + made.stderr }).toEqual({ status: 0, output: '' });

    const silent = ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'];
    const common = process.env['CommonProgramFiles']!;
    const clap = join(common, 'CLAP/Warm Filter');
    const vst3 = join(common, 'VST3/Warm Filter.vst3');
    const leftover = join(clap, 'Resources/old.txt');
    mkdirSync(join(clap, 'Resources'), { recursive: true });
    writeFileSync(leftover, '');
    expect(spawnSync(join(folder, 'dist/Warm Filter 1.0.0 Setup.exe'), silent).status).toBe(0);
    expect(existsSync(leftover)).toBe(false);
    const graph = readFileSync(join(folder, '.react2ap/graph.json'), 'utf8');
    expect(readFileSync(join(clap, 'Resources/graph.json'), 'utf8')).toBe(graph);
    expect(readFileSync(join(vst3, 'Contents/Resources/graph.json'), 'utf8')).toBe(graph);
    expect(existsSync(join(clap, 'Warm Filter.clap'))).toBe(true);
    expect(existsSync(join(vst3, 'Contents/x86_64-win/Warm Filter.vst3'))).toBe(true);
    const { id } = JSON.parse(graph).plugin;
    const app = join(process.env['ProgramFiles']!, id, 'App');
    const shortcut = join(process.env['ProgramData']!, 'Microsoft/Windows/Start Menu/Programs/Warm Filter.lnk');
    expect(existsSync(join(app, 'Warm Filter.exe'))).toBe(true);
    expect(readFileSync(join(app, 'Resources/graph.json'), 'utf8')).toBe(graph);
    expect(existsSync(shortcut)).toBe(true);

    expect(spawnSync(join(process.env['ProgramFiles']!, id, 'unins000.exe'), silent).status).toBe(0);
    for (const end = performance.now() + 20_000; [clap, vst3, app, shortcut].some((path) => existsSync(path)); await Bun.sleep(100))
      if (performance.now() > end) throw new Error('The plugin is still installed');
  }, 180_000);

  test('the next steps are for the tool that ran it', () => {
    const { stdout } = run(makeFolder(), ['.'], command, 'bun/1.4.2 npm/? node/v24.0.0');
    expect(stdout).toContain('Next:\n  bun install\n  bun run dev');
  });

  test('a folder with files in it is left alone', () => {
    const folder = makeFolder();
    mkdirSync(join(folder, '.git'));
    writeFileSync(join(folder, 'notes.txt'), '');
    expect(run(folder, ['.'])).toMatchObject({ status: 1, stderr: `${folder} is not empty\n` });
    expect(readdirSync(folder).sort()).toEqual(['.git', 'notes.txt']);
    rmSync(join(folder, 'notes.txt'));
    expect(run(folder, ['.']).status).toBe(0);
    expect(existsSync(join(folder, 'plugin.config.ts'))).toBe(true);
  });

  test('wrong usage is told apart', () => {
    const folder = makeFolder();
    for (const args of [[], ['a', 'b'], ['a', '--what'], ['a', '--template', 'synth'], ['a', '--name', ' '], ['a', '--vendor', 'two\nlines']])
      expect(run(folder, args).status).toBe(2);
    expect(readdirSync(folder)).toEqual([]);
  });
});
