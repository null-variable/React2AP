import type {
  BusDeclaration,
  Migration,
  PluginDeclaration,
  ResourceDeclaration,
  StreamKind,
  Unit,
} from '../../core/index.ts';

/** The contents of `graph.json`, which the engine runs. */
export interface Graph {
  irVersion: string;
  plugin: PluginInfo;
  buses: Bus[];
  parameters: Parameter[];
  graph: Scope & { resources: Resource[] };
  subgraphs: (Scope & { id: string })[];
  streams: Stream[];
  migrations: Migration[];
}

export interface PluginInfo {
  id: string;
  name: string;
  vendor: string;
  version: string;
  kind: PluginDeclaration['kind'];
  sdkVersion: string;
  formats: {
    clap: { id: string };
    vst3: { classId: string };
    au: { type: string; subtype: string; manufacturer: string };
  };
  ui: { width: number; height: number; resizable: boolean; aspectRatio: [number, number] | null } | null;
}

export interface Bus {
  id: string;
  direction: BusDeclaration['direction'];
  kind: BusDeclaration['kind'];
  /** Audio buses only. */
  channels?: number;
  main: boolean;
}

interface ParameterFields {
  id: string;
  hostId: number;
  name: string;
  group: string | null;
  automatable: boolean;
  flags: ('bypass' | 'latency')[];
}

export type ParameterScale = { kind: 'linear' } | { kind: 'log' } | { kind: 'skew'; center: number };

export type Parameter = ParameterFields &
  (
    | {
        type: 'float';
        unit: Unit | null;
        min: number;
        max: number;
        default: number;
        scale: ParameterScale;
        step: number | null;
        smoothingMs: number;
      }
    | { type: 'int'; unit: Unit | null; min: number; max: number; default: number }
    | { type: 'bool'; default: boolean }
    | { type: 'choice'; options: readonly string[]; default: string }
  );

/** From -1 to 1, as a share of the setting's range. */
export type ModAmount = number | { param: string };

export interface ModSource {
  source: string;
  amount: ModAmount;
}

export type SettingValue =
  | { const: number | boolean | string | readonly number[] }
  | { param: string }
  | { beats: string }
  | { resource: string }
  | { mod: string; amount: ModAmount; base: SettingValue }
  | { mod: ModSource[]; base: SettingValue };

export interface GraphNode {
  id: string;
  type: string;
  version: number;
  bypass: SettingValue | null;
  settings: Record<string, SettingValue>;
}

/** The modulation sources of a setting. */
export function modSources(setting: SettingValue): ModSource[] {
  if (!('mod' in setting)) return [];
  return 'amount' in setting ? [{ source: setting.mod, amount: setting.amount }] : setting.mod;
}

/** Both ends are written as `node:port`. */
export interface Edge {
  from: string;
  to: string;
}

export interface Scope {
  nodes: GraphNode[];
  edges: Edge[];
}

export interface Resource {
  id: string;
  kind: ResourceDeclaration['kind'];
  default: string | null;
  userSelectable: boolean;
}

export interface Stream {
  id: string;
  node: string;
  kind: StreamKind;
  /** Spectrum streams only. */
  size?: number;
}

/** Something wrong with a graph. `path` points into `graph.json`. */
export interface Problem {
  code: string;
  path: string;
  message: string;
}
