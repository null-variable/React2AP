#!/usr/bin/env node
// Exit codes: 0 done, 1 problems found, 2 wrong usage, 3 internal error.
import { readFileSync, realpathSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { check, graphName, typesName, type CheckResult, type LocatedProblem } from './check.ts';

const usage = `usage: react2ap <command> [options]

commands:
  check    make ${graphName} and ${typesName} from plugin.config.ts and check them

options:
  --json   print the result as JSON
  --help   print this text
`;

function describe({ file, line, code, path, message }: LocatedProblem): string {
  const place = [file, line].filter((part) => part !== undefined).join(':');
  return [place, `${code}${path === '' ? '' : ` ${path}`}`, message].filter((part) => part !== '').join(': ');
}

function report({ problems, warnings }: CheckResult, asJson: boolean): void {
  if (asJson) {
    console.log(JSON.stringify({ ok: problems.length === 0, problems, warnings }));
    return;
  }
  for (const warning of warnings) console.error(`warning: ${warning}`);
  for (const problem of problems) console.error(describe(problem));
  if (problems.length === 0) console.log(`No problems found. Wrote ${graphName} and ${typesName}`);
}

async function run(args: string[]): Promise<number> {
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      options: { json: { type: 'boolean', default: false }, help: { type: 'boolean', default: false } },
    });
  } catch (error) {
    console.error(`${(error as Error).message}\n\n${usage}`);
    return 2;
  }
  const { positionals, values } = parsed;
  if (values.help) {
    console.log(usage);
    return 0;
  }
  if (positionals.length !== 1 || positionals[0] !== 'check') {
    console.error(positionals.length === 0 ? usage : `Unknown command: ${positionals.join(' ')}\n\n${usage}`);
    return 2;
  }

  try {
    const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
    const result = await check(realpathSync(process.cwd()), version);
    report(result, values.json);
    return result.problems.length === 0 ? 0 : 1;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    report({ problems: [{ code: 'E_INTERNAL', path: '', message }], warnings: [] }, values.json);
    return 3;
  }
}

process.exitCode = await run(process.argv.slice(2));
