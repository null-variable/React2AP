import type { Node, OwnBlockName, OwnBlockSettings, SettingInput } from '../core/index.ts';
import { markOrigin } from '../core/origin.ts';
import type { CommonOptions } from './block.ts';
import type { Beats, Mod, Setting } from './setting.ts';

type OwnSetting<S> = S extends { value: infer Value; accepts: infer Way }
  ? Setting<Value> | ('beats' extends Way ? Beats : never) | ('mod' extends Way ? Mod : never)
  : never;

export interface OwnBlockOptions<K extends OwnBlockName> extends CommonOptions {
  /** By the names in the C++ code. Those that are left out have their defaults. */
  settings?: { [S in keyof OwnBlockSettings<K>]?: OwnSetting<OwnBlockSettings<K>[S]> };
  /** Only for blocks that have a sidechain. */
  sidechain?: Node;
}

/** A block that the project has itself, in C++ files in its folder `blocks/`. */
export function ownBlock<K extends OwnBlockName>(name: K, options: OwnBlockOptions<K> = {}): Node {
  const { id, bypass, version, sidechain, settings = {} } = options;
  return markOrigin({
    kind: 'block',
    type: name,
    id,
    bypass,
    version,
    sidechain,
    settings: settings as Record<string, SettingInput | undefined>,
  });
}
