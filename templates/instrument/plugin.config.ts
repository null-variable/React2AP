import { definePlugin } from '@react2ap/sdk';
import { chain, envelope, filter, gain, meter, modulate, oscillator, voices } from '@react2ap/sdk/dsp';
import { parameter } from '@react2ap/sdk/parameters';

// Used only inside the voice, so every note has its own.
const loudness = envelope({ id: 'loudness', attack: 'attack', sustain: 100, release: 'release' });

export default definePlugin({
  // Hosts know the plugin by its id and codes. Do not change them after a release.
  id: 'com.example.my-plugin',
  name: 'My Plugin',
  vendor: 'Example',
  vendorCode: 'Exam',
  version: '1.0.0',
  kind: 'instrument',

  parameters: {
    cutoff: parameter({ defaultValue: 2000, min: 20, max: 20000, unit: 'Hz' }),
    attack: parameter({ defaultValue: 5, min: 1, max: 2000, unit: 'ms', scale: { center: 100 } }),
    release: parameter({ defaultValue: 300, min: 5, max: 5000, unit: 'ms', scale: { center: 500 } }),
    output: parameter({ defaultValue: -6, min: -24, max: 12, unit: 'dB' }),
  },

  // A parameter's name in place of a value connects the two.
  processor: chain(
    voices({
      id: 'keys',
      count: 16,
      voice: chain(
        oscillator({ id: 'wave', shape: 'saw' }),
        filter({ id: 'lowpass', model: 'ladder', frequency: 'cutoff' }),
        // The envelope moves the gain over 5/6 of its range of 144 dB: from silence to 0 dB.
        gain({ id: 'shape', db: modulate(-120, loudness, 5 / 6) }),
      ),
    }),
    gain({ id: 'volume', db: 'output' }),
    meter({ id: 'level' }),
  ),

  ui: { width: 420, height: 360 },
});
