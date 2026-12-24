/** A setting that is not written as a plain value. */
export type Reference =
  | { readonly ref: 'param'; readonly id: string }
  | { readonly ref: 'beats'; readonly length: string }
  | { readonly ref: 'resource'; readonly id: string }
  | {
      readonly ref: 'mod';
      readonly base: SettingInput;
      readonly source: Node;
      /** A share of the setting's range, or the id of the parameter that holds it. */
      readonly amount: number | string;
    };

/** A plain string is a parameter id, unless the setting has an option of that name. */
export type SettingInput = number | boolean | string | readonly number[] | Reference;

export type SettingInputs = Readonly<Record<string, SettingInput | undefined>>;

interface BlockFields {
  /** The name of the block in the engine's catalog. */
  readonly type: string;
  readonly id?: string | undefined;
  readonly settings: SettingInputs;
}

/** One block of the engine. */
export interface BlockNode extends BlockFields {
  readonly kind: 'block';
  readonly bypass?: SettingInput | undefined;
  readonly version?: number | undefined;
  /** The id under which the screen receives the block's data. */
  readonly stream?: string | undefined;
  /** What feeds the block's sidechain port. */
  readonly sidechain?: Node | undefined;
}

/** Nodes one after another, or side by side with their outputs added. */
export interface GroupNode {
  readonly kind: 'chain' | 'parallel';
  readonly nodes: readonly Node[];
}

/** A block that joins or feeds several branches: mix, crossover or select. */
export interface BranchNode extends BlockFields {
  readonly kind: 'branches';
  readonly type: 'mix' | 'crossover' | 'select';
  readonly branches: readonly Node[];
}

/** A block that runs its content as a subgraph. */
export interface NestedNode extends BlockFields {
  readonly kind: 'nested';
  readonly type: 'feedback' | 'oversample' | 'voices';
  readonly inner: Node;
  /** Modulation sources that all voices have in common. Only for voices. */
  readonly shared?: readonly Node[] | undefined;
}

/** The signal of the sidechain input bus. */
export interface SidechainNode {
  readonly kind: 'sidechain';
}

/** Sends its input to an output bus, and nothing to the next node. */
export interface OutputNode {
  readonly kind: 'output';
  readonly bus: string;
}

/** A piece of the processing graph, made by the functions of `@react2ap/sdk/dsp`. */
export type Node = BlockNode | GroupNode | BranchNode | NestedNode | SidechainNode | OutputNode;
