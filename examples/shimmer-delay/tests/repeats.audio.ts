import { audioTest } from '@react2ap/sdk/test';

export default audioTest({
  name: 'the repeats come after the delay time and fade away',
  input: { signal: 'impulse', seconds: 4 },
  parameters: { time: 500, repeats: 50, interval: 0, tone: 20000, space: 0, amount: 100 },
  expect: ({ output, sampleRate }) => {
    const peakBetween = (from: number, to: number) =>
      output[0]!.slice(from * sampleRate, to * sampleRate).reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0);
    const first = peakBetween(0.4, 0.9);
    const later = peakBetween(2.4, 2.9);
    if (peakBetween(0, 0.4) > 0.0001) throw new Error('Something sounds before the first repeat');
    if (first < 0.001) throw new Error('There is no first repeat');
    if (later === 0) throw new Error('The sound does not repeat');
    if (later > first / 4) throw new Error('The repeats do not fade away');
  },
});
