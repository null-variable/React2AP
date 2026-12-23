#!/usr/bin/env node
// Exit codes: 0 done, 1 problems found, 2 wrong usage, 3 internal error.
import { readFileSync, realpathSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { check, graphName, typesName, type CheckResult } from './check.ts';
import { describeInfo, readInfo } from './info.ts';
import { lockName, type LocatedProblem } from './project.ts';
import { upgradeBlocks, type UpgradeResult } from './upgrade.ts';

const usage = `usage: react2ap <command> [options]

commands:
  check            make ${graphName} and ${typesName} from plugin.config.ts and check them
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
        'dry-run': { type: 'boolean', default: false },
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
  if (command !== 'check' && command !== 'upgrade-blocks' && command !== 'info')
    return failUsage(command === '' ? '' : `Unknown command: ${command}`);
  const dryRun = values['dry-run'];
  if (dryRun && command !== 'upgrade-blocks') return failUsage(`${command} has no option --dry-run`);

  try {
    const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
    if (command === 'info') {
      const info = readInfo(version);
      console.log(values.json ? JSON.stringify({ ok: true, ...info }) : describeInfo(info));
      return 0;
    }
    const root = realpathSync(process.cwd());
    if (command === 'check')
      return report(
        await check(root, version),
        values.json,
        () => `No problems found. Wrote ${graphName} and ${typesName}`,
      );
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
