# Screen

The screen of a plugin is a web page. It talks to the engine through the functions below. With React, use the hooks of
`@react2ap/sdk/react`. Every hook has a plain function behind it, for screens made without React.

```tsx
import { useParameter } from '@react2ap/sdk/react';

function Volume() {
  const [, , { normalized, setNormalized, text }] = useParameter('output');
  return (
    <label>
      <input
        type="range"
        min={0}
        max={1}
        step="any"
        value={normalized}
        onChange={(event) => setNormalized(event.target.valueAsNumber)}
      />
      {text}
    </label>
  );
}
```

The ids of parameters, streams and resources are checked by TypeScript. `react2ap check` writes their types to
`.react2ap/types.d.ts`.

## Hooks

From `@react2ap/sdk/react`. React 18 or later is needed.

`useHostInfo`, `usePluginState` and `useResource` suspend until the engine answers, so put a `<Suspense>` around the
components that use them.

### `useParameter(id)`

Returns `[value, setValue, info]`, like `useState`. The value has the unit of the parameter, and is the option for a
`choice`.

| `info` | Meaning |
| --- | --- |
| `text` | the value as the engine and the host show it |
| `normalized`, `setNormalized(position)` | the position from 0 to 1 along the scale of the parameter |
| `min`, `max` | the range; for a `bool` or a `choice`, the one of the index |
| `defaultValue`, `reset()` | the default, and the way back to it |
| `unit` | the unit or `null` |
| `options` | the options of a `choice`, otherwise empty |

### `useParameterDrag(id, options)`

Makes a control out of any element. Spread `bind` onto it:

```tsx
function Knob({ id }: { id: ParamId }) {
  const { normalized, bind } = useParameterDrag(id);
  return <div {...bind} className="knob" style={{ ...bind.style, rotate: `${normalized * 270 - 135}deg` }} />;
}
```

`bind` holds the handlers for the pointer, the wheel and the keyboard, and the attributes for screen readers. Its
`style` keeps the page from scrolling during a drag, so keep it when you add your own. The hook also returns `value`
and `dragging`.

| Option | Values | Default |
| --- | --- | --- |
| `direction` | `vertical`, `horizontal`, `both`; up and right increase the value | `vertical` |
| `sensitivity` | pixels from one end to the other | `200` |
| `fineModifier` | `shift`, `alt`, `meta` or `null`; the key for movements 10 times finer | `shift` |
| `resetOnDoubleClick` | `true`, `false` | `true` |
| `wheel` | `true`, `false` | `true` |

### `useSpectrum`, `useMeter`, `useWaveform`, `useCorrelation`

Take the id of a block that sends data and a function that draws it. The function gets the data and the milliseconds
since its last call. It runs for each frame of data, and the component does not render again.

```tsx
useSpectrum('spectrum', (levels, dt) => draw(levels, dt));
```

| Hook | Data |
| --- | --- |
| `useSpectrum` | a `Float32Array` with the level of each frequency bin in dB, evenly spaced from 0 Hz |
| `useMeter` | depends on the block: `{ peak, rms }` in dB for each channel, `{ momentary, shortTerm, integrated }` in LUFS, or `{ reduction }` in dB for each channel |
| `useWaveform` | one `Float32Array` of samples for each channel |
| `useCorrelation` | `{ value, points }`: the correlation from -1 to 1, and x and y in turn for a goniometer |

The next frame overwrites the `Float32Array`s. Copy them to keep them.

### `useTransport(options)`

Returns `playing`, `recording`, `bpm`, `timeSignature`, `loop`, `beats` and `seconds`. What the host does not tell is
`null`. The component renders when the host starts, stops or changes; with `{ position: true }` it renders for every
frame.

### `useMidi(listener)`

Calls the listener with the MIDI that reaches the plugin, and returns `{ send }`, which plays notes as if they came from
the host. An event is `[time, status, data1, data2]` with the time in seconds.

```tsx
const { send } = useMidi((events) => console.log(events));
send([[0, 0x90, 60, 100]]); // Middle C on
```

### `useHostInfo()`

Returns `name`, `version`, `format`, `os`, `offline`, `sampleRate` and `latency` (in samples). The last two are `null`
before the host starts the audio.

### `usePreset()`

Returns `presets`, `current`, `load(id)`, `save(name)` and `remove(id)`. `current` is the preset that this screen loaded
or saved last, also after changes to the parameters. `save` replaces a preset of the user with the same name.

### `usePluginState(key, initial)`

Like `useState`, for a value that is saved with the project, such as the open tab. The value has to be JSON. All keys
together can take 256 KB.

### `useResource(id)`

Returns `[status, { choose, reset }]`. `choose()` opens the file dialog and gives `null` when the user cancels.
`reset()` goes back to the file that came with the plugin. `status.status` is `empty`, `loading`, `ready`, `missing` or
`failed`, and `status.name` is the name of the file. The screen never learns its path.

## Functions

Functions that start with `subscribe` return a function that stops the listening.

### `@react2ap/sdk/parameters`

| Function | What it does |
| --- | --- |
| `getParameter(id)` | returns `value`, `text`, `normalized`, `info` and `editing` |
| `setParameter(id, value)` | changes the value, limited to the range |
| `setParameterNormalized(id, position)` | the same with a position from 0 to 1 |
| `beginEdit(id)`, `endEdit(id)` | tell the host that the user takes and releases the control |
| `subscribeParameter(id, listener)` | calls the listener after every change, whoever made it |
| `formatValue(id, value)` | promises the text of a value |
| `parseValue(id, text)` | promises the value of a text that the user typed |
| `toNormalized(id, value)`, `fromNormalized(id, position)` | convert between values and positions |

Hosts record automation between `beginEdit` and `endEdit`. Without them, the first change opens an edit that ends 300 ms
after the last one. `useParameterDrag` calls them for you.

### `@react2ap/sdk/dsp`

`subscribeSpectrum`, `subscribeMeter`, `subscribeWaveform` and `subscribeCorrelation` take an id and a listener, and give
the same data as the hooks.

### `@react2ap/sdk/host`

| Function | What it does |
| --- | --- |
| `getHostInfo()` | the same as `useHostInfo`; throws `E_DISCONNECTED` before the connection |
| `getTransport()` | the newest state; everything is `null` until the engine answers the first call |
| `subscribeTransport(listener, { position })` | the same as `useTransport` |
| `subscribeMidi(listener)`, `sendMidi(events)` | the same as `useMidi` |

### `@react2ap/sdk/state`

| Function | What it does |
| --- | --- |
| `listPresets()`, `loadPreset(id)`, `savePreset(name)`, `deletePreset(id)` | the presets of the plugin and of the user |
| `getResource(id)`, `chooseResource(id)`, `resetResource(id)`, `subscribeResource(id, listener)` | the files |
| `getUiState()`, `setUiState(data)` | the whole state of the screen that is saved with the project |
| `resizeWindow(width, height)` | asks the host for another size and promises the size that the window got |

### `@react2ap/sdk/utils`

Plain calculations, which also work outside of a plugin.

| Function | What it does |
| --- | --- |
| `clamp(value, min, max)` | limits a value |
| `dbToGain(db)`, `gainToDb(gain, floor = -200)` | convert levels |
| `hzToNote(hz, a4 = 440)`, `noteToHz(note, a4 = 440)`, `noteName(note)` | convert MIDI notes; 60 is `C4` |
| `logScale(value, min, max)`, `logUnscale(position, min, max)` | convert to a position from 0 to 1 on a logarithmic scale and back |
| `centerScale(value, min, max, center)`, `centerUnscale(position, min, max, center)` | the same for a scale with `center` in the middle |
| `peakHold(state, value, dt, { holdMs = 1000, decayDbPerS = 20 })` | holds the highest level and then lets it fall; `state` starts as `{ value: -200, heldMs: 0 }` |
| `ballistics(state, value, dt, { attackMs, releaseMs })` | follows a value like the needle of a meter; `state` starts as `{ value: -200 }` |
| `smoothSpectrum(out, bins, { octaves })` | writes the levels averaged over a part of an octave to another array |
| `binToHz(index, fftSize, sampleRate)`, `hzToBin(hz, fftSize, sampleRate)` | convert the bins of a spectrum |
| `formatHz(hz)`, `formatDb(db)`, `formatMs(ms)` | write `1.00 kHz`, `-6.0 dB` and `20.00 ms` |

### `@react2ap/sdk`

The layer below all the others. Most screens need only `connect`.

| Function | What it does |
| --- | --- |
| `connect()` | promises the first state of the engine; the other functions connect on their own |
| `getHello()` | the newest whole state, or `null` before the connection |
| `invoke(method, args, { signal, timeoutMs = 10000 })` | calls a method of the engine |
| `subscribe(topic, listener)` | listens to a stream, the transport or MIDI |
| `onEvent(name, listener)` | listens to an event such as `latency` or `engine.error` |
| `emit(type, fields)` | sends a message as it is |

## Errors

Functions throw or reject with an `R2APError`. Its `code` tells what happened, for example `E_DISCONNECTED` before the
connection, `E_UNKNOWN_PARAM`, `E_PRESET_NOT_FOUND`, `E_TOO_LARGE` or `E_TIMEOUT`.
