// Values and texts of parameters, by the same rules as in the engine.
import { R2APError, type ParamInfo, type Value } from '../../core/index.ts';
import { fixed } from '../../utils/fixed.ts';
import { clamp, formatHz } from '../../utils/index.ts';

type WithoutState<T> = T extends unknown ? Omit<T, 'value' | 'text'> : never;

/** A parameter in `graph.json`, as far as the screen learns about it. */
export type Parameter = WithoutState<ParamInfo>;

/** Halves go away from zero. */
const round = (value: number) => Math.sign(value) * Math.round(Math.abs(value));

/** The shortest number that stands for the same 32-bit float, which is what the engine sends. */
function toFloat(value: number): number {
  const float = Math.fround(value);
  for (let digits = 1; digits < 9; ++digits) {
    const short = Number(float.toPrecision(digits));
    if (Math.fround(short) === float) return short;
  }
  return Number(float.toPrecision(9));
}

/** Limits a value to what the parameter can have. Throws when it is of another type. */
export function constrain(parameter: Parameter, value: unknown): Value {
  switch (parameter.type) {
    case 'bool':
      if (typeof value === 'boolean') return value;
      break;
    case 'choice':
      if (typeof value === 'string' && parameter.options.includes(value)) return value;
      break;
    case 'int':
      if (Number.isFinite(value)) return clamp(round(value as number), parameter.min, parameter.max);
      break;
    case 'float': {
      if (!Number.isFinite(value)) break;
      const { min, max, step } = parameter;
      const stepped = step ? min + round(((value as number) - min) / step) * step : (value as number);
      return toFloat(clamp(stepped, min, max));
    }
  }
  throw new R2APError('E_UNKNOWN_PARAM', `The value does not fit parameter '${parameter.id}'`);
}

/** The value has to be constrained. */
export function toText(parameter: Parameter, value: Value): string {
  if (parameter.type === 'bool') return value ? 'On' : 'Off';
  if (parameter.type === 'choice') return value as string;
  const { unit } = parameter;
  if (parameter.type === 'int') return fixed(value as number, 0) + (unit ? ` ${unit}` : '');
  // The engine rounds the float, not the number that is written for it.
  const float = Math.fround(value as number);
  if (!unit) return fixed(float, 2);
  if (unit === 'Hz') return formatHz(float);
  return `${fixed(float, ['dB', '%', 'cents'].includes(unit) ? 1 : 2)} ${unit}`;
}

/** What a user typed, or undefined when it is not a value. */
export function fromText(parameter: Parameter, text: string): Value | undefined {
  const wanted = text.trim().toLowerCase();
  if (parameter.type === 'choice') return parameter.options.find((option) => option.toLowerCase() === wanted);
  if (parameter.type === 'bool') {
    if (['on', 'true', '1'].includes(wanted)) return true;
    return ['off', 'false', '0'].includes(wanted) ? false : undefined;
  }
  const [, digits, unit] = /^([-+.,\d]*)\s*(.*)$/s.exec(wanted)!;
  const number = digits!.replaceAll(',', '.');
  const factor = factorOf(unit!, parameter.unit ?? '');
  if (factor === undefined || !/^[-+]?(\d+\.?\d*|\.\d+)$/.test(number)) return undefined;
  return constrain(parameter, Number(number) * factor);
}

function factorOf(unit: string, wanted: string): number | undefined {
  if (unit === '' || unit === wanted.toLowerCase()) return 1;
  if (wanted === 'Hz' && (unit === 'khz' || unit === 'k')) return 1000;
  if (wanted === 'ms' && unit === 's') return 1000;
  if (wanted === 's' && unit === 'ms') return 0.001;
  return undefined;
}
