import { audioTest } from '@react2ap/sdk/test';

export default audioTest({
  name: 'a chord sounds until it is released',
  input: { signal: 'silence', seconds: 2 },
  parameters: { release: 50, space: 0 },
  // Each event is [seconds, status, note, velocity].
  midi: [
    [0, 0x90, 60, 100],
    [0, 0x90, 64, 100],
    [0, 0x90, 67, 100],
    [1, 0x80, 60, 0],
    [1, 0x80, 64, 0],
    [1, 0x80, 67, 0],
  ],
  expect: ({ output, sampleRate, peakDb }) => {
    const peakBetween = (from: number, to: number) =>
      output[0]!.slice(from * sampleRate, to * sampleRate).reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0);
    if (peakBetween(0.5, 1) < 0.01) throw new Error('The chord is silent');
    if (peakBetween(1.5, 2) > 0.0001) throw new Error('The chord goes on after its release');
    if (peakDb > 0) throw new Error(`The chord clips at ${peakDb.toFixed(1)} dB`);
  },
});
