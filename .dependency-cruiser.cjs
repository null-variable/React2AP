// react -> parameters, dsp, host, state -> core -> utils. Feature modules do not import each other.
const source = '^packages/sdk/src';

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-cycles',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'utils-imports-nothing',
      severity: 'error',
      from: { path: `${source}/utils/` },
      to: { pathNot: `${source}/utils/` },
    },
    {
      name: 'core-imports-only-utils',
      severity: 'error',
      from: { path: `${source}/core/` },
      to: { pathNot: `${source}/(core|utils)/` },
    },
    {
      name: 'features-import-only-core-and-utils',
      severity: 'error',
      from: { path: `${source}/(parameters|dsp|host|state|test)/` },
      to: { pathNot: `${source}/($1|core|utils)/` },
    },
    {
      name: 'only-the-react-module-imports-react',
      severity: 'error',
      from: { path: source, pathNot: `${source}/react/` },
      to: { path: '(^|/)node_modules/react(-dom)?/|^react(-dom)?(/|$)' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'packages/sdk/tsconfig.json' },
  },
};
