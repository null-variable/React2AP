// Runs the validators of the plugin formats on finished bundles. Except for auval, which is part of macOS, they are
// programs that the developer installs. They run on their own, because the license of pluginval is the GPL.
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { accessSync, constants, cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { BundleFormat } from './bundle.ts';
import type { PluginInfo, Problem } from './graph/graph.ts';

const outputFolder = '.react2ap/validate';
const componentFolder = join(homedir(), 'Library/Audio/Plug-Ins/Components');
const auval = '/usr/bin/auval';

export interface Validation {
  status: 'passed' | 'failed' | 'skipped';
  /** Why it was skipped. */
  reason?: string;
}

export interface ValidatedBundle {
  validation: Validation;
  problems: Problem[];
  warnings: string[];
}

/** What a validator found. `failures` is empty when the bundle passed. */
interface Finding {
  tool: string;
  failures: string[];
  output: string;
}

/** Something that keeps a bundle from being checked. */
class Unchecked extends Error {}

export async function validateBundle(
  root: string,
  bundle: string,
  format: BundleFormat,
  plugin: PluginInfo,
): Promise<ValidatedBundle> {
  if (format === 'auv3' || format === 'standalone') {
    const reason =
      format === 'auv3' ? 'auval only sees an extension after its app is installed' : 'there is no validator for programs';
    return { validation: { status: 'skipped', reason }, problems: [], warnings: [] };
  }
  const validate = { clap: validateClap, vst3: validateVst3, au: validateAudioUnit }[format];
  try {
    const { tool, failures, output } = await validate(bundle, plugin);
    if (failures.length === 0) return { validation: { status: 'passed' }, problems: [], warnings: [] };
    const file = `${outputFolder}/${format}.txt`;
    mkdirSync(join(root, outputFolder), { recursive: true });
    writeFileSync(join(root, file), output);
    const message = `${tool} rejects ${bundle}. Its output is in ${file}\n${failures.slice(0, 20).join('\n')}`;
    return { validation: { status: 'failed' }, problems: [{ code: 'E_VALIDATOR', path: format, message }], warnings: [] };
  } catch (error) {
    if (!(error instanceof Unchecked)) throw error;
    const reason = error.message;
    return { validation: { status: 'skipped', reason }, problems: [], warnings: [`${bundle} was not checked: ${reason}`] };
  }
}

interface ClapReport {
  results: {
    test: Record<string, { test: string; plugin_id?: string }>;
    status: { code: string; details: string | null };
  }[];
}

async function validateClap(bundle: string, plugin: PluginInfo): Promise<Finding> {
  const tool = 'clap-validator';
  const { code, stdout, stderr } = await runTool(findTool(tool), ['validate', '--json', '--hide-output', bundle]);
  const output = stdout + stderr;
  let results: ClapReport['results'];
  try {
    ({ results } = JSON.parse(stdout) as ClapReport);
  } catch {
    return { tool, failures: pickFailures(output), output };
  }
  const failures = results
    .filter(({ status }) => status.code === 'failed' || status.code === 'crashed')
    .map(({ test, status }) => `${Object.values(test)[0]?.test}: ${status.details ?? status.code}`);
  // A library without plugins passes, as there is nothing in it to test.
  const isTested = results.some(({ test }) => test['plugin-instance']?.plugin_id === plugin.formats.clap.id);
  if (!isTested) failures.push(`The bundle does not offer the plugin ${plugin.formats.clap.id}`);
  if (code !== 0 && failures.length === 0) failures.push(...pickFailures(output));
  return { tool, failures, output };
}

async function validateVst3(bundle: string): Promise<Finding> {
  const tool = 'pluginval';
  const program = findTool(tool, [
    '/Applications/pluginval.app/Contents/MacOS',
    join(homedir(), 'Applications/pluginval.app/Contents/MacOS'),
  ]);
  // Its authors call 5 the lowest level that shows a plugin to work in most hosts.
  const { code, stdout, stderr } = await runTool(program, ['--strictness-level', '5', '--validate', bundle]);
  const output = stdout + stderr;
  return { tool, failures: code === 0 ? [] : pickFailures(output), output };
}

/** auval only knows installed components, so a copy is installed for as long as it runs. */
async function validateAudioUnit(bundle: string, { formats }: PluginInfo): Promise<Finding> {
  const { type, subtype, manufacturer } = formats.au;
  const codes = [type, subtype, manufacturer];
  const isInstalled = async () => (await runTool(auval, ['-a'])).stdout.includes(codes.join(' '));
  const waitUntil = async (installed: boolean) => {
    for (const end = performance.now() + 30_000; performance.now() < end; await sleep(500))
      if ((await isInstalled()) === installed) return;
  };
  if (await isInstalled())
    throw new Unchecked(`auval would check the Audio Unit ${codes.join(' ')} that is already installed instead`);

  const copy = join(componentFolder, `react2ap-check-${randomUUID()}.component`);
  const remove = () => rmSync(copy, { recursive: true, force: true });
  const stop = () => {
    remove();
    process.exit(130);
  };
  process.once('SIGINT', stop).once('SIGTERM', stop);
  try {
    mkdirSync(componentFolder, { recursive: true });
    cpSync(bundle, copy, { recursive: true });
    await waitUntil(true);
    const { code, stdout, stderr } = await runTool(auval, ['-strict', '-v', ...codes]);
    const output = stdout + stderr;
    return { tool: 'auval', failures: code === 0 ? [] : pickFailures(output), output };
  } finally {
    remove();
    process.off('SIGINT', stop).off('SIGTERM', stop);
    // The system notices late, and the next build would take the copy for an installed one.
    await waitUntil(false);
  }
}

/** The lines that tell what is wrong, or the last ones when none does. */
function pickFailures(output: string): string[] {
  const lines = output.split('\n').filter((line) => line.trim() !== '');
  const telling = lines.filter((line) => /!!!|ERROR|FAIL/.test(line));
  if (telling.length > 0) return telling;
  return lines.length > 0 ? lines.slice(-10) : ['It failed without any output'];
}

function findTool(name: string, places: string[] = []): string {
  for (const folder of [...(process.env['PATH'] ?? '').split(delimiter), ...places]) {
    if (folder === '') continue;
    const file = join(folder, process.platform === 'win32' ? `${name}.exe` : name);
    try {
      accessSync(file, constants.X_OK);
      return file;
    } catch {
      // It may be in the next one.
    }
  }
  throw new Unchecked(`${name} is not installed`);
}

function runTool(file: string, args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(file, args, { encoding: 'utf8', maxBuffer: 2 ** 26, timeout: 600_000 }, (error, stdout, stderr) => {
      // Without an exit code, it did not start or was stopped.
      const code = !error ? 0 : typeof error.code === 'number' ? error.code : -1;
      resolve({ code, stdout, stderr: code === -1 ? `${stderr}\n${error!.message}` : stderr });
    });
  });
}
