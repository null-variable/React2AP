import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ConfigError, configName, loadConfig, type Origin } from './config.ts';
import { findEngine, readCatalog } from './engine.ts';
import { serializeGraph } from './graph/check.ts';
import { compile } from './graph/compile.ts';
import type { Problem } from './graph/graph.ts';
import { parseLock, type Lock } from './graph/lock.ts';
import { makeTypes } from './graph/types.ts';

export const lockName = 'react2ap.lock.json';
export const graphName = '.react2ap/graph.json';
export const typesName = '.react2ap/types.d.ts';

/** A problem with the line it comes from, when that is known. */
export type LocatedProblem = Problem & Partial<Origin>;

export interface CheckResult {
  problems: LocatedProblem[];
  warnings: string[];
}

/** Makes the graph of a project and checks it. Writes it and its types when it is sound. Only reads the lock file. */
export async function check(root: string, sdkVersion: string): Promise<CheckResult> {
  const catalog = readCatalog(findEngine());
  let lock: Lock | undefined;
  const lockFile = join(root, lockName);
  if (existsSync(lockFile)) {
    const parsed = parseLock(readFileSync(lockFile, 'utf8'));
    if ('problem' in parsed) return { problems: [{ ...parsed.problem, file: lockName }], warnings: [] };
    lock = parsed.lock;
  }

  let config;
  try {
    config = await loadConfig(root);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    return { problems: [{ code: 'E_CONFIG', path: '', message: error.message, ...error.origin }], warnings: [] };
  }

  const { declaration, origins } = config;
  const { graph, problems, warnings, sources } = compile(declaration, catalog, sdkVersion, lock);
  if (problems.length === 0) {
    mkdirSync(join(root, '.react2ap'), { recursive: true });
    writeFileSync(join(root, graphName), serializeGraph(graph));
    writeFileSync(join(root, typesName), makeTypes(graph));
  }
  const locate = (path: string): Partial<Origin> => {
    // From the problem outwards: graph.nodes[2].settings.db, graph.nodes[2].settings, graph.nodes[2].
    for (let place = path; place !== ''; place = place.replace(/(^|\.)[^.]*$/, '')) {
      const origin = origins.get(sources.get(place) ?? {});
      if (origin) return origin;
    }
    return origins.get(declaration) ?? { file: configName };
  };
  return { problems: problems.map((problem) => ({ ...problem, ...locate(problem.path) })), warnings };
}
