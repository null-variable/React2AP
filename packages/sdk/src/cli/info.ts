import { findEngine, readVersions, type Engine, type EngineVersions } from './engine.ts';

export interface Info {
  sdk: string;
  /** Null when there is none that can be used. `problem` says why. */
  engine: (Engine & { versions: EngineVersions }) | null;
  problem: string | null;
}

/** What a bug report needs. A missing engine is a part of the answer, not an error. */
export function readInfo(sdk: string): Info {
  try {
    const engine = findEngine();
    return { sdk, engine: { ...engine, versions: readVersions(engine) }, problem: null };
  } catch (error) {
    return { sdk, engine: null, problem: (error as Error).message };
  }
}

export function describeInfo({ sdk, engine, problem }: Info): string {
  const rows = engine
    ? [
        ['engine', engine.versions.engine],
        ['protocol', engine.versions.protocol],
        ['graph format', engine.versions.graph],
        ['engine from', engine.source],
        ['engine folder', engine.folder],
      ]
    : [['engine', `missing: ${problem}`]];
  return [['sdk', sdk], ...rows].map(([name, value]) => `${name!.padEnd(15)}${value}`).join('\n');
}
