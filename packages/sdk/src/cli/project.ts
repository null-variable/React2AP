import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ConfigError, configName, loadConfig, type LoadedConfig, type LocatedProblem, type Origin } from './config.ts';
import { findEngine, readCatalog } from './engine.ts';
import type { Catalog } from './graph/catalog.ts';
import type { CompileResult } from './graph/compile.ts';
import { parseLock, type Lock } from './graph/lock.ts';
import { buildOwnBlocks, type OwnBlocks } from './own-blocks.ts';

export const lockName = 'react2ap.lock.json';

export interface Project extends LoadedConfig {
  /** The blocks of the engine and those of the project. */
  catalog: Catalog;
  /** Missing when the project has no blocks of its own. */
  own: OwnBlocks | undefined;
  /** Missing before the first build. */
  lock: Lock | undefined;
}

/** Reads what a graph is made from. Without a project, the problems say why it cannot be used. */
export async function readProject(root: string): Promise<{ project: Project } | { problems: LocatedProblem[] }> {
  const engine = findEngine();
  const catalog = readCatalog(engine);
  let lock: Lock | undefined;
  const lockFile = join(root, lockName);
  if (existsSync(lockFile)) {
    const parsed = parseLock(readFileSync(lockFile, 'utf8'));
    if ('problem' in parsed) return { problems: [{ ...parsed.problem, file: lockName }] };
    lock = parsed.lock;
  }
  try {
    const config = await loadConfig(root);
    const own = await buildOwnBlocks(root, engine);
    if (own && 'problems' in own) return own;
    const blocks = { ...catalog.blocks, ...own?.blocks };
    return { project: { ...config, catalog: { ...catalog, blocks }, own, lock } };
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    return { problems: [{ code: 'E_CONFIG', path: '', message: error.message, ...error.origin }] };
  }
}

/** Adds the lines of the project's code that the problems of a graph come from. */
export function locateProblems({ problems, sources }: CompileResult, project: Project): LocatedProblem[] {
  const { declaration, origins } = project;
  const locate = (path: string): Partial<Origin> => {
    // From the problem outwards: graph.nodes[2].settings.db, graph.nodes[2].settings, graph.nodes[2].
    for (let place = path; place !== ''; place = place.replace(/(^|\.)[^.]*$/, '')) {
      const origin = origins.get(sources.get(place) ?? {});
      if (origin) return origin;
    }
    return origins.get(declaration) ?? { file: configName };
  };
  return problems.map((problem) => ({ ...problem, ...locate(problem.path) }));
}
