// Builds the C++ blocks of a project into the library that the engine loads from the folder of graph.json.
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { hashPath, hashValue } from './cache.ts';
import { findRunner, type Engine } from './engine.ts';
import type { Catalog } from './graph/catalog.ts';
import type { Problem } from './graph/graph.ts';
import type { LocatedProblem } from './config.ts';

/** The folder of a project with its blocks. The .cpp files directly in it are compiled. */
export const blocksFolder = 'blocks';
const workFolder = '.react2ap/blocks';

/** The name that the engine looks for. */
export const libraryName =
  process.platform === 'win32' ? 'blocks.dll' : process.platform === 'darwin' ? 'blocks.dylib' : 'blocks.so';

export interface OwnBlocks {
  /** The path of the library. */
  library: string;
  blocks: Catalog['blocks'];
}

interface Compiler {
  /** Changes when the compiler does. */
  id: string;
  /** Compiles into the file `output` in the folder `work`. */
  run: (sources: string[], include: string, work: string, output: string) => Promise<Finished>;
}

interface Finished {
  /** Null when the program did not run or was killed. */
  code: number | null;
  stdout: string;
  stderr: string;
}

/** Builds the library, unless nothing has changed since the last time. Undefined when the project has no blocks. */
export async function buildOwnBlocks(root: string, engine: Engine): Promise<OwnBlocks | { problems: LocatedProblem[] } | undefined> {
  const folder = join(root, blocksFolder);
  // Next to graph.json, where the runner looks for it.
  const library = join(root, '.react2ap', libraryName);
  const sources = (existsSync(folder) ? readdirSync(folder) : [])
    .filter((name) => name.endsWith('.cpp'))
    .sort()
    .map((name) => join(folder, name));
  if (sources.length === 0) {
    rmSync(library, { force: true });
    return undefined;
  }

  const include = join(engine.folder, 'include');
  if (!existsSync(include)) throw new Error(`The engine has no headers for blocks: ${include}`);
  const compiler = await findCompiler();
  if ('problems' in compiler) return compiler;

  const runner = findRunner(engine);
  const work = join(root, workFolder);
  const stateFile = join(work, 'state.json');
  const input = hashValue([compiler.id, hashPath(folder), hashPath(include), hashPath(runner)]);
  const last = readState(stateFile);
  if (last?.input === input && last.output === hashPath(library)) return { library, blocks: last.blocks };

  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  const output = `next-${libraryName}`;
  const compiled = await compiler.run(sources, include, work, output);
  if (compiled.code !== 0) return { problems: readMessages(root, `${compiled.stdout}\n${compiled.stderr}`) };

  const { code, stdout, stderr } = await runProgram(runner, ['--blocks', join(work, output)], work);
  if (code === 1) {
    const { errors } = JSON.parse(stdout) as { errors: Problem[] };
    return { problems: errors.map((error) => ({ ...error, file: blocksFolder })) };
  }
  // The library runs its own code while it is loaded, and may crash there.
  if (code !== 0) {
    const message = `The library with the plugin's own blocks cannot be loaded: ${stderr.trim() || 'the program that loads it crashed'}`;
    return { problems: [{ code: 'E_BLOCK_LIBRARY', path: '', message, file: blocksFolder }] };
  }
  const { blocks } = JSON.parse(stdout) as Catalog;
  renameSync(join(work, output), library);
  writeFileSync(stateFile, JSON.stringify({ input, output: hashPath(library), blocks }));
  return { library, blocks };
}

function readState(file: string): { input: string; output: string; blocks: Catalog['blocks'] } | undefined {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

const missingCompiler = (help: string) => ({
  problems: [{ code: 'E_COMPILER', path: '', message: `The C++ files in ${blocksFolder}/ need a compiler. ${help}`, file: blocksFolder }],
});

async function findCompiler(): Promise<Compiler | { problems: LocatedProblem[] }> {
  return process.platform === 'win32' ? findVisualStudio() : findUnixCompiler();
}

async function findUnixCompiler(): Promise<Compiler | { problems: LocatedProblem[] }> {
  const isMac = process.platform === 'darwin';
  const program = process.env['CXX'] || (isMac ? 'clang++' : 'c++');
  const { code, stdout } = await runProgram(program, ['--version'], process.cwd());
  if (code !== 0)
    return missingCompiler(
      isMac ? 'Install one with: xcode-select --install' : 'Install g++ 12 or clang++ 15 or newer, or set CXX to the path of one',
    );
  const system = isMac
    ? // The oldest system that the engine runs on.
      ['-dynamiclib', '-arch', 'arm64', '-arch', 'x86_64', '-mmacosx-version-min=13.3']
    : // Computers of users may have older libraries than this one.
      ['-shared', '-fPIC', '-static-libstdc++', '-static-libgcc'];
  const flags = ['-std=c++20', '-O2', '-fvisibility=hidden', '-fno-color-diagnostics', ...system].filter(
    // gcc has another name for it, and uses no colors without a terminal.
    (flag) => flag !== '-fno-color-diagnostics' || stdout.includes('clang'),
  );
  return {
    id: hashValue([program, stdout, flags]),
    run: (sources, include, work, output) => runProgram(program, [...flags, '-I', include, ...sources, '-o', output], work),
  };
}

async function findVisualStudio(): Promise<Compiler | { problems: LocatedProblem[] }> {
  const programs = process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)';
  const tools = 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64';
  const { stdout } = await runProgram(
    join(programs, 'Microsoft Visual Studio/Installer/vswhere.exe'),
    ['-latest', '-products', '*', '-requires', tools, '-property', 'installationPath', '-utf8'],
    process.cwd(),
  );
  const place = stdout.trim();
  if (place === '')
    return missingCompiler('Install the Build Tools for Visual Studio with the workload "Desktop development with C++"');
  const scripts = join(place, 'VC\\Auxiliary\\Build');
  const flags = ['/nologo', '/LD', '/std:c++20', '/O2', '/EHsc', '/MT', '/utf-8'];
  return {
    id: hashValue([place, readFileSync(join(scripts, 'Microsoft.VCToolsVersion.default.txt'), 'utf8'), flags]),
    run: (sources, include, work, output) => {
      // In a file, because the shell reads some characters of paths in its own way.
      const args = [...flags, `/I"${include}"`, ...sources.map((source) => `"${source}"`), `/Fe:${output}`];
      writeFileSync(join(work, 'compile.rsp'), `\ufeff${args.join('\n')}`, 'utf16le');
      const command = `""${join(scripts, 'vcvars64.bat')}" >nul && cl @compile.rsp"`;
      return runProgram('cmd.exe', ['/d', '/s', '/c', command], work, true);
    },
  };
}

function runProgram(program: string, args: string[], cwd: string, isVerbatim = false): Promise<Finished> {
  return new Promise((done) => {
    // The language of the messages, for readMessages.
    const env = { ...process.env, LC_ALL: 'C', VSLANG: '1033' };
    const options = { cwd, env, encoding: 'utf8' as const, maxBuffer: 1 << 26, windowsVerbatimArguments: isVerbatim };
    execFile(program, args, options, (error, stdout, stderr) => {
      const code = error ? (typeof error.code === 'number' ? error.code : null) : 0;
      done({ code, stdout, stderr });
    });
  });
}

/** Finds the errors in what a compiler or linker wrote. */
function readMessages(root: string, text: string): LocatedProblem[] {
  const problems: LocatedProblem[] = [];
  for (const line of text.split(/\r?\n/)) {
    // blocks/boost.cpp:12:5: error: ... from clang and gcc, blocks\boost.cpp(12): error C2065: ... from MSVC.
    const match = /^(.+?)(?::(\d+)(?::\d+)?|\((\d+)(?:,\d+)?\))\s*: (?:fatal )?error(?: \w+)?: (.*)$/.exec(line);
    if (!match) continue;
    const path = relative(root, resolve(root, workFolder, match[1]!));
    // Errors in a header of the engine or the system keep the whole path.
    const file = path.startsWith('..') ? match[1]! : path.split(sep).join('/');
    problems.push({ code: 'E_COMPILE', path: '', message: match[4]!, file, line: Number(match[2] ?? match[3]) });
  }
  if (problems.length > 0) return problems;
  // Such as a missing symbol, which has no line.
  return [{ code: 'E_COMPILE', path: '', message: text.trim() || 'The compiler failed without a message', file: blocksFolder }];
}
