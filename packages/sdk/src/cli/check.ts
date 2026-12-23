import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { serializeGraph } from './graph/check.ts';
import { compile } from './graph/compile.ts';
import { makeTypes } from './graph/types.ts';
import { locateProblems, readProject, type LocatedProblem } from './project.ts';

export const graphName = '.react2ap/graph.json';
export const typesName = '.react2ap/types.d.ts';

export interface CheckResult {
  problems: LocatedProblem[];
  warnings: string[];
}

/** Makes the graph of a project and checks it. Writes it and its types when it is sound. Only reads the lock file. */
export async function check(root: string, sdkVersion: string): Promise<CheckResult> {
  const read = await readProject(root);
  if ('problems' in read) return { problems: read.problems, warnings: [] };

  const { declaration, catalog, lock } = read.project;
  const result = compile(declaration, catalog, sdkVersion, lock);
  if (result.problems.length === 0) {
    mkdirSync(join(root, '.react2ap'), { recursive: true });
    writeFileSync(join(root, graphName), serializeGraph(result.graph));
    writeFileSync(join(root, typesName), makeTypes(result.graph));
  }
  return { problems: locateProblems(result, read.project), warnings: result.warnings };
}
