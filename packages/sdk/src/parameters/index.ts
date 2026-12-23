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
import { markOrigin } from '../core/origin.ts';

/** A continuous number. */
export function parameter(options: FloatOptions): FloatParam {
  return markOrigin({ ...options, type: 'float' });
}

/** A whole number. */
export function int(options: IntOptions): IntParam {
  return markOrigin({ ...options, type: 'int' });
}

export function bool(options: BoolOptions): BoolParam {
  return markOrigin({ ...options, type: 'bool' });
}

/** One of several named options. */
export function choice<const O extends readonly string[]>(options: ChoiceOptions<O>): ChoiceParam<O> {
  return markOrigin({ ...options, type: 'choice' });
}
