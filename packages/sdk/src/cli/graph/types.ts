import type { BlockSpec, SettingSpec } from './catalog.ts';
import type { Graph, Parameter } from './graph.ts';

/**
 * The text of the file that tells TypeScript the ids of a plugin. The graph has to be free of problems, because
 * its ids are written as they are. `blocks` are those that the project has itself.
 */
export function makeTypes({ parameters, streams, graph }: Graph, blocks: Record<string, BlockSpec> = {}): string {
  const block = (name: string, lines: string[]) =>
    lines.length === 0 ? [`    ${name}: {};`] : [`    ${name}: {`, ...lines.map((line) => `      ${line}`), '    };'];
  return [
    '// Made by react2ap from plugin.config.ts. Changes to this file are lost.',
    "declare module '@react2ap/sdk' {",
    '  interface Register {',
    ...block(
      'parameters',
      parameters.map((parameter) => `${parameter.id}: { type: '${parameter.type}'; value: ${valueType(parameter)} };`),
    ),
    ...block('streams', streams.map(({ id, kind }) => `${id}: '${kind}';`)),
    ...block('resources', graph.resources.map(({ id, kind }) => `${id}: '${kind}';`)),
    ...block('blocks', Object.entries(blocks).map(([name, { settings }]) => `${name}: { ${describeSettings(settings)} };`)),
    '  }',
    '}',
    '',
    '// Makes this file a module. Otherwise it would replace the types of the SDK instead of adding to them.',
    'export {};',
    '',
  ].join('\n');
}

const describeSettings = (settings: Record<string, SettingSpec>) =>
  Object.entries(settings)
    .map(([name, spec]) => `${name}: { value: ${settingType(spec)}; accepts: ${spec.accepts.map((way) => `'${way}'`).join(' | ')} };`)
    .join(' ');

function settingType({ kind, options = [] }: SettingSpec): string {
  if (kind === 'choice') return options.map((option) => JSON.stringify(option)).join(' | ');
  return kind === 'bool' ? 'boolean' : 'number';
}

function valueType(parameter: Parameter): string {
  switch (parameter.type) {
    case 'float':
    case 'int':
      return 'number';
    case 'bool':
      return 'boolean';
    case 'choice':
      return parameter.options.map((option) => JSON.stringify(option)).join(' | ');
  }
}
