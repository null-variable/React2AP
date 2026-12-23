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

type Band = Readonly<Record<string, SettingInput | undefined>>;

/**
 * Makes the node of a block. A list of bands becomes the settings band1Type, band1Gain and so on, a list of steps
 * the settings step1, step2 and so on.
 */
export function block(type: string, options: NodeOptions): Node {
  const { id, bypass, version, stream, gainReduction, sidechain, ...rest } = options;
  const { bands, steps, ...settings } = rest as Record<string, SettingInput | undefined> & {
    bands?: readonly Band[];
    steps?: readonly SettingInput[];
  };
  if (bands) {
    settings['bands'] = bands.length;
    bands.forEach((band, index) => {
      for (const [name, value] of Object.entries(band))
        settings[`band${index + 1}${name.charAt(0).toUpperCase()}${name.slice(1)}`] = value;
    });
  }
  if (steps) {
    settings['steps'] = steps.length;
    steps.forEach((step, index) => {
      settings[`step${index + 1}`] = step;
    });
  }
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
