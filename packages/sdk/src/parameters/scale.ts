// The same calculations as in parameter_text.cpp and parameters.cpp of the engine. Bools count as 0 and 1, choices
// as the index of their option.
import { R2APError, type ParamInfo, type Value } from '../core/index.ts';

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** Halves go away from zero, as in C++. */
const round = (value: number) => Math.sign(value) * Math.round(Math.abs(value));

/** The range of the number that stands for the value. */
export function rangeOf(info: ParamInfo): [min: number, max: number] {
  if (info.type === 'bool') return [0, 1];
  if (info.type === 'choice') return [0, info.options.length - 1];
  return [info.min, info.max];
}

/** The distance between two values, or 0 when there are no steps. */
export const stepOf = (info: ParamInfo) => (info.type === 'float' ? (info.step ?? 0) : 1);

const scaleOf = (info: ParamInfo) => (info.type === 'float' ? info.scale : { kind: 'linear' as const });

/** The power that puts the center of a skew scale at 0.5. */
const skewPower = (center: number, min: number, max: number) => Math.log(0.5) / Math.log((center - min) / (max - min));

export function numberToNormalized(info: ParamInfo, number: number): number {
  const [min, max] = rangeOf(info);
  const scale = scaleOf(info);
  const value = clamp(number, min, max);
  if (scale.kind === 'log') return clamp(Math.log(value / min) / Math.log(max / min), 0, 1);
  const share = (value - min) / (max - min);
  return clamp(scale.kind === 'skew' ? share ** skewPower(scale.center, min, max) : share, 0, 1);
}

export function numberFromNormalized(info: ParamInfo, normalized: number): number {
  const [min, max] = rangeOf(info);
  const scale = scaleOf(info);
  const share = clamp(normalized, 0, 1);
  if (share === 0) return min;
  if (share === 1) return max;
  if (scale.kind === 'log') return min * (max / min) ** share;
  return min + (max - min) * (scale.kind === 'skew' ? share ** (1 / skewPower(scale.center, min, max)) : share);
}

export function valueToNumber(info: ParamInfo, value: Value): number {
  return info.type === 'choice' ? info.options.indexOf(value as string) : Number(value);
}

/** Limits a number to the range and the steps of the parameter. */
export function numberToValue(info: ParamInfo, number: number): Value {
  const [min, max] = rangeOf(info);
  if (info.type === 'bool') return number >= 0.5;
  if (info.type === 'choice') return info.options[clamp(round(number), min, max)]!;
  if (info.type === 'int') return clamp(round(number), min, max);
  return clamp(info.step ? min + round((number - min) / info.step) * info.step : number, min, max);
}

/** Limits a value like the engine does, and refuses what the engine would refuse. */
export function constrain(info: ParamInfo, value: Value): Value {
  const isValid =
    info.type === 'bool'
      ? typeof value === 'boolean'
      : info.type === 'choice'
        ? info.options.includes(value as string)
        : Number.isFinite(value);
  if (!isValid) throw new R2APError('E_BAD_ARGS', `Parameter '${info.id}' cannot be ${JSON.stringify(value)}`);
  return numberToValue(info, valueToNumber(info, value));
}
