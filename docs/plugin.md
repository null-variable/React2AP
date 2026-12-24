# Plugin

`plugin.config.ts` describes the whole plugin: its name, its parameters, its sound and the size of its screen.

```ts
import { definePlugin } from '@react2ap/sdk';
import { chain, gain } from '@react2ap/sdk/dsp';
import { parameter } from '@react2ap/sdk/parameters';

export default definePlugin({
  id: 'com.example.my-plugin',
  name: 'My Plugin',
  vendor: 'Example',
  vendorCode: 'Exam',
  version: '1.0.0',
  kind: 'effect',

  parameters: {
    output: parameter({ defaultValue: 0, min: -24, max: 12, unit: 'dB' }),
  },

  processor: chain(gain({ id: 'volume', db: 'output' })),

  ui: { width: 420, height: 260 },
});
```

| Field | Meaning |
| --- | --- |
| `id` | a reverse domain name in lowercase, such as `com.example.my-plugin` |
| `name`, `vendor` | what hosts show |
| `vendorCode` | 4 ASCII characters with at least one uppercase letter, the same for all your plugins |
| `pluginCode` | 4 ASCII characters; made from the id when left out |
| `version` | a semver version such as `1.0.0` |
| `kind` | `effect`, `instrument` or `midi` |
| `buses` | the inputs and outputs, see [Buses](#buses) |
| `parameters` | what hosts can automate, see [Parameters](#parameters) |
| `processor` | the blocks that make the sound, see [Sound](sound.md) |
| `resources` | files such as impulse responses and samples, see [Resources](#resources) |
| `migrations` | how to read what earlier versions saved, see [New versions](#new-versions) |
| `ui` | the screen, see [Screen settings](#screen-settings); without it the plugin has no screen of its own |

Hosts recognize a plugin by its id and codes. Do not change them after a release.

## Parameters

The functions come from `@react2ap/sdk/parameters`. The key of a parameter is its id. It starts with a lowercase letter
and has at most 64 letters, digits and underscores.

```ts
parameters: {
  cutoff: parameter({ defaultValue: 1000, min: 20, max: 20000, unit: 'Hz' }),
  voices: int({ defaultValue: 8, min: 1, max: 16 }),
  sync: bool({ defaultValue: false }),
  shape: choice({ options: ['sine', 'saw', 'square'], defaultValue: 'saw' }),
},
```

| Function | Value |
| --- | --- |
| `parameter` | a continuous number |
| `int` | a whole number |
| `bool` | `true` or `false` |
| `choice` | one of `options` |

| Option | For | Meaning | Default |
| --- | --- | --- | --- |
| `defaultValue` | all | the value of a new plugin | |
| `min`, `max` | numbers | the range | |
| `unit` | numbers | `Hz`, `dB`, `ms`, `s`, `%`, `semitones`, `cents`, `ratio`, `samples` or `bpm` | none |
| `scale` | `parameter` | `linear`, `log`, or `{ center }` with the value in the middle of the control | `log` for Hz, otherwise `linear` |
| `step` | `parameter` | the distance between values | none |
| `smoothing` | `parameter` | milliseconds that a change takes, so that it does not click | `20` |
| `name` | all | what hosts show | made from the id: `lowCut` becomes `Low Cut` |
| `group` | all | the group that hosts show it in | none |
| `automatable` | all | whether hosts can automate it | `true` |

Every effect also gets a bypass, so the id `bypass` is taken.

## Buses

Without `buses`, a plugin has the usual ones for its kind:

| Kind | Inputs | Outputs |
| --- | --- | --- |
| `effect` | stereo audio | stereo audio |
| `instrument` | MIDI | stereo audio |
| `midi` | MIDI | MIDI |

A declared list replaces all of them. This is an instrument with an output of its own for the kick:

```ts
buses: [
  { id: 'midi', direction: 'in', kind: 'midi' },
  { id: 'main', direction: 'out', kind: 'audio' },
  { id: 'kick', direction: 'out', kind: 'audio', channels: 1 },
],
```

`channels` is 1 or 2, and 2 when left out. The first audio bus of each direction is the main one, unless another has
`main: true`. [Sound](sound.md) shows how to use the others with `sidechain()` and `output(bus)`.

## Resources

Put the files below `resources/` and declare them. Blocks use them with `resource(id)`.

```ts
resources: {
  hall: { kind: 'impulse', default: 'hall.wav' },
},
```

| Option | Meaning | Default |
| --- | --- | --- |
| `kind` | `impulse`, `sample` or `wavetable` | |
| `default` | the path below `resources/` | none |
| `userSelectable` | whether the user can choose another file | `true` |

## Presets

Files in `resources/presets/` that end in `.r2preset` come with the plugin. Save a preset in the running plugin, for
example with `usePreset` of [Screen](screen.md), and copy its file there. The plugin saves presets in
`~/Library/Audio/Presets/<vendor>/<name>` on macOS, in `Documents\<vendor>\<name>\Presets` on Windows and in
`~/.local/share/<vendor>/<name>/presets` on Linux.
`react2ap build` refuses damaged presets and those of other plugins, and warns of values for unknown parameters.

## Screen settings

| Option | Meaning | Default |
| --- | --- | --- |
| `width`, `height` | the size of the window in pixels | |
| `resizable` | whether the user can change the size | `true` |
| `aspectRatio` | width divided by height, kept while the size changes | none |
| `entry` | the module that starts the screen | `src/main.tsx` |

The module draws into the element with the id `root`. Add an `index.html` to the project to use a page of your own.

## New versions

The first `react2ap build` that succeeds writes `react2ap.lock.json`. It holds what the projects of your users depend
on: the ids for hosts, a number for each parameter and the version of each block. Commit it, and do not edit it.

New versions of the SDK can bring new versions of blocks that sound different. A plugin keeps the locked ones until you
run `react2ap upgrade-blocks`.

New parameters need nothing else. When a parameter gets another id or range or goes away, `migrations` tells how to read
what older versions of the plugin saved:

```ts
version: '2.0.0',
migrations: [
  { before: '2.0.0', rename: { tone: 'cutoff' } },
  { before: '2.0.0', map: { mix: { from: [0, 1], to: [0, 100] } } },
  { before: '2.0.0', remove: ['vintage'] },
  { before: '2.0.0', set: { quality: 'low' } },
],
```

Each rule has a `before` and one change. The rules apply in order to everything saved by a version below `before`.

| Rule | What it does |
| --- | --- |
| `rename` | moves the value to a new id; automation in the projects of users keeps working |
| `map` | converts a number from one range to another and limits it to the new one |
| `remove` | drops the value |
| `set` | gives a value to a parameter that has none yet, for when the default of a new parameter would change the old sound |

A parameter that is in the lock file but not in the declaration needs `rename` or `remove`, otherwise the check fails
with `E_LOCK`. Keep the rules of earlier versions, because users may skip some.
