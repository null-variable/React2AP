# @react2ap/sdk

Build audio plugins from TypeScript declarations and web screens. The easiest way to start is a template:

```sh
npm create react2ap my-plugin
```

| Import | Contents |
| --- | --- |
| `@react2ap/sdk` | `definePlugin` and the connection to the engine |
| `@react2ap/sdk/parameters` | parameters |
| `@react2ap/sdk/dsp` | the audio and MIDI blocks |
| `@react2ap/sdk/host` | the host: its name, transport and MIDI |
| `@react2ap/sdk/state` | state, presets, chosen files and the size of the window |
| `@react2ap/sdk/utils` | functions for values and drawing |
| `@react2ap/sdk/react` | React hooks, for React 18 or later |
| `@react2ap/sdk/test` | tests of sound and screens |

The `react2ap` command has `dev`, `build`, `check`, `test`, `upgrade-blocks` and `info`. `react2ap --help` describes them.

It needs Node 20.19 or later, 22.12 or later, or bun 1.1 or later. The engine for macOS, Windows x64 or Linux x64 is installed along with it, so do not leave out optional dependencies.

The [documentation](https://github.com/null-variable/React2AP#documentation) and examples are in the repository.
