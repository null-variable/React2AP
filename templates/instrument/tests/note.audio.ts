import { audioTest } from '@react2ap/sdk/test';

export default audioTest({
  name: 'a note sounds until it is released',
  input: { signal: 'silence', seconds: 2 },
  parameters: { release: 100 },
  // Each event is [seconds, status, note, velocity].
  midi: [
    [0, 0x90, 60, 100],
    [1, 0x80, 60, 0],
  ],
  expect: ({ output, sampleRate }) => {
    const peakBetween = (from: number, to: number) =>
      output[0]!.slice(from * sampleRate, to * sampleRate).reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0);
    if (peakBetween(0.5, 1) < 0.01) throw new Error('The note is silent');
    if (peakBetween(1.5, 2) > 0.0001) throw new Error('The note goes on after its release');
  },
});
