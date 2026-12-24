import { definePlugin } from '@react2ap/sdk';
import { arpeggiator, beats, chain, transpose } from '@react2ap/sdk/dsp';
import { choice, int, parameter } from '@react2ap/sdk/parameters';

export default definePlugin({
  // Hosts know the plugin by its id and codes. Do not change them after a release.
  id: 'com.example.my-plugin',
  name: 'My Plugin',
  vendor: 'Example',
  vendorCode: 'Exam',
  version: '1.0.0',
  kind: 'midi',

  parameters: {
    pattern: choice({ options: ['up', 'down', 'upDown', 'random'], defaultValue: 'up' }),
    octaves: int({ defaultValue: 2, min: 1, max: 4 }),
    gate: parameter({ defaultValue: 50, min: 5, max: 100, unit: '%' }),
    semitones: int({ defaultValue: 0, min: -24, max: 24, unit: 'semitones' }),
  },

  // A parameter's name in place of a value connects the two.
  processor: chain(
    transpose({ id: 'shift', semitones: 'semitones' }),
    arpeggiator({ id: 'arp', pattern: 'pattern', rate: beats('1/16'), octaves: 'octaves', gate: 'gate' }),
  ),

  ui: { width: 420, height: 260 },
});
