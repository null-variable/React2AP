import type {
  BoolOptions,
  BoolParam,
  ChoiceOptions,
  ChoiceParam,
  FloatOptions,
  FloatParam,
  IntOptions,
  IntParam,
} from '../core/index.ts';

/** A continuous number. */
export function parameter(options: FloatOptions): FloatParam {
  return { ...options, type: 'float' };
}

/** A whole number. */
export function int(options: IntOptions): IntParam {
  return { ...options, type: 'int' };
}

export function bool(options: BoolOptions): BoolParam {
  return { ...options, type: 'bool' };
}

/** One of several named options. */
export function choice<const O extends readonly string[]>(options: ChoiceOptions<O>): ChoiceParam<O> {
  return { ...options, type: 'choice' };
}
