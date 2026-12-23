import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CheckResult } from './check.ts';
import { compile } from './graph/compile.ts';
import { serializeLock } from './graph/lock.ts';
import { locateProblems, lockName, readProject } from './project.ts';

export interface BlockChange {
  id: string;
  type: string;
  from: number;
  to: number;
}

export interface UpgradeResult extends CheckResult {
  changes: BlockChange[];
  /** False before the first build, when no versions are kept yet. */
  locked: boolean;
}

/** Moves the block versions in the lock file to the newest ones. With `dryRun`, only tells what would change. */
export async function upgradeBlocks(root: string, sdkVersion: string, dryRun: boolean): Promise<UpgradeResult> {
  const read = await readProject(root);
  if ('problems' in read) return { problems: read.problems, warnings: [], changes: [], locked: true };
  const { declaration, catalog, lock } = read.project;
  if (!lock) return { problems: [], warnings: [], changes: [], locked: false };

  // Blocks without a locked version get the newest. Those with a version in the config are the same in both.
  const kept = compile(declaration, catalog, sdkVersion, lock).lock.blocks;
  const result = compile(declaration, catalog, sdkVersion, { ...lock, blocks: {} });
  const problems = locateProblems(result, read.project);
  if (problems.length > 0) return { problems, warnings: result.warnings, changes: [], locked: true };

  const { graph, subgraphs } = result.graph;
  const changes = [graph, ...subgraphs]
    .flatMap(({ nodes }) => nodes)
    .map(({ id, type, version }) => ({ id, type, from: kept[id]!, to: version }))
    .filter(({ from, to }) => from !== to);
  if (changes.length > 0 && !dryRun) {
    const blocks = { ...lock.blocks, ...Object.fromEntries(changes.map(({ id, to }) => [id, to])) };
    writeFileSync(join(root, lockName), serializeLock({ ...lock, blocks }));
  }
  return { problems, warnings: result.warnings, changes, locked: true };
}
