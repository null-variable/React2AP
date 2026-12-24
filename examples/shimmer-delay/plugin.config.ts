import { definePlugin } from '@react2ap/sdk';
import { analyzer, chain, delay, feedback, filter, gain, mix, pitchShift, reverb } from '@react2ap/sdk/dsp';
import { int, parameter } from '@react2ap/sdk/parameters';

// Every pass through the loop is later, higher and darker than the one before.
const repeats = feedback(
  chain(
    // The loop does the repeating, so the delay itself only delays.
    delay({ id: 'echo', time: 'time', feedback: 0, mix: 100 }),
    // `instant` reports no latency, which would add to the time of each repeat.
    pitchShift({ id: 'rise', mode: 'instant', semitones: 'interval' }),
    filter({ id: 'darken', type: 'lowpass', frequency: 'tone' }),
  ),
  { id: 'loop', amount: 'repeats' },
);

export default definePlugin({
  id: 'com.example.shimmer-delay',
  name: 'Shimmer Delay',
  vendor: 'Example',
  vendorCode: 'Exam',
  version: '1.0.0',
  kind: 'effect',

  parameters: {
    time: parameter({ defaultValue: 350, min: 50, max: 2000, unit: 'ms', scale: { center: 400 } }),
    repeats: parameter({ defaultValue: 55, min: 0, max: 95, unit: '%' }),
    interval: int({ defaultValue: 12, min: -12, max: 12, unit: 'semitones' }),
    tone: parameter({ defaultValue: 6000, min: 500, max: 20000, unit: 'Hz' }),
    space: parameter({ defaultValue: 50, min: 0, max: 100, unit: '%' }),
    amount: parameter({ name: 'Mix', defaultValue: 35, min: 0, max: 100, unit: '%' }),
    output: parameter({ defaultValue: 0, min: -24, max: 12, unit: 'dB' }),
  },

  processor: chain(
    // The reverb comes after the loop. Inside, it would run in steps of 32 samples, which costs more.
    mix(chain(repeats, reverb({ id: 'room', decay: 4, mix: 'space' })), { id: 'blend', amount: 'amount' }),
    gain({ id: 'volume', db: 'output' }),
    analyzer({ id: 'spectrum' }),
  ),

  ui: { width: 560, height: 360 },
});
