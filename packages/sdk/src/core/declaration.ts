import type { Node } from './node.ts';
import { markOrigin } from './origin.ts';

export type Unit = 'Hz' | 'dB' | 'ms' | 's' | '%' | 'semitones' | 'cents' | 'ratio' | 'samples' | 'bpm';

/** `center` is the value in the middle of the control. */
export type Scale = 'linear' | 'log' | { center: number };

interface ParameterOptions {
  /** Shown by the host. Made from the id when left out. */
  name?: string;
  group?: string;
  automatable?: boolean;
}

export interface FloatOptions extends ParameterOptions {
  min: number;
  max: number;
  defaultValue: number;
  unit?: Unit;
  /** `log` for Hz, otherwise `linear`. */
  scale?: Scale;
  step?: number;
  /** In milliseconds, 20 by default. */
  smoothing?: number;
}

export interface IntOptions extends ParameterOptions {
  min: number;
  max: number;
  defaultValue: number;
  unit?: Unit;
}

export interface BoolOptions extends ParameterOptions {
  defaultValue: boolean;
}

export interface ChoiceOptions<O extends readonly string[]> extends ParameterOptions {
  options: O;
  defaultValue: O[number];
}

export type FloatParam = { readonly type: 'float' } & Readonly<FloatOptions>;
export type IntParam = { readonly type: 'int' } & Readonly<IntOptions>;
export type BoolParam = { readonly type: 'bool' } & Readonly<BoolOptions>;
export type ChoiceParam<O extends readonly string[] = readonly string[]> = { readonly type: 'choice' } & Readonly<
  ChoiceOptions<O>
>;

export type ParameterDeclaration = FloatParam | IntParam | BoolParam | ChoiceParam;
export type ParameterMap = Readonly<Record<string, ParameterDeclaration>>;

export interface BusDeclaration {
  id: string;
  direction: 'in' | 'out';
  kind: 'audio' | 'midi';
  /** Audio buses only, 2 by default. */
  channels?: 1 | 2;
  main?: boolean;
}

export interface ResourceDeclaration {
  kind: 'impulse' | 'sample' | 'wavetable';
  /** A path below `resources/`. */
  default?: string | null;
  /** True by default. */
  userSelectable?: boolean;
}

export type Migration =
  | { before: string; rename: Record<string, string> }
  | { before: string; map: Record<string, { from: [number, number]; to: [number, number] }> }
  | { before: string; remove: string[] }
  | { before: string; set: Record<string, number | boolean | string> };

export interface UiDeclaration {
  entry?: string;
  width: number;
  height: number;
  /** True by default. */
  resizable?: boolean;
  /** Width divided by height. */
  aspectRatio?: number | null;
}

export interface PluginDeclaration<P extends ParameterMap = ParameterMap> {
  /** A reverse domain name. Changing it after a release makes a different plugin. */
  id: string;
  name: string;
  vendor: string;
  /** 4 characters with at least one uppercase letter. */
  vendorCode: string;
  /** 4 characters. Made from the id when left out. */
  pluginCode?: string;
  /** A semver version. */
  version: string;
  kind: 'effect' | 'instrument' | 'midi';
  buses?: BusDeclaration[];
  parameters: P;
  processor: Node;
  resources?: Record<string, ResourceDeclaration>;
  migrations?: Migration[];
  ui?: UiDeclaration;
}

/** Returns the declaration unchanged. It exists for type inference. */
export function definePlugin<const P extends ParameterMap>(declaration: PluginDeclaration<P>): PluginDeclaration<P> {
  return markOrigin(declaration);
}
