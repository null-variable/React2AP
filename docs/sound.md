# Sound

The `processor` of a plugin says which blocks the sound passes through. It is a description: no JavaScript runs while
the plugin plays. All functions here come from `@react2ap/sdk/dsp`. The blocks themselves are listed in
[Blocks](blocks.md), and [Your own blocks](own-blocks.md) tells how to add some in C++.

```ts
import { chain, compressor, filter, gain } from '@react2ap/sdk/dsp';

const processor = chain(
  filter({ type: 'highpass', frequency: 80 }),
  compressor({ threshold: 'threshold' }),
  gain({ id: 'volume', db: 'output' }),
);
```

## Settings

A setting takes a fixed value or the id of a parameter, such as `'output'` above. Some settings take more; the column
"Takes" in [Blocks](blocks.md) says which.

| Value | Meaning |
| --- | --- |
| `-6`, `'highpass'`, `true` | Stays the same. |
| `'output'` | Follows the parameter with this id. |
| `param('saw')` | The same, for a parameter whose id is also the name of an option. |
| `beats('1/8.')` | A time that follows the tempo. `.` is dotted and `t` a triplet. |
| `modulate(base, source, amount)` | Moves around `base`. See [Modulation](#modulation). |
| `resource('hall')` | A file declared in `resources`. |

A setting that changes the latency takes only a fixed value, or a `choice` or `bool` parameter with
`automatable: false`.

Every block takes `id` and `bypass`. Give an `id` to each block that the screen reads. Without one the id is numbered,
and changes when blocks are added before it.

## Connections

### `chain(...nodes)`

Connects nodes one after another. An empty chain passes its input on.

### `parallel(...nodes)`

Feeds the same input to every node and adds their outputs. This keeps the input and adds an echo to it:

```ts
parallel(chain(), delay({ time: 300, mix: 100 }));
```

### `mix(wet, options)`

Blends the input with the output of `wet`. The input is delayed by the latency of `wet`, so that both stay in time.

| Option | Values | Default |
| --- | --- | --- |
| `amount` | 0 to 100 %, the share of `wet` | `100` |
| `law` | `linear`, `equalPower` | `linear` |

### `split(options, ...bands)`

Splits the input into 2 to 6 frequency bands, from low to high, and adds their outputs.

```ts
split({ frequencies: [200, 2000] }, compressor(), chain(), saturator());
```

| Option | Values | Default |
| --- | --- | --- |
| `frequencies` | where the bands meet, 20 to 20000 Hz, one less than there are bands | |
| `slope` | `12`, `24`, `48` dB per octave | `24` |
| `phase` | `minimum`, `linear`; changes the latency | `minimum` |

### `select(index, ...branches)`

Runs only one of 2 to 16 branches. `index` is a number from 0 or a parameter; the options of a `choice` count in their
order. The other branches cost no CPU time, and a change fades from one branch to the next.

### `feedback(loop, options)`

Feeds the output of `loop` back into its input. The loop needs a delay of at least 32 samples, otherwise the check
fails with `E_FEEDBACK_DELAY`.

| Option | Values | Default |
| --- | --- | --- |
| `amount` | -100 to 100 %; a negative amount inverts the signal | `50` |
| `limit` | `true`, `false`; keeps the loop from growing without end | `true` |

The loop runs in steps of 32 samples, which costs more. Put a reverb or a convolution after the loop when you can.
The [shimmer delay](../examples/shimmer-delay/plugin.config.ts) is a complete example.

### `oversample(factor, inner, options)`

Runs `inner` at 2, 4, 8 or 16 times the sample rate, which keeps distortion from aliasing. A factor of 1 turns it off.
`filter` is `minimum` (default, a latency of a few samples) or `linear` (keeps the phase). Both the factor and the
filter change the latency.

```ts
oversample(4, saturator({ drive: 'drive' }));
```

### `sidechain()`

The signal of the input bus with the id `sidechain`. The bus has to be declared, and then the main buses too:

```ts
definePlugin({
  // ...
  buses: [
    { id: 'main', direction: 'in', kind: 'audio' },
    { id: 'sidechain', direction: 'in', kind: 'audio' },
    { id: 'main', direction: 'out', kind: 'audio' },
  ],
  processor: compressor({ sidechain: sidechain() }),
});
```

It cannot be used inside `feedback`, `oversample` or `voices`.

### `output(bus)`

Ends a chain and sends its signal to an output bus other than the main one.

## Instruments

### `voices(options)`

Plays each note with its own copy of `voice`. It works only in a plugin of the kind `instrument`, and not inside
`feedback` or `oversample`.

```ts
const loudness = envelope({ attack: 5, release: 'release' });

const processor = chain(
  voices({
    voice: chain(oscillator({ shape: 'saw' }), gain({ db: modulate(-120, loudness, 5 / 6) })),
  }),
  reverb({ mix: 20 }),
);
```

| Option | Values | Default |
| --- | --- | --- |
| `voice` | what one voice plays | |
| `shared` | modulation sources that all voices have in common | |
| `count` | 1 to 64, the most voices at once | `16` |
| `mode` | `poly`, `mono`, `legato` | `poly` |
| `glideMs` | 0 to 5000 ms to the pitch of the next note | `0` |
| `steal` | `oldest`, `quietest`; the voice a new note takes when all are in use | `oldest` |
| `unison` | 1 to 8 voices for each note, not more than `count` | `1` |
| `unisonDetune` | 0 to 100 cents from the lowest to the highest copy | `20` |
| `unisonSpread` | 0 to 100 % | `50` |
| `bendRange` | 0 to 48 semitones | `2` |
| `mpe` | `true`, `false` | `false` |

Effects after `voices` run once, however many notes there are. The
[poly synth](../examples/poly-synth/plugin.config.ts) is a complete example.

## Modulation

`modulate(base, source, amount)` moves a setting with a source such as `lfo` or `envelope`. `amount` is a share of the
whole range of the setting, from -1 to 1, or the id of a parameter without a unit.

```ts
const wobble = lfo({ rate: 2 });

filter({ frequency: modulate('cutoff', wobble, 0.2) });
```

- The range counts the way the setting is scaled. For a frequency, 0.1 is a tenth of the way from 20 to 20000 Hz on a
  logarithmic scale: about one octave.
- For several sources, use one `modulate` as the base of the next:
  `modulate(modulate('cutoff', wobble, 0.2), sweep, 0.5)`.
- A source kept in a variable and used by several settings stays one source, so they move together.
- `envelopeFollower`, `pitchDetect`, `meter` and `correlation` listen to the sound, so they have to be connected at the
  place they should hear. The other sources are not connected.
- A source used only inside `voice` is made once for each voice and starts again with each note. List it in `shared` to
  make one for all voices.
