import type { Graph, Parameter } from './graph.ts';

/**
 * The text of the file that tells TypeScript the ids of a plugin. The graph has to be free of problems, because
 * its ids are written as they are.
 */
export function makeTypes({ parameters, streams, graph }: Graph): string {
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
    '  }',
    '}',
    '',
    '// Makes this file a module. Otherwise it would replace the types of the SDK instead of adding to them.',
    'export {};',
    '',
  ].join('\n');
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
