#!/usr/bin/env node
// Exit codes: 0 done, 1 problems found, 2 wrong usage, 3 internal error.
import { readFileSync, realpathSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { buildPlugin, type BuildResult } from './build.ts';
import { availableFormats, bundleFormats, type BundleFormat } from './bundle.ts';
import { check, graphName, typesName, type CheckResult } from './check.ts';
import { startDev, type DevResult } from './dev.ts';
import { describeInfo, readInfo } from './info.ts';
import type { LocatedProblem } from './config.ts';
import { lockName } from './project.ts';
import { runTests, type TestResult } from './test.ts';
import { upgradeBlocks, type UpgradeResult } from './upgrade.ts';

/** The options of each command, besides those that all of them have. */
const commands = new Map<string, string[]>([
  ['dev', ['mock', 'format', 'port']],
  ['build', ['format', 'skip-tests', 'sign', 'out']],
  ['check', []],
  ['test', ['update', 'filter', 'jobs']],
  ['upgrade-blocks', ['dry-run']],
  ['info', []],
]);

const usage = `usage: react2ap <command> [options]

commands:
  dev              open the plugin in a window while it is being made, play it, and follow the changes of its files
    --mock         in a browser instead, with made-up data in place of the engine
    --format <name>  in a DAW instead: make a clap, vst3 or au bundle that shows the screen from the server, and make it
                   again when the declaration changes. The DAW has to load the plugin again then
    --port <n>     the port of the server, by default the first free one from 5173 on
  build            test the plugin, make the bundles that hosts load and check them with clap-validator,
                   pluginval and auval, as far as these are installed
    --format <list>  which ones, such as clap,vst3. By default all that the system can make: clap and vst3, on
                   macOS also au and auv3, whose app runs the plugin on its own, and on Windows and Linux
                   standalone, a program that does
    --skip-tests   do not test it first
    --sign         sign the bundles in your name. On macOS they are notarized too, with the certificate in
                   REACT2AP_SIGN_IDENTITY and the notarytool profile in REACT2AP_NOTARY_PROFILE. On Windows the
                   command in REACT2AP_SIGN_COMMAND gets the path of each file to sign. Not for Linux
    --out <dir>    the folder for the bundles, dist by default
  check            make ${graphName} and ${typesName} from plugin.config.ts and check them
  test             check the plugin's sound, latency, tail, state and bypass, and compare
                   tests/**/*.audio.ts with their reference files
    --update       write the reference files again
    --filter <text>  only run the tests with this text in their name or file, without the checks
    --jobs <n>     how many tests to run at once, one for each processor core by default
  upgrade-blocks   move the block versions in ${lockName} to the newest ones
    --dry-run      only show what would change
  info             print the versions of the SDK and the installed engine

options:
  --json           print the result as JSON
  --help           print this text
`;

function describe({ file, line, code, path, message }: LocatedProblem): string {
  const place = [file, line].filter((part) => part !== undefined).join(':');
  return [place, `${code}${path === '' ? '' : ` ${path}`}`, message].filter((part) => part !== '').join(': ');
}

/** Prints a result and returns the exit code. `summary` is the text for a result without problems. */
function report<R extends CheckResult>(result: R, asJson: boolean, summary: (result: R) => string): number {
  const { problems, warnings } = result;
  const ok = problems.length === 0;
  if (asJson) {
    console.log(JSON.stringify({ ok, ...result }));
  } else {
    for (const warning of warnings) console.error(`warning: ${warning}`);
    for (const problem of problems) console.error(describe(problem));
    if (ok) console.log(summary(result));
  }
  return ok ? 0 : 1;
}

function summarizeUpgrade({ changes, locked }: UpgradeResult, dryRun: boolean): string {
  if (!locked) return `There is no ${lockName} yet, so there is nothing to upgrade`;
  if (changes.length === 0) return 'All blocks have their newest version';
  const lines = changes.map(({ id, type, from, to }) => `${id} (${type}): ${from} -> ${to}`);
  return [...lines, dryRun ? 'Nothing was written' : `Wrote ${lockName}`].join('\n');
}

function summarizeTests({ checks, tests }: TestResult): string {
  const lines = [
    ...checks.map(({ name, status, reason }) => `${name}: ${status}${reason ? ` (${reason})` : ''}`),
    ...tests.map(({ name, status }) => `${name}: ${status === 'written' ? 'wrote the reference file' : status}`),
  ];
  const skipped = checks.filter(({ status }) => status === 'skipped').length;
  return [...lines, `${lines.length - skipped} passed, ${skipped} skipped`].join('\n');
}

function summarizeBuild({ bundles }: BuildResult): string {
  return bundles
    .map(({ file, unchanged, validation: { status, reason } }) => {
      if (status !== 'passed') return `${unchanged ? 'Kept' : 'Made'} ${file}, not checked: ${reason}`;
      return unchanged ? `Kept ${file}, as nothing changed` : `Made and checked ${file}`;
    })
    .join('\n');
}

function summarizeDev({ url, bundle }: DevResult): string {
  return [bundle && `Made ${bundle}`, url && `The screen is at ${url}`].filter(Boolean).join('\n');
}

async function run(args: string[]): Promise<number> {
  const failUsage = (message: string) => {
    console.error(message === '' ? usage : `${message}\n\n${usage}`);
    return 2;
  };
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: {
        mock: { type: 'boolean' },
        port: { type: 'string' },
        format: { type: 'string' },
        'skip-tests': { type: 'boolean' },
        sign: { type: 'boolean' },
        out: { type: 'string' },
        'dry-run': { type: 'boolean' },
        update: { type: 'boolean' },
        filter: { type: 'string' },
        jobs: { type: 'string' },
        json: { type: 'boolean', default: false },
        help: { type: 'boolean', default: false },
      },
    });
  } catch (error) {
    return failUsage((error as Error).message);
  }
  const { positionals, values } = parsed;
  if (values.help) {
    console.log(usage);
    return 0;
  }
  const command = positionals.join(' ');
  const allowed = commands.get(command);
  if (!allowed) return failUsage(command === '' ? '' : `Unknown command: ${command}`);
  const wrong = Object.keys(values).find((name) => ![...allowed, 'json', 'help'].includes(name));
  if (wrong) return failUsage(`${command} has no option --${wrong}`);
  const { 'dry-run': dryRun = false, update = false, filter, jobs, mock = false, port } = values;
  const formats = [...new Set(values.format?.split(',') ?? availableFormats)];
  const unknown = formats.find((name) => !Object.hasOwn(bundleFormats, name));
  if (unknown !== undefined)
    return failUsage(`--format does not know '${unknown}'. There are ${Object.keys(bundleFormats).join(', ')}`);
  if (mock && values.format !== undefined) return failUsage('dev takes only one of --mock and --format');
  if (command === 'dev' && values.format !== undefined && (formats.length > 1 || !['clap', 'vst3', 'au'].includes(formats[0]!)))
    return failUsage('dev --format takes one of clap, vst3, au');
  if (port !== undefined && !(/^[1-9]\d{0,4}$/.test(port) && Number(port) <= 65535))
    return failUsage('--port has to be a number from 1 to 65535');
  if (jobs !== undefined && !/^[1-9]\d{0,3}$/.test(jobs)) return failUsage('--jobs has to be a number from 1 to 9999');

  try {
    const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
    if (command === 'info') {
      const info = readInfo(version);
      console.log(values.json ? JSON.stringify({ ok: true, ...info }) : describeInfo(info));
      return 0;
    }
    // The native one also turns the short names of Windows, such as RUNNER~1, into the long ones that Vite uses.
    const root = realpathSync.native(process.cwd());
    if (command === 'dev') {
      const result = await startDev(root, version, {
        target: mock ? 'mock' : values.format === undefined ? 'host' : (formats[0] as BundleFormat),
        port: port === undefined ? undefined : Number(port),
        quiet: values.json,
        onCheck: (next) => report(next, values.json, ({ bundle }) => (bundle ? `Made ${bundle}` : `Wrote ${graphName} and ${typesName}`)),
      });
      return report(result, values.json, summarizeDev);
    }
    if (command === 'build') {
      const options = {
        formats: formats as BundleFormat[],
        skipTests: values['skip-tests'] ?? false,
        sign: values.sign ?? false,
        out: resolve(root, values.out ?? 'dist'),
        quiet: values.json,
      };
      return report(await buildPlugin(root, version, options), values.json, summarizeBuild);
    }
    if (command === 'check')
      return report(
        await check(root, version),
        values.json,
        () => `No problems found. Wrote ${graphName} and ${typesName}`,
      );
    if (command === 'test') {
      const options = { update, filter, jobs: jobs === undefined ? availableParallelism() : Number(jobs) };
      return report(await runTests(root, version, options), values.json, summarizeTests);
    }
    return report(await upgradeBlocks(root, version, dryRun), values.json, (result) =>
      summarizeUpgrade(result, dryRun),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    report({ problems: [{ code: 'E_INTERNAL', path: '', message }], warnings: [] }, values.json, () => '');
    return 3;
  }
}

process.exitCode = await run(process.argv.slice(2));
