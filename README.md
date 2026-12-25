# React2AP

Build audio plugins from TypeScript declarations and web screens. You declare the sound as a chain of ready-made blocks, draw the screen with React, and get VST3, CLAP and Audio Unit plugins. No C++ compiler is needed, unless you write [your own blocks](docs/own-blocks.md).

```ts
import { definePlugin } from '@react2ap/sdk';
import { chain, filter, gain } from '@react2ap/sdk/dsp';
import { parameter } from '@react2ap/sdk/parameters';

export default definePlugin({
  id: 'com.example.my-plugin',
  name: 'My Plugin',
  vendor: 'Example',
  vendorCode: 'Exam',
  version: '1.0.0',
  kind: 'effect',

  parameters: {
    frequency: parameter({ defaultValue: 1000, min: 20, max: 20000, unit: 'Hz' }),
    output: parameter({ defaultValue: 0, min: -24, max: 12, unit: 'dB' }),
  },

  // A parameter's name in place of a value connects the two.
  processor: chain(
    filter({ id: 'lowpass', type: 'lowpass', frequency: 'frequency' }),
    gain({ id: 'volume', db: 'output' }),
  ),

  ui: { width: 420, height: 260 },
});
```

## Start a plugin

```sh
npm create react2ap my-plugin
cd my-plugin
npm install
npm run dev
```

With bun it is `bun create react2ap my-plugin`. The templates are `effect`, `instrument` and `midi`.

| Command | What it does |
| --- | --- |
| `npm run dev` | opens the plugin in a window and applies changes while you work |
| `npm test` | checks the plugin's sound |
| `npm run build` | makes the plugins in `dist/` |

## Documentation

| Page | Contents |
| --- | --- |
| [Plugin](docs/plugin.md) | the declaration: parameters, buses, resources, presets and new versions |
| [Sound](docs/sound.md) | connecting blocks, instruments and modulation |
| [Blocks](docs/blocks.md) | all blocks and their settings |
| [Your own blocks](docs/own-blocks.md) | blocks written in C++, for sounds that the others cannot make |
| [Screen](docs/screen.md) | React hooks and the functions behind them |
| [Testing](docs/testing.md) | tests of the sound and the screen |
| [Commands](docs/commands.md) | the `react2ap` command, signing and installers |

Two complete plugins are in `examples/`: a [shimmer delay](examples/shimmer-delay) and a [poly synth](examples/poly-synth).

## Requirements

- Node 20.19 or later, 22.12 or later, or bun 1.1 or later
- macOS for VST3, CLAP and Audio Units, or Windows x64 or Linux x64 for VST3 and CLAP

## Packages

| Package | Contents |
| --- | --- |
| [`@react2ap/sdk`](packages/sdk) | the declarations, the functions for screens and the `react2ap` command |
| [`create-react2ap`](packages/create-react2ap) | makes a new project |
| [`@react2ap/engine-darwin`](packages/engine-darwin) | the engine for macOS |
| [`@react2ap/engine-linux-x64`](packages/engine-linux-x64) | the engine for Linux |
| [`@react2ap/engine-win32-x64`](packages/engine-win32-x64) | the engine for Windows |

The source of the engine is in [React2AP-core](https://github.com/null-variable/React2AP-core).

## Work on this repository

Development uses bun. The checkout of React2AP-core has to be next to this one, with its runner built.

```sh
bun install
bun run check
bun run test
```

## License

[Apache-2.0](LICENSE)
