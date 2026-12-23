// The presets that come with a plugin. They are state files, saved by the plugin itself.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import type { Graph } from './graph/graph.ts';
import type { LocatedProblem } from './project.ts';

export const presetFolder = 'resources/presets';
const suffix = '.r2preset';
const headerSize = 32;

interface PresetContent {
  plugin: { id: string };
  parameters: Record<string, unknown>;
}

export interface CheckedPresets {
  names: string[];
  problems: LocatedProblem[];
  warnings: string[];
}

/** Finds the presets of a project and compares them with its graph. */
export function checkPresets(root: string, { plugin, parameters, migrations }: Graph): CheckedPresets {
  const folder = join(root, presetFolder);
  const names = existsSync(folder)
    ? readdirSync(folder)
        .filter((name) => name.endsWith(suffix))
        .sort()
    : [];
  const problems: LocatedProblem[] = [];
  const warnings: string[] = [];
  const known = new Set(parameters.map(({ id }) => id));
  // Those of earlier versions, which the engine renames or removes.
  for (const migration of migrations) {
    if ('rename' in migration) Object.keys(migration.rename).forEach((id) => known.add(id));
    if ('remove' in migration) migration.remove.forEach((id) => known.add(id));
  }
  for (const name of names) {
    const file = `${presetFolder}/${name}`;
    const content = readPreset(readFileSync(join(folder, name)));
    const fail = (message: string) => problems.push({ code: 'E_PRESET', path: '', message, file });
    if (!content) fail('The preset is damaged');
    else if (content.plugin.id !== plugin.id) fail(`The preset belongs to ${content.plugin.id}`);
    else {
      const unknown = Object.keys(content.parameters).filter((id) => !known.has(id));
      if (unknown.length > 0) warnings.push(`${file} has values of unknown parameters: ${unknown.join(', ')}`);
    }
  }
  return { names, problems, warnings };
}

function readPreset(bytes: Buffer): PresetContent | undefined {
  if (bytes.length < headerSize || bytes.toString('latin1', 0, 4) !== 'R2AP') return undefined;
  if (bytes.readBigUInt64LE(16) !== BigInt(bytes.length)) return undefined;
  if (bytes.readUInt32LE(24) !== crc32(bytes.subarray(headerSize))) return undefined;
  try {
    return JSON.parse(bytes.toString('utf8', headerSize, headerSize + bytes.readUInt32LE(8))) as PresetContent;
  } catch {
    return undefined;
  }
}
