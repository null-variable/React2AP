import { definePlugin } from '@react2ap/sdk';
import {
  chain,
  chorus,
  envelope,
  filter,
  gain,
  lfo,
  meter,
  modulate,
  oscillator,
  parallel,
  reverb,
  voice,
  voices,
} from '@react2ap/sdk/dsp';
import { choice, parameter } from '@react2ap/sdk/parameters';

// Used only inside the voice, so every note has its own.
const loudness = envelope({ id: 'loudness', attack: 'attack', decay: 'decay', sustain: 'sustain', release: 'release' });
const sweep = envelope({ id: 'sweep', attack: 1, decay: 'decay', sustain: 0, release: 'release' });
const pitch = voice({ id: 'pitch', source: 'pitch' });

// Listed in `shared` below, so that all notes move together.
const vibrato = lfo({ id: 'vibrato', rate: 5.5 });

const fine = modulate(0, vibrato, 'vibratoDepth');

export default definePlugin({
  id: 'com.example.poly-synth',
  name: 'Poly Synth',
  vendor: 'Example',
  vendorCode: 'Exam',
  version: '1.0.0',
  kind: 'instrument',

  parameters: {
    shape: choice({ options: ['saw', 'square', 'triangle'], defaultValue: 'saw' }),
    detune: parameter({ defaultValue: 15, min: 0, max: 50, unit: 'cents' }),
    vibratoDepth: parameter({ name: 'Vibrato', defaultValue: 0, min: 0, max: 0.25 }),
    cutoff: parameter({ defaultValue: 800, min: 20, max: 20000, unit: 'Hz' }),
    resonance: parameter({ defaultValue: 1.5, min: 0.5, max: 10, scale: { center: 2 } }),
    sweepAmount: parameter({ name: 'Sweep', defaultValue: 0.3, min: 0, max: 1 }),
    attack: parameter({ defaultValue: 5, min: 1, max: 2000, unit: 'ms', scale: { center: 100 } }),
    decay: parameter({ defaultValue: 400, min: 5, max: 5000, unit: 'ms', scale: { center: 500 } }),
    sustain: parameter({ defaultValue: 90, min: 0, max: 100, unit: '%' }),
    release: parameter({ defaultValue: 300, min: 5, max: 5000, unit: 'ms', scale: { center: 500 } }),
    space: parameter({ defaultValue: 20, min: 0, max: 100, unit: '%' }),
    output: parameter({ defaultValue: -6, min: -24, max: 12, unit: 'dB' }),
  },

  processor: chain(
    voices({
      id: 'keys',
      count: 12,
      shared: [vibrato],
      voice: chain(
        parallel(
          oscillator({ id: 'wave', shape: 'shape', unison: 2, detune: 'detune', fine }),
          oscillator({ id: 'sub', shape: 'sine', transpose: -12, level: -18, fine }),
        ),
        filter({
          id: 'lowpass',
          model: 'ladder',
          slope: 24,
          // The pitch moves the frequency along with the keys, and the envelope opens the filter on top of that.
          frequency: modulate(modulate('cutoff', pitch, 0.5), sweep, 'sweepAmount'),
          q: 'resonance',
        }),
        // The envelope moves the gain over 5/6 of its range of 144 dB: from silence to 0 dB.
        gain({ id: 'shaper', db: modulate(-120, loudness, 5 / 6) }),
      ),
    }),
    // Effects after the voices run once, however many notes there are.
    chorus({ id: 'width', mix: 30 }),
    reverb({ id: 'room', algorithm: 'plate', decay: 1.8, mix: 'space' }),
    gain({ id: 'volume', db: 'output' }),
    meter({ id: 'level' }),
  ),

  ui: { width: 640, height: 400 },
});
