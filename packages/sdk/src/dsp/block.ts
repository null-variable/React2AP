import type { Node, SettingInput } from '../core/index.ts';
import { markOrigin } from '../core/origin.ts';
import type { Setting } from './setting.ts';

export interface CommonOptions {
  /** Names the node. Without it the id is numbered, and changes when blocks are added before it. */
  id?: string;
  /** Skips the block while keeping its latency. */
  bypass?: Setting<boolean>;
  /** The version of the block's sound, the newest by default. */
  version?: number;
}

interface NodeOptions extends CommonOptions {
  stream?: string;
  gainReduction?: string;
  sidechain?: Node;
}

type Group = Readonly<Record<string, SettingInput | undefined>>;

/**
 * Makes the node of a block. A list of bands becomes the settings band1Type, band1Gain and so on, a list of zones
 * the settings zone1Sample, zone1Root and so on, and a list of steps or notes the settings step1, step2 and so on.
 */
export function block(type: string, options: NodeOptions): Node {
  const { id, bypass, version, stream, gainReduction, sidechain, ...rest } = options;
  const { bands, zones, steps, notes, ...settings } = rest as Record<string, SettingInput | undefined> & {
    bands?: readonly Group[] | number | string;
    zones?: readonly Group[];
    steps?: readonly SettingInput[];
    notes?: readonly SettingInput[];
  };
  const addGroups = (prefix: string, groups: readonly Group[] | undefined) => {
    if (!groups) return;
    settings[`${prefix}s`] = groups.length;
    groups.forEach((group, index) => {
      for (const [name, value] of Object.entries(group))
        settings[`${prefix}${index + 1}${name.charAt(0).toUpperCase()}${name.slice(1)}`] = value;
    });
  };
  const addList = (prefix: string, values: readonly SettingInput[] | undefined) => {
    if (!values) return;
    settings[`${prefix}s`] = values.length;
    values.forEach((value, index) => {
      settings[`${prefix}${index + 1}`] = value;
    });
  };
  // The vocoder's bands are a plain number.
  if (typeof bands === 'object') addGroups('band', bands);
  else if (bands !== undefined) settings['bands'] = bands;
  addGroups('zone', zones);
  addList('step', steps);
  addList('note', notes);
  return markOrigin({
    kind: 'block',
    type,
    id,
    bypass,
    version,
    stream: stream ?? gainReduction,
    sidechain,
    settings,
  });
}
