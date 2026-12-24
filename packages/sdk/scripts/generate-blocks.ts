// Writes src/dsp/blocks.generated.ts from the engine's block catalog. With --check it only compares.
import { readFileSync, writeFileSync } from 'node:fs';
import {
  type BlockSpec,
  type Catalog,
  type SettingSpec,
  isAnalysisBlock,
  isDynamicsBlock,
  streamKind,
} from '../src/cli/graph/catalog.ts';
import { readContract } from './contracts.ts';

// The connection functions and the compiler make these.
const structural = new Set(['busIn', 'busOut', 'mix', 'crossover', 'select', 'oversample', 'feedback', 'voices']);

const target = new URL('../src/dsp/blocks.generated.ts', import.meta.url);

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const uncapitalize = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

function valueType(spec: SettingSpec): string {
  switch (spec.kind) {
    case 'float':
    case 'int':
      return 'number';
    case 'bool':
      return 'boolean';
    case 'choice': {
      const options = spec.options ?? [];
      // Options such as an FFT size can be written as numbers too.
      const numbers = options.filter((option) => String(Number(option)) === option);
      return [...options.map((option) => `'${option}'`), ...numbers].join(' | ');
    }
    case 'table':
      return 'readonly number[]';
    case 'resource':
      return 'ResourceRef';
    case 'string':
      return 'string';
  }
}

function settingType(spec: SettingSpec): string {
  const value = valueType(spec);
  if (!spec.accepts.includes('param')) return value;
  const beats = spec.accepts.includes('beats') ? ' | Beats' : '';
  return `Setting<${value}>${beats}${spec.accepts.includes('mod') ? ' | Mod' : ''}`;
}

function describe(spec: SettingSpec): string {
  const parts: string[] = [];
  const unit = spec.unit ? ` ${spec.unit}` : '';
  if (spec.min !== undefined && spec.max !== undefined) parts.push(`${spec.min} to ${spec.max}${unit}`);
  if (spec.default !== undefined && spec.default !== null) parts.push(`default ${JSON.stringify(spec.default)}`);
  if (spec.latency) parts.push('changes the latency');
  return parts.length > 0 ? `  /** ${capitalize(parts.join(', '))}. */\n` : '';
}

function field(name: string, spec: SettingSpec): string {
  return `${describe(spec)}  ${name}${spec.default === undefined ? '' : '?'}: ${settingType(spec)};\n`;
}

function writeBlock(name: string, block: BlockSpec): string {
  const title = capitalize(name);
  const settings = Object.entries(block.settings);
  let text = '';
  let fields = '';

  if (block.countSetting === 'steps' || block.countSetting === 'notes') {
    const list = block.countSetting;
    const [count, item] = [block.settings[list]!, block.settings[`${list.slice(0, -1)}1`]!];
    fields += `  /** ${count.min} to ${count.max} ${list}, each ${item.min} to ${item.max} ${item.unit}. */\n`;
    fields += `  ${list}?: readonly (${settingType(item)})[];\n`;
  } else if (block.countSetting) {
    const groups = block.countSetting;
    if (groups !== 'bands' && groups !== 'zones') throw new Error(`${name}: ${groups} cannot be numbered`);
    const group = groups.slice(0, -1);
    text += `export interface ${title}${capitalize(group)} {\n`;
    for (const [setting, spec] of settings)
      if (setting.startsWith(`${group}1`) && spec.minCount === 1)
        text += field(uncapitalize(setting.slice(group.length + 1)), spec);
    text += '}\n\n';
    const { min, max } = block.settings[groups]!;
    fields += `  /** ${min} to ${max} ${groups}. */\n  ${groups}?: readonly ${title}${capitalize(group)}[];\n`;
  }
  for (const [setting, spec] of settings)
    if (setting !== block.countSetting && spec.minCount === undefined) fields += field(setting, spec);
  if (block.ports['sidechain']) {
    const use = name === 'vocoder' ? 'The carrier. White noise without it.' : 'Heard by the detector instead of the input.';
    fields += `  /** ${use} */\n  sidechain?: Node;\n`;
  }
  if (isAnalysisBlock(name))
    fields += '  /** The id under which the screen receives the data. The id of the node by default. */\n  stream?: string;\n';
  if (streamKind(name, block) === 'modValue')
    fields += '  /** The id under which the screen receives the value. Without it nothing is sent. */\n  stream?: string;\n';
  if (isDynamicsBlock(name))
    fields += '  /** The id under which the screen receives the gain reduction. */\n  gainReduction?: string;\n';

  const isRequired = settings.some(([, spec]) => spec.default === undefined);
  text += `export interface ${title}Options extends CommonOptions {\n${fields}}\n\n`;
  text += `export function ${name}(options: ${title}Options${isRequired ? '' : ' = {}'}): Node {\n`;
  return `${text}  return block('${name}', options);\n}\n`;
}

const catalog = readContract('blocks.json') as Catalog;
const blocks = Object.entries(catalog.blocks).filter(([name]) => !structural.has(name));
const output = `// Generated from the engine's block catalog by scripts/generate-blocks.ts. Do not edit.
import type { Node } from '../core/index.ts';
import { type CommonOptions, block } from './block.ts';
import type { Beats, Mod, ResourceRef, Setting } from './setting.ts';

${blocks.map(([name, spec]) => writeBlock(name, spec)).join('\n')}`;

if (!process.argv.includes('--check')) {
  writeFileSync(target, output);
} else if (readFileSync(target, 'utf8') !== output) {
  console.error('src/dsp/blocks.generated.ts does not match the block catalog. Run "bun run generate".');
  process.exit(1);
}
