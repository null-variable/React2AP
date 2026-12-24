# Testing

`react2ap test` runs the plugin in the real engine, without a DAW. `react2ap build` does the same first and stops when
something fails.

## Checks for every plugin

These need no test files. They run for plugins with an audio output.

| Check | What has to hold |
| --- | --- |
| `level` | the sound is finite and stays below 24 dBFS, at 44.1, 48 and 96 kHz |
| `buffer size` | buffers of 1, 37, 512 and 4096 samples give the same sound |
| `latency` | the sound does not come earlier than the reported latency |
| `tail` | after the reported tail there is silence |
| `state` | the plugin sounds the same after saving and loading its state |
| `earlier states` | the states of earlier versions still load, when there are migrations |
| `bypass` | the bypassed plugin gives its input, delayed by the latency |

A check that does not fit the plugin is skipped with the reason, such as `tail` for sound that may never end.

`state` keeps a file for each version of the plugin in `tests/states/`. Commit these files: `earlier states` needs them.

## Tests of the sound

A file in `tests/` that ends in `.audio.ts` is a test of your own:

```ts
import { audioTest } from '@react2ap/sdk/test';

export default audioTest({
  name: 'the filter takes away what is above its frequency',
  input: { signal: 'sine', frequency: 10000, seconds: 1 },
  parameters: { frequency: 200 },
  expect: ({ rmsDb }) => {
    if (rmsDb > -40) throw new Error(`The tone is still at ${rmsDb.toFixed(1)} dB`);
  },
});
```

| Option | Meaning | Default |
| --- | --- | --- |
| `name` | what the output shows | the name of the file |
| `input` | a WAV, AIFF or FLAC file, or a signal | 2 seconds of silence |
| `sampleRate`, `blockSize` | how the engine runs | `48000`, `512` |
| `parameters` | values by parameter id | the defaults |
| `automation` | points of `[seconds, value]` by parameter id, in the order of time | |
| `midi` | events of `[seconds, status, data1, data2]`, such as `[0, 0x90, 60, 100]` for a note | |
| `resources` | files by resource id | the defaults |
| `expect` | a function that throws when the result is wrong | |
| `reference` | whether to compare with a reference file | `true` without `expect`, otherwise `false` |
| `tolerance` | the largest difference from the reference file, in dBFS | `-90` |

Paths are relative to the test file. A signal has these fields:

| Field | Meaning | Default |
| --- | --- | --- |
| `signal` | `sine`, `noise`, `impulse` or `silence` | |
| `seconds` | the length | |
| `frequency` | of a sine, in Hz | `1000` |
| `level` | the peak in dBFS | `-12` |

`expect` gets `output` (a `Float32Array` for each channel), `sampleRate`, `latency` in samples, `peakDb`, `rmsDb` and
`lufs`. The output is not moved by the latency, and -200 stands for silence.

### Reference files

A test without `expect` compares the sound with a file next to it. The first run writes `<test>.reference.wav`. Listen
to it and commit it. From then on, a different sound fails the test, and the difference is written to
`.react2ap/test/<test>.difference.wav`. When the change was meant, write the files again:

```sh
npx react2ap test --update
```

## Tests of the screen

`createMockBridge` stands in for the engine, so the screen runs in ordinary web tools such as Vitest. It reads
`.react2ap/graph.json`, which `react2ap check` makes.

```ts
import { createMockBridge } from '@react2ap/sdk/test';

const bridge = createMockBridge();
bridge.install(); // Before the first use of the SDK in the page

bridge.automate('output', -6); // As the host does
bridge.sent(); // What the screen has sent
bridge.uninstall();
```

| Function | What it does |
| --- | --- |
| `automate(id, value)` | moves a parameter as the host does |
| `setTransport(changes)` | changes the transport, which plays at 120 BPM in 4/4 |
| `pushStream(id, data)` | sends data in place of the made-up data of a stream |
| `fail(method, code)` | lets the next call of a method fail |
| `sent()` | returns the messages of the screen, the newest last |

A browser cannot read files, so give it the contents there: `createMockBridge({ graph: text })`.
