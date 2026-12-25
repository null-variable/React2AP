import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { serializeGraph } from './graph/check.ts';
import { compile } from './graph/compile.ts';
import type { Lock } from './graph/lock.ts';
import { makeTypes } from './graph/types.ts';
import type { LocatedProblem } from './config.ts';
import { locateProblems, readProject } from './project.ts';

export const graphName = '.react2ap/graph.json';
export const typesName = '.react2ap/types.d.ts';

export interface CheckResult {
  problems: LocatedProblem[];
  warnings: string[];
}

export interface MadeGraph {
  result: CheckResult;
  /** The contents of `graph.json`. Missing when there are problems. */
  graph?: string;
  /** The lock file that goes with the graph. */
  lock?: Lock;
  /** The module that the screen starts with, from the project's folder. */
  entry?: string;
  /** The library with the project's own blocks. */
  library?: string;
  /** The files that the declaration is made from. Missing when it cannot be run. */
  files?: string[];
}

/** Makes the graph of a project and checks it. Writes it and its types when it is sound. Only reads the lock file. */
export async function makeGraph(root: string, sdkVersion: string): Promise<MadeGraph> {
  const read = await readProject(root);
  if ('problems' in read) return { result: { problems: read.problems, warnings: [] } };

  const { declaration, catalog, own, lock, files } = read.project;
  const compiled = compile(declaration, catalog, sdkVersion, lock);
  const result = { problems: locateProblems(compiled, read.project), warnings: compiled.warnings };
  if (result.problems.length > 0) return { result, files };

  const graph = serializeGraph(compiled.graph);
  mkdirSync(join(root, '.react2ap'), { recursive: true });
  writeFileSync(join(root, graphName), graph);
  writeFileSync(join(root, typesName), makeTypes(compiled.graph, own?.blocks));
  const entry = (declaration.ui?.entry ?? 'src/main.tsx').replace(/^\.?\//, '');
  return { result, graph, lock: compiled.lock, entry, files, ...(own && { library: own.library }) };
}

export const check = async (root: string, sdkVersion: string): Promise<CheckResult> =>
  (await makeGraph(root, sdkVersion)).result;
