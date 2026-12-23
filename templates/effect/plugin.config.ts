import { definePlugin } from '@react2ap/sdk';
import { chain, filter, gain, meter } from '@react2ap/sdk/dsp';
import { parameter } from '@react2ap/sdk/parameters';

export default definePlugin({
  // Hosts know the plugin by its id and codes. Do not change them after a release.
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
    meter({ id: 'level' }),
  ),

  ui: { width: 420, height: 260 },
});
