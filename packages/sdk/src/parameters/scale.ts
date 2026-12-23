// The same calculations as in parameter_text.cpp and parameters.cpp of the engine. Bools count as 0 and 1, choices
// as the index of their option.
import { R2APError, type ParamInfo, type Value } from '../core/index.ts';
import { centerScale, centerUnscale, clamp, logScale, logUnscale } from '../utils/index.ts';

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

export function numberToNormalized(info: ParamInfo, number: number): number {
  const [min, max] = rangeOf(info);
  const scale = scaleOf(info);
  if (scale.kind === 'log') return logScale(number, min, max);
  if (scale.kind === 'skew') return centerScale(number, min, max, scale.center);
  return clamp((number - min) / (max - min), 0, 1);
}

export function numberFromNormalized(info: ParamInfo, normalized: number): number {
  const [min, max] = rangeOf(info);
  const scale = scaleOf(info);
  if (scale.kind === 'log') return logUnscale(normalized, min, max);
  if (scale.kind === 'skew') return centerUnscale(normalized, min, max, scale.center);
  const share = clamp(normalized, 0, 1);
  return share === 1 ? max : min + (max - min) * share;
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
