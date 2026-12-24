// Writes docs/blocks.md from the engine's block catalog. With --check it only compares.
import { readFileSync, writeFileSync } from 'node:fs';
import {
  type BlockSpec,
  type Catalog,
  type SettingSpec,
  isAnalysisBlock,
  isDynamicsBlock,
} from '../src/cli/graph/catalog.ts';
import { readContract } from './contracts.ts';

// Described with the connection functions in docs/sound.md.
const structural = new Set(['busIn', 'busOut', 'mix', 'crossover', 'select', 'oversample', 'feedback', 'voices']);

const groups: Record<string, Record<string, string>> = {
  Basics: {
    gain: 'Changes the level. -120 dB is silence.',
    pan: 'Places the sound between left and right. `law` is the attenuation in the middle for mono input. Stereo input is balanced instead.',
    stereo: 'Changes the stereo width, swaps the channels, makes the bass mono, or converts between left/right and mid/side.',
    polarity: 'Inverts the left channel, the right channel or both.',
    dcBlock: 'Removes a constant offset from the signal.',
    delaySamples: 'Delays by a whole number of samples. With `report`, the host learns of the delay and compensates for it.',
  },
  Filters: {
    filter: 'One filter with a choice of types and models.',
    eq: 'An equalizer whose bands each have their own type, frequency and gain.',
    allpass: 'Changes the phase and keeps the level of all frequencies.',
    comb: 'A short delay with feedback, which resonates at one pitch and its harmonics.',
    formantFilter: 'Shapes the sound like a vowel.',
  },
  Dynamics: {
    compressor: 'Turns the signal down while it is above the threshold.',
    limiter: 'Keeps the signal below a ceiling.',
    gate: 'Turns the signal down while it is below the threshold.',
    transient: 'Makes attacks and sustained parts louder or softer, whatever the level of the input.',
    dynamicEq: 'An equalizer whose bands react to the level of the signal.',
  },
  Distortion: {
    saturator: 'Adds harmonics with a choice of curves. Wrap it in `oversample` when aliasing is a problem.',
    waveshaper: 'Distorts with a curve that you give as a table. Wrap it in `oversample` when aliasing is a problem.',
    bitcrusher: 'Lowers the resolution and the sample rate.',
  },
  'Delay and modulation effects': {
    delay: 'Repeats the sound after a time in ms or a note length.',
    chorus: 'Adds slightly detuned copies.',
    flanger: 'Adds a copy with a very short, moving delay.',
    phaser: 'Moves notches through the spectrum.',
    tremolo: 'Moves the level up and down.',
    vibrato: 'Moves the pitch up and down.',
    ringMod: 'Multiplies the signal with an oscillator.',
    freqShift: 'Moves all frequencies by the same number of Hz.',
    rotary: 'Imitates a rotating speaker with a horn and a drum. For drive, put a `saturator` before it.',
  },
  Space: {
    reverb: 'An algorithmic reverb. `freeze` holds the sound without end.',
    convolution: 'Applies the impulse response of a room or a device from a mono or stereo file.',
  },
  'Pitch and spectrum': {
    pitchShift: 'Changes the pitch and keeps the length. `poly` is for any material, `mono` for single voices, and `instant` reports no latency.',
    formantShift: 'Moves the formants and keeps the pitch.',
    pitchDetect: 'Finds the pitch of a single voice.',
    pitchCorrect: 'Pulls a single voice to the notes of a scale.',
    vocoder: 'Gives the carrier the movement of the voice in the input.',
    granular: 'Plays short grains of the last seconds of the input. `freeze` keeps what is in the buffer.',
    spectral: 'Works on the spectrum: removes quiet parts, blurs or freezes the sound.',
  },
  Modulation: {
    lfo: 'A repeating wave.',
    envelope: 'Rises and falls with the notes. In `voices`, each note has its own.',
    envelopeFollower: 'Follows the level of the signal, or of `sidechain`.',
    stepSequencer: 'Goes through a list of values.',
    random: 'Moves to random values.',
    macro: 'Gives its own value, so that one control can move several settings by different amounts.',
    midiSource: 'Gives a value from the MIDI input, such as a controller.',
    voice: 'Gives a value of the note that the voice plays, such as its pitch or velocity. Only inside `voices`.',
  },
  'Sound sources': {
    oscillator: 'The basic waveforms, with unison. Only inside `voices`.',
    wavetable: 'Plays the frames of a wavetable file. Without a file it is silent. Only inside `voices`.',
    fm: 'Four sine operators that modulate each other. Only inside `voices`.',
    noise: 'Noise. Works outside of `voices` too, where it never stops.',
    sampler: 'Plays files, spread over keys and velocities as zones. Only inside `voices`.',
  },
  MIDI: {
    arpeggiator: 'Plays the held notes one after another.',
    chord: 'Adds notes at fixed distances to each note.',
    transpose: 'Moves the notes.',
    scaleQuantize: 'Moves the notes to a scale.',
    velocityCurve: 'Changes how strongly the velocity reacts.',
    noteFilter: 'Lets only some of the notes through.',
  },
  Analysis: {
    analyzer: 'Sends the spectrum to the screen.',
    meter: 'Sends the peak and RMS level to the screen.',
    loudness: 'Sends the loudness in LUFS to the screen.',
    scope: 'Sends the waveform to the screen.',
    correlation: 'Sends the stereo correlation and the points of a goniometer to the screen.',
  },
};

const target = new URL('../../../docs/blocks.md', import.meta.url);

const uncapitalize = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

function describeValues({ kind, min, max, unit, options, resourceKind, minLength, maxLength }: SettingSpec): string {
  const range = min === undefined || max === undefined ? '' : `${min} to ${max}${unit ? ` ${unit}` : ''}`;
  switch (kind) {
    case 'bool':
      return '`true`, `false`';
    case 'choice':
      return (options ?? []).map((option) => `\`${option}\``).join(', ');
    case 'resource':
      return `a file of the kind \`${resourceKind}\``;
    case 'table':
      return `${minLength} to ${maxLength} numbers${range && `, each ${range}`}`;
    case 'string':
      return 'text';
    case 'int':
      return `${range}, whole`;
    case 'float':
      return range;
  }
}

function describeDefault(spec: SettingSpec): string {
  if (spec.default === undefined) return 'required';
  return spec.default === null ? '' : `\`${JSON.stringify(spec.default).replaceAll('"', '')}\``;
}

function describeSources({ accepts, latency }: SettingSpec): string {
  const names = { const: '', param: 'parameter', beats: '`beats`', mod: '`modulate`', resource: '`resource`' };
  const sources = accepts.map((source) => names[source]).filter(Boolean);
  return [sources.join(', ') || 'fixed value only', ...(latency ? ['changes the latency'] : [])].join('; ');
}

function row(name: string, spec: SettingSpec): string {
  return `| \`${name}\` | ${describeValues(spec)} | ${describeDefault(spec)} | ${describeSources(spec)} |\n`;
}

function describeUse(name: string, { ports, modSource, latency, tail }: BlockSpec & Record<string, unknown>): string {
  const notes: string[] = [];
  if (modSource) {
    const range = modSource === 'unipolar' ? '0 to 1' : '-1 to 1';
    notes.push(
      ports['in']
        ? `Passes the sound on unchanged. As a source for \`modulate\` it gives ${range}.`
        : `A source for \`modulate\`, not a part of a chain. Gives ${range}.`,
    );
  } else if (isAnalysisBlock(name)) notes.push('Passes the sound on unchanged.');
  if (latency === 'settings') notes.push('Its latency depends on the settings.');
  if (tail === 'infinite' && ports['in']) notes.push('Its tail has no end.');
  return notes.join(' ');
}

function writeBlock(name: string, text: string, block: BlockSpec): string {
  const settings = Object.entries(block.settings);
  const list = block.countSetting;
  let rows = '';
  if (list) {
    const { min, max } = block.settings[list]!;
    const group = list.slice(0, -1);
    if (list === 'steps' || list === 'notes') {
      const item = block.settings[`${group}1`]!;
      rows += `| \`${list}\` | a list of ${min} to ${max}, each ${describeValues(item)} | | ${describeSources(item)} |\n`;
    } else {
      rows += `| \`${list}\` | a list of ${min} to ${max} objects with the settings below | | |\n`;
      for (const [setting, spec] of settings)
        if (setting.startsWith(`${group}1`) && spec.minCount === 1)
          rows += row(`${list}[].${uncapitalize(setting.slice(group.length + 1))}`, spec);
    }
  }
  for (const [setting, spec] of settings)
    if (setting !== list && spec.minCount === undefined) rows += row(setting, spec);
  if (block.ports['sidechain']) {
    const use = name === 'vocoder' ? 'the carrier, white noise without it' : 'heard by the detector instead of the input';
    rows += `| \`sidechain\` | a node: ${use} | | |\n`;
  }
  const hasValue = block.modSource && !isAnalysisBlock(name);
  if (isAnalysisBlock(name)) rows += '| `stream` | the id of the data on the screen | the id of the node | |\n';
  else if (hasValue) rows += '| `stream` | the id of the value on the screen | not sent | |\n';
  if (isDynamicsBlock(name)) rows += '| `gainReduction` | the id of the gain reduction on the screen | not sent | |\n';

  const use = describeUse(name, block as BlockSpec & Record<string, unknown>);
  const table = rows && `\n| Setting | Values | Default | Takes |\n| --- | --- | --- | --- |\n${rows}`;
  return `### \`${name}\`\n\n${text}${use && `\n\n${use}`}\n${table}`;
}

const { blocks } = readContract('blocks.json') as Catalog;
const described = Object.values(groups).flatMap((group) => Object.keys(group));
const expected = Object.keys(blocks).filter((name) => !structural.has(name));
const wrong = [
  ...expected.filter((name) => !described.includes(name)),
  ...described.filter((name) => !expected.includes(name)),
];
if (wrong.length > 0) throw new Error(`The descriptions do not match the catalog: ${wrong.join(', ')}`);

const output = `<!-- Generated by packages/sdk/scripts/generate-block-docs.ts. Do not edit. -->
# Blocks

Each block is a function of \`@react2ap/sdk/dsp\` that takes its settings as an object. [Sound](sound.md) shows how to connect them.

The column "Takes" says what a setting accepts besides a fixed value: the id of a parameter, a note length from \`beats\`, a moving value from \`modulate\`, or a file from \`resource\`. Every block also has \`id\` and \`bypass\`.

${Object.entries(groups)
  .map(
    ([title, group]) =>
      `## ${title}\n\n${Object.entries(group)
        .map(([name, text]) => writeBlock(name, text, blocks[name]!))
        .join('\n')}`,
  )
  .join('\n')}`;

if (!process.argv.includes('--check')) {
  writeFileSync(target, output);
} else if (readFileSync(target, 'utf8') !== output) {
  console.error('docs/blocks.md does not match the block catalog. Run "bun run generate".');
  process.exit(1);
}
