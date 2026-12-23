import { audioTest } from '@react2ap/sdk/test';

export default audioTest({
  name: 'the filter takes away what is above its frequency',
  input: { signal: 'sine', frequency: 10000, seconds: 1 },
  parameters: { frequency: 200 },
  expect: ({ rmsDb }) => {
    if (rmsDb > -40) throw new Error(`The tone is still at ${rmsDb.toFixed(1)} dB`);
  },
});
