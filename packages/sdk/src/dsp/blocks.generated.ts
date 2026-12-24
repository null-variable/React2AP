// Generated from the engine's block catalog by scripts/generate-blocks.ts. Do not edit.
import type { Node } from '../core/index.ts';
import { type CommonOptions, block } from './block.ts';
import type { Beats, Mod, ResourceRef, Setting } from './setting.ts';

export interface GainOptions extends CommonOptions {
  /** -120 to 24 dB, default 0. */
  db?: Setting<number> | Mod;
}

export function gain(options: GainOptions = {}): Node {
  return block('gain', options);
}

export interface PanOptions extends CommonOptions {
  /** -100 to 100 %, default 0. */
  pan?: Setting<number> | Mod;
  /** Default "-3dB". */
  law?: Setting<'0dB' | '-3dB' | '-4.5dB' | '-6dB'>;
}

export function pan(options: PanOptions = {}): Node {
  return block('pan', options);
}

export interface StereoOptions extends CommonOptions {
  /** 0 to 200 %, default 100. */
  width?: Setting<number> | Mod;
  /** Default false. */
  swap?: Setting<boolean>;
  /** Default false. */
  mono?: Setting<boolean>;
  /** Default false. */
  bassMono?: Setting<boolean>;
  /** 20 to 500 Hz, default 120. */
  bassMonoFrequency?: Setting<number> | Mod;
  /** Default "none". */
  convert?: 'none' | 'lrToMs' | 'msToLr';
}

export function stereo(options: StereoOptions = {}): Node {
  return block('stereo', options);
}

export interface PolarityOptions extends CommonOptions {
  /** Default true. */
  left?: Setting<boolean>;
  /** Default true. */
  right?: Setting<boolean>;
}

export function polarity(options: PolarityOptions = {}): Node {
  return block('polarity', options);
}

export interface DcBlockOptions extends CommonOptions {
  /** 2 to 40 Hz, default 10. */
  frequency?: Setting<number>;
}

export function dcBlock(options: DcBlockOptions = {}): Node {
  return block('dcBlock', options);
}

export interface DelaySamplesOptions extends CommonOptions {
  /** 0 to 192000 samples, default 0. */
  samples?: Setting<number>;
  /** Default false, changes the latency. */
  report?: boolean;
}

export function delaySamples(options: DelaySamplesOptions = {}): Node {
  return block('delaySamples', options);
}

export interface FilterOptions extends CommonOptions {
  /** Default "lowpass". */
  type?: Setting<'lowpass' | 'highpass' | 'bandpass' | 'notch' | 'peak' | 'lowshelf' | 'highshelf' | 'tilt'>;
  /** 20 to 20000 Hz, default 1000. */
  frequency?: Setting<number> | Mod;
  /** 0.1 to 18, default 0.707. */
  q?: Setting<number> | Mod;
  /** -30 to 30 dB, default 0. */
  gain?: Setting<number> | Mod;
  /** Default "12". */
  slope?: Setting<'6' | '12' | '24' | '36' | '48' | 6 | 12 | 24 | 36 | 48>;
  /** Default "svf". */
  model?: Setting<'svf' | 'ladder'>;
  /** 0 to 36 dB, default 0. */
  drive?: Setting<number> | Mod;
}

export function filter(options: FilterOptions = {}): Node {
  return block('filter', options);
}

export interface EqBand {
  /** Default true. */
  enabled?: Setting<boolean>;
  /** Default "peak". */
  type?: Setting<'peak' | 'lowshelf' | 'highshelf' | 'lowpass' | 'highpass' | 'notch' | 'bandpass' | 'tilt'>;
  /** 20 to 20000 Hz. */
  frequency?: Setting<number> | Mod;
  /** -30 to 30 dB, default 0. */
  gain?: Setting<number> | Mod;
  /** 0.1 to 18, default 0.707. */
  q?: Setting<number> | Mod;
  /** Default "12". */
  slope?: Setting<'6' | '12' | '24' | '36' | '48' | '72' | '96' | 6 | 12 | 24 | 36 | 48 | 72 | 96>;
  /** Default "stereo". */
  channel?: Setting<'stereo' | 'left' | 'right' | 'mid' | 'side'>;
}

export interface EqOptions extends CommonOptions {
  /** 1 to 24 bands. */
  bands?: readonly EqBand[];
  /** Default "minimum", changes the latency. */
  phase?: Setting<'minimum' | 'linear'>;
  /** Default "8192", changes the latency. */
  firSize?: Setting<'4096' | '8192' | '16384' | '32768' | 4096 | 8192 | 16384 | 32768>;
}

export function eq(options: EqOptions = {}): Node {
  return block('eq', options);
}

export interface AllpassOptions extends CommonOptions {
  /** 20 to 20000 Hz, default 1000. */
  frequency?: Setting<number> | Mod;
  /** 0.1 to 18, default 0.707. */
  q?: Setting<number> | Mod;
  /** Default "2". */
  order?: Setting<'1' | '2' | 1 | 2>;
  /** 1 to 12, default 1. */
  stages?: number;
}

export function allpass(options: AllpassOptions = {}): Node {
  return block('allpass', options);
}

export interface CombOptions extends CommonOptions {
  /** 0.05 to 100 ms, default 5. */
  delay?: Setting<number> | Beats | Mod;
  /** -99 to 99 %, default 50. */
  feedback?: Setting<number> | Mod;
  /** Default "feedback". */
  mode?: Setting<'feedback' | 'feedforward'>;
  /** 200 to 20000 Hz, default 20000. */
  damping?: Setting<number> | Mod;
}

export function comb(options: CombOptions = {}): Node {
  return block('comb', options);
}

export interface FormantFilterOptions extends CommonOptions {
  /** Default "a". */
  vowelA?: Setting<'a' | 'e' | 'i' | 'o' | 'u'>;
  /** Default "o". */
  vowelB?: Setting<'a' | 'e' | 'i' | 'o' | 'u'>;
  /** 0 to 100 %, default 0. */
  morph?: Setting<number> | Mod;
  /** -12 to 12 semitones, default 0. */
  shift?: Setting<number> | Mod;
  /** 1 to 30, default 8. */
  q?: Setting<number> | Mod;
}

export function formantFilter(options: FormantFilterOptions = {}): Node {
  return block('formantFilter', options);
}

export interface CompressorOptions extends CommonOptions {
  /** -60 to 0 dB, default -18. */
  threshold?: Setting<number> | Mod;
  /** 1 to 100 ratio, default 4. */
  ratio?: Setting<number> | Mod;
  /** 0 to 24 dB, default 6. */
  knee?: Setting<number> | Mod;
  /** 0.01 to 500 ms, default 10. */
  attack?: Setting<number> | Mod;
  /** 1 to 5000 ms, default 150. */
  release?: Setting<number> | Mod;
  /** Default false. */
  autoRelease?: Setting<boolean>;
  /** -24 to 24 dB, default 0. */
  makeup?: Setting<number> | Mod;
  /** Default false. */
  autoMakeup?: Setting<boolean>;
  /** Default "feedforward". */
  topology?: Setting<'feedforward' | 'feedback'>;
  /** Default "peak". */
  detector?: Setting<'peak' | 'rms'>;
  /** 0 to 100 %, default 100. */
  stereoLink?: Setting<number>;
  /** 20 to 2000 Hz, default 20. */
  detectorLowCut?: Setting<number> | Mod;
  /** 1000 to 20000 Hz, default 20000. */
  detectorHighCut?: Setting<number> | Mod;
  /** Default "0", changes the latency. */
  lookahead?: Setting<'0' | '1' | '2' | '5' | '10' | 0 | 1 | 2 | 5 | 10>;
  /** Heard by the detector instead of the input. */
  sidechain?: Node;
  /** The id under which the screen receives the gain reduction. */
  gainReduction?: string;
}

export function compressor(options: CompressorOptions = {}): Node {
  return block('compressor', options);
}

export interface LimiterOptions extends CommonOptions {
  /** -30 to 0 dB, default -0.3. */
  ceiling?: Setting<number>;
  /** 1 to 1000 ms, default 50. */
  release?: Setting<number> | Mod;
  /** Default false, changes the latency. */
  truePeak?: Setting<boolean>;
  /** 0 to 100 %, default 100. */
  stereoLink?: Setting<number>;
  /** Default "2", changes the latency. */
  lookahead?: Setting<'1' | '2' | '5' | '10' | 1 | 2 | 5 | 10>;
  /** Heard by the detector instead of the input. */
  sidechain?: Node;
  /** The id under which the screen receives the gain reduction. */
  gainReduction?: string;
}

export function limiter(options: LimiterOptions = {}): Node {
  return block('limiter', options);
}

export interface GateOptions extends CommonOptions {
  /** -80 to 0 dB, default -40. */
  threshold?: Setting<number> | Mod;
  /** 0 to 12 dB, default 3. */
  hysteresis?: Setting<number>;
  /** -80 to 0 dB, default -80. */
  range?: Setting<number> | Mod;
  /** 0.01 to 100 ms, default 0.5. */
  attack?: Setting<number> | Mod;
  /** 0 to 2000 ms, default 20. */
  hold?: Setting<number> | Mod;
  /** 1 to 5000 ms, default 100. */
  release?: Setting<number> | Mod;
  /** Default "gate". */
  mode?: Setting<'gate' | 'duck'>;
  /** Default "peak". */
  detector?: Setting<'peak' | 'rms'>;
  /** 0 to 100 %, default 100. */
  stereoLink?: Setting<number>;
  /** 20 to 2000 Hz, default 20. */
  detectorLowCut?: Setting<number> | Mod;
  /** 1000 to 20000 Hz, default 20000. */
  detectorHighCut?: Setting<number> | Mod;
  /** Default "0", changes the latency. */
  lookahead?: Setting<'0' | '1' | '2' | '5' | '10' | 0 | 1 | 2 | 5 | 10>;
  /** Heard by the detector instead of the input. */
  sidechain?: Node;
  /** The id under which the screen receives the gain reduction. */
  gainReduction?: string;
}

export function gate(options: GateOptions = {}): Node {
  return block('gate', options);
}

export interface TransientOptions extends CommonOptions {
  /** -100 to 100 %, default 0. */
  attack?: Setting<number> | Mod;
  /** -100 to 100 %, default 0. */
  sustain?: Setting<number> | Mod;
  /** 1 to 50 ms, default 10. */
  speed?: Setting<number> | Mod;
  /** 0 to 100 %, default 100. */
  stereoLink?: Setting<number>;
  /** Heard by the detector instead of the input. */
  sidechain?: Node;
  /** The id under which the screen receives the gain reduction. */
  gainReduction?: string;
}

export function transient(options: TransientOptions = {}): Node {
  return block('transient', options);
}

export interface DynamicEqBand {
  /** Default true. */
  enabled?: Setting<boolean>;
  /** Default "peak". */
  type?: Setting<'peak' | 'lowshelf' | 'highshelf'>;
  /** 20 to 20000 Hz. */
  frequency?: Setting<number> | Mod;
  /** 0.1 to 18, default 1. */
  q?: Setting<number> | Mod;
  /** -30 to 30 dB, default 0. */
  gain?: Setting<number> | Mod;
  /** -60 to 0 dB, default -24. */
  threshold?: Setting<number> | Mod;
  /** -24 to 24 dB, default -6. */
  range?: Setting<number> | Mod;
  /** 1 to 20 ratio, default 4. */
  ratio?: Setting<number> | Mod;
  /** 0.1 to 500 ms, default 5. */
  attack?: Setting<number> | Mod;
  /** 1 to 5000 ms, default 100. */
  release?: Setting<number> | Mod;
}

export interface DynamicEqOptions extends CommonOptions {
  /** 1 to 8 bands. */
  bands?: readonly DynamicEqBand[];
  /** Default "rms". */
  detector?: Setting<'peak' | 'rms'>;
  /** 0 to 100 %, default 100. */
  stereoLink?: Setting<number>;
  /** Default "0", changes the latency. */
  lookahead?: Setting<'0' | '1' | '2' | '5' | '10' | 0 | 1 | 2 | 5 | 10>;
  /** Heard by the detector instead of the input. */
  sidechain?: Node;
  /** The id under which the screen receives the gain reduction. */
  gainReduction?: string;
}

export function dynamicEq(options: DynamicEqOptions = {}): Node {
  return block('dynamicEq', options);
}

export interface SaturatorOptions extends CommonOptions {
  /** 0 to 48 dB, default 6. */
  drive?: Setting<number> | Mod;
  /** Default "tanh". */
  curve?: Setting<'tanh' | 'tape' | 'tube' | 'hardClip' | 'fold'>;
  /** -100 to 100 %, default 0. */
  bias?: Setting<number> | Mod;
  /** -48 to 12 dB, default 0. */
  output?: Setting<number> | Mod;
  /** Default true. */
  compensate?: Setting<boolean>;
}

export function saturator(options: SaturatorOptions = {}): Node {
  return block('saturator', options);
}

export interface WaveshaperOptions extends CommonOptions {
  /** -4 to 4, default [-1,1]. */
  table?: readonly number[];
  /** 0 to 48 dB, default 0. */
  drive?: Setting<number> | Mod;
  /** -48 to 12 dB, default 0. */
  output?: Setting<number> | Mod;
}

export function waveshaper(options: WaveshaperOptions = {}): Node {
  return block('waveshaper', options);
}

export interface BitcrusherOptions extends CommonOptions {
  /** 1 to 24, default 24. */
  bits?: Setting<number> | Mod;
  /** 100 to 192000 Hz, default 192000. */
  rate?: Setting<number> | Mod;
  /** Default false. */
  dither?: Setting<boolean>;
  /** 0 to 100 %, default 100. */
  mix?: Setting<number> | Mod;
}

export function bitcrusher(options: BitcrusherOptions = {}): Node {
  return block('bitcrusher', options);
}

export interface DelayOptions extends CommonOptions {
  /** 1 to 10000 ms, default 375. */
  time?: Setting<number> | Beats | Mod;
  /** 1 to 10000 ms, default 375. */
  timeRight?: Setting<number> | Beats | Mod;
  /** Default true. */
  link?: Setting<boolean>;
  /** 0 to 110 %, default 35. */
  feedback?: Setting<number> | Mod;
  /** Default "stereo". */
  mode?: Setting<'stereo' | 'pingPong' | 'mono'>;
  /** 20 to 2000 Hz, default 20. */
  lowCut?: Setting<number> | Mod;
  /** 1000 to 20000 Hz, default 20000. */
  highCut?: Setting<number> | Mod;
  /** 0 to 100 %, default 0. */
  saturation?: Setting<number> | Mod;
  /** Default true. */
  limit?: Setting<boolean>;
  /** 0 to 100 %, default 0. */
  wow?: Setting<number> | Mod;
  /** 0 to 100 %, default 0. */
  flutter?: Setting<number> | Mod;
  /** Default "crossfade". */
  smoothing?: Setting<'interpolate' | 'crossfade' | 'pitch'>;
  /** 0 to 100 %, default 35. */
  mix?: Setting<number> | Mod;
}

export function delay(options: DelayOptions = {}): Node {
  return block('delay', options);
}

export interface ChorusOptions extends CommonOptions {
  /** 0.01 to 10 Hz, default 0.8. */
  rate?: Setting<number> | Beats | Mod;
  /** 0 to 10 ms, default 2. */
  depth?: Setting<number> | Mod;
  /** 1 to 40 ms, default 12. */
  delay?: Setting<number> | Mod;
  /** 1 to 4, default 2. */
  voices?: number;
  /** 0 to 180, default 90. */
  spread?: Setting<number> | Mod;
  /** 0 to 100 %, default 50. */
  mix?: Setting<number> | Mod;
}

export function chorus(options: ChorusOptions = {}): Node {
  return block('chorus', options);
}

export interface FlangerOptions extends CommonOptions {
  /** 0.01 to 10 Hz, default 0.25. */
  rate?: Setting<number> | Beats | Mod;
  /** 0.1 to 10 ms, default 1. */
  delay?: Setting<number> | Mod;
  /** 0 to 10 ms, default 3. */
  depth?: Setting<number> | Mod;
  /** -95 to 95 %, default 40. */
  feedback?: Setting<number> | Mod;
  /** 0 to 180, default 90. */
  spread?: Setting<number> | Mod;
  /** 0 to 100 %, default 50. */
  mix?: Setting<number> | Mod;
}

export function flanger(options: FlangerOptions = {}): Node {
  return block('flanger', options);
}

export interface PhaserOptions extends CommonOptions {
  /** 0.01 to 10 Hz, default 0.4. */
  rate?: Setting<number> | Beats | Mod;
  /** 50 to 10000 Hz, default 800. */
  frequency?: Setting<number> | Mod;
  /** 0 to 4, default 1.5. */
  depth?: Setting<number> | Mod;
  /** Default "4". */
  stages?: Setting<'2' | '4' | '6' | '8' | '12' | 2 | 4 | 6 | 8 | 12>;
  /** -95 to 95 %, default 30. */
  feedback?: Setting<number> | Mod;
  /** 0 to 180, default 90. */
  spread?: Setting<number> | Mod;
  /** 0 to 100 %, default 50. */
  mix?: Setting<number> | Mod;
}

export function phaser(options: PhaserOptions = {}): Node {
  return block('phaser', options);
}

export interface TremoloOptions extends CommonOptions {
  /** 0.01 to 40 Hz, default 5. */
  rate?: Setting<number> | Beats | Mod;
  /** 0 to 100 %, default 50. */
  depth?: Setting<number> | Mod;
  /** Default "sine". */
  shape?: Setting<'sine' | 'triangle' | 'square'>;
  /** 0 to 180, default 0. */
  spread?: Setting<number> | Mod;
}

export function tremolo(options: TremoloOptions = {}): Node {
  return block('tremolo', options);
}

export interface VibratoOptions extends CommonOptions {
  /** 0.1 to 14 Hz, default 5. */
  rate?: Setting<number> | Beats | Mod;
  /** 0 to 200 cents, default 20. */
  depth?: Setting<number> | Mod;
}

export function vibrato(options: VibratoOptions = {}): Node {
  return block('vibrato', options);
}

export interface RingModOptions extends CommonOptions {
  /** 0.1 to 10000 Hz, default 440. */
  frequency?: Setting<number> | Mod;
  /** 0 to 100 %, default 100. */
  mix?: Setting<number> | Mod;
}

export function ringMod(options: RingModOptions = {}): Node {
  return block('ringMod', options);
}

export interface FreqShiftOptions extends CommonOptions {
  /** -5000 to 5000 Hz, default 0. */
  shift?: Setting<number> | Mod;
  /** 0 to 95 %, default 0. */
  feedback?: Setting<number> | Mod;
  /** 0 to 100 %, default 100. */
  mix?: Setting<number> | Mod;
}

export function freqShift(options: FreqShiftOptions = {}): Node {
  return block('freqShift', options);
}

export interface RotaryOptions extends CommonOptions {
  /** Default "slow". */
  speed?: Setting<'stop' | 'slow' | 'fast'>;
  /** 25 to 400 %, default 100. */
  acceleration?: Setting<number>;
  /** -100 to 100 %, default 0. */
  balance?: Setting<number> | Mod;
  /** 0 to 100 %, default 50. */
  distance?: Setting<number> | Mod;
  /** 0 to 100 %, default 100. */
  mix?: Setting<number> | Mod;
}

export function rotary(options: RotaryOptions = {}): Node {
  return block('rotary', options);
}

export interface ReverbOptions extends CommonOptions {
  /** Default "hall". */
  algorithm?: Setting<'room' | 'hall' | 'plate' | 'spring'>;
  /** 0 to 100 %, default 50. */
  size?: Setting<number> | Mod;
  /** 0.1 to 30 s, default 2.5. */
  decay?: Setting<number> | Mod;
  /** 0 to 500 ms, default 10. */
  predelay?: Setting<number> | Beats | Mod;
  /** 1000 to 20000 Hz, default 8000. */
  damping?: Setting<number> | Mod;
  /** 25 to 200 %, default 100. */
  lowDecay?: Setting<number> | Mod;
  /** 0 to 100 %, default 70. */
  diffusion?: Setting<number> | Mod;
  /** 0 to 100 %, default 20. */
  modulation?: Setting<number> | Mod;
  /** 0 to 200 %, default 100. */
  width?: Setting<number> | Mod;
  /** 20 to 1000 Hz, default 20. */
  lowCut?: Setting<number> | Mod;
  /** 1000 to 20000 Hz, default 20000. */
  highCut?: Setting<number> | Mod;
  /** Default false. */
  freeze?: Setting<boolean>;
  /** 0 to 100 %, default 30. */
  mix?: Setting<number> | Mod;
}

export function reverb(options: ReverbOptions = {}): Node {
  return block('reverb', options);
}

export interface ConvolutionOptions extends CommonOptions {
  ir: ResourceRef;
  /** Default "zero", changes the latency. */
  latency?: Setting<'zero' | 'low' | 'efficient'>;
  /** 0 to 500 ms, default 0. */
  predelay?: Setting<number> | Beats;
  /** 0 to 90 %, default 0. */
  start?: Setting<number>;
  /** 1 to 100 %, default 100. */
  length?: Setting<number>;
  /** 50 to 200 %, default 100. */
  stretch?: Setting<number>;
  /** 20 to 1000 Hz, default 20. */
  lowCut?: Setting<number> | Mod;
  /** 1000 to 20000 Hz, default 20000. */
  highCut?: Setting<number> | Mod;
  /** Default true. */
  normalize?: Setting<boolean>;
  /** 0 to 100 %, default 100. */
  mix?: Setting<number> | Mod;
}

export function convolution(options: ConvolutionOptions): Node {
  return block('convolution', options);
}

export interface LfoOptions extends CommonOptions {
  /** Default "sine". */
  shape?: Setting<'sine' | 'triangle' | 'sawUp' | 'sawDown' | 'square'>;
  /** 0.01 to 40 Hz, default 1. */
  rate?: Setting<number> | Beats | Mod;
  /** 0 to 360, default 0. */
  phase?: Setting<number> | Mod;
  /** 1 to 99 %, default 50. */
  pulseWidth?: Setting<number> | Mod;
  /** Default true. */
  sync?: Setting<boolean>;
  /** The id under which the screen receives the value. Without it nothing is sent. */
  stream?: string;
}

export function lfo(options: LfoOptions = {}): Node {
  return block('lfo', options);
}

export interface EnvelopeOptions extends CommonOptions {
  /** 0 to 5000 ms, default 0. */
  delay?: Setting<number> | Beats | Mod;
  /** 0.1 to 10000 ms, default 5. */
  attack?: Setting<number> | Beats | Mod;
  /** 0 to 5000 ms, default 0. */
  hold?: Setting<number> | Beats | Mod;
  /** 1 to 20000 ms, default 200. */
  decay?: Setting<number> | Beats | Mod;
  /** 0 to 100 %, default 70. */
  sustain?: Setting<number> | Mod;
  /** 1 to 20000 ms, default 300. */
  release?: Setting<number> | Beats | Mod;
  /** -100 to 100 %, default 50. */
  curve?: Setting<number>;
  /** Default true. */
  retrigger?: Setting<boolean>;
  /** The id under which the screen receives the value. Without it nothing is sent. */
  stream?: string;
}

export function envelope(options: EnvelopeOptions = {}): Node {
  return block('envelope', options);
}

export interface EnvelopeFollowerOptions extends CommonOptions {
  /** Default "peak". */
  detector?: Setting<'peak' | 'rms'>;
  /** 0.1 to 500 ms, default 10. */
  attack?: Setting<number> | Mod;
  /** 1 to 5000 ms, default 150. */
  release?: Setting<number> | Mod;
  /** -96 to -6 dB, default -48. */
  floor?: Setting<number>;
  /** -48 to 24 dB, default 0. */
  ceiling?: Setting<number>;
  /** Heard by the detector instead of the input. */
  sidechain?: Node;
  /** The id under which the screen receives the value. Without it nothing is sent. */
  stream?: string;
}

export function envelopeFollower(options: EnvelopeFollowerOptions = {}): Node {
  return block('envelopeFollower', options);
}

export interface StepSequencerOptions extends CommonOptions {
  /** 1 to 32 steps, each -100 to 100 %. */
  steps?: readonly (Setting<number>)[];
  /** 0.05 to 50 Hz, default 8. */
  rate?: Setting<number> | Beats | Mod;
  /** 0 to 100 %, default 0. */
  glide?: Setting<number> | Mod;
  /** 0 to 75 %, default 0. */
  swing?: Setting<number> | Mod;
  /** Default true. */
  sync?: Setting<boolean>;
  /** The id under which the screen receives the value. Without it nothing is sent. */
  stream?: string;
}

export function stepSequencer(options: StepSequencerOptions = {}): Node {
  return block('stepSequencer', options);
}

export interface RandomOptions extends CommonOptions {
  /** Default "hold". */
  mode?: Setting<'hold' | 'smooth'>;
  /** 0.01 to 50 Hz, default 2. */
  rate?: Setting<number> | Beats | Mod;
  /** 0 to 65535, default 0. */
  seed?: number;
  /** The id under which the screen receives the value. Without it nothing is sent. */
  stream?: string;
}

export function random(options: RandomOptions = {}): Node {
  return block('random', options);
}

export interface MacroOptions extends CommonOptions {
  /** 0 to 100 %, default 0. */
  value?: Setting<number> | Mod;
  /** The id under which the screen receives the value. Without it nothing is sent. */
  stream?: string;
}

export function macro(options: MacroOptions = {}): Node {
  return block('macro', options);
}

export interface MidiSourceOptions extends CommonOptions {
  /** Default "velocity". */
  source?: 'velocity' | 'note' | 'gate' | 'cc' | 'aftertouch' | 'pitchBend';
  /** 0 to 127, default 1. */
  controller?: Setting<number>;
  /** 0 to 16, default 0. */
  channel?: Setting<number>;
  /** 0 to 500 ms, default 5. */
  smoothing?: Setting<number>;
  /** The id under which the screen receives the value. Without it nothing is sent. */
  stream?: string;
}

export function midiSource(options: MidiSourceOptions = {}): Node {
  return block('midiSource', options);
}

export interface VoiceOptions extends CommonOptions {
  /** Default "velocity". */
  source?: 'pitch' | 'velocity' | 'releaseVelocity' | 'gate' | 'pressure' | 'timbre' | 'random';
  /** The id under which the screen receives the value. Without it nothing is sent. */
  stream?: string;
}

export function voice(options: VoiceOptions = {}): Node {
  return block('voice', options);
}

export interface VocoderOptions extends CommonOptions {
  /** Default "16". */
  bands?: '8' | '16' | '24' | '32' | '40' | 8 | 16 | 24 | 32 | 40;
  /** 40 to 1000 Hz, default 100. */
  lowFrequency?: number;
  /** 2000 to 16000 Hz, default 8000. */
  highFrequency?: number;
  /** 25 to 200 %, default 100. */
  width?: Setting<number> | Mod;
  /** -24 to 24 semitones, default 0. */
  formant?: Setting<number> | Mod;
  /** 0.1 to 500 ms, default 5. */
  attack?: Setting<number> | Mod;
  /** 1 to 5000 ms, default 50. */
  release?: Setting<number> | Mod;
  /** 0 to 100 %, default 20. */
  sibilance?: Setting<number> | Mod;
  /** The carrier. White noise without it. */
  sidechain?: Node;
}

export function vocoder(options: VocoderOptions = {}): Node {
  return block('vocoder', options);
}

export interface PitchDetectOptions extends CommonOptions {
  /** Default "pitch". */
  source?: 'pitch' | 'confidence';
  /** Default "mid". */
  range?: 'low' | 'mid' | 'high';
  /** 0 to 100 %, default 80. */
  threshold?: Setting<number>;
  /** 0 to 500 ms, default 10. */
  glide?: Setting<number>;
  /** The id under which the screen receives the value. Without it nothing is sent. */
  stream?: string;
}

export function pitchDetect(options: PitchDetectOptions = {}): Node {
  return block('pitchDetect', options);
}

export interface PitchShiftOptions extends CommonOptions {
  /** -24 to 24 semitones, default 0. */
  semitones?: Setting<number> | Mod;
  /** -100 to 100 cents, default 0. */
  fine?: Setting<number> | Mod;
  /** Default "poly", changes the latency. */
  mode?: Setting<'poly' | 'mono' | 'instant'>;
  /** Default "mid", changes the latency. */
  range?: Setting<'low' | 'mid' | 'high'>;
  /** Default false. */
  preserveFormants?: Setting<boolean>;
}

export function pitchShift(options: PitchShiftOptions = {}): Node {
  return block('pitchShift', options);
}

export interface FormantShiftOptions extends CommonOptions {
  /** -12 to 12 semitones, default 0. */
  semitones?: Setting<number> | Mod;
  /** Default "mono", changes the latency. */
  mode?: Setting<'poly' | 'mono'>;
  /** Default "mid", changes the latency. */
  range?: Setting<'low' | 'mid' | 'high'>;
}

export function formantShift(options: FormantShiftOptions = {}): Node {
  return block('formantShift', options);
}

export interface PitchCorrectOptions extends CommonOptions {
  /** Default "C". */
  root?: Setting<'C' | 'C#' | 'D' | 'D#' | 'E' | 'F' | 'F#' | 'G' | 'G#' | 'A' | 'A#' | 'B'>;
  /** Default "chromatic". */
  scale?: Setting<'chromatic' | 'major' | 'minor' | 'harmonicMinor' | 'melodicMinor' | 'dorian' | 'phrygian' | 'lydian' | 'mixolydian' | 'locrian' | 'majorPentatonic' | 'minorPentatonic' | 'blues' | 'wholeTone'>;
  /** 0 to 500 ms, default 20. */
  speed?: Setting<number> | Mod;
  /** 0 to 100 %, default 100. */
  amount?: Setting<number> | Mod;
  /** 0 to 50 cents, default 0. */
  tolerance?: Setting<number>;
  /** 400 to 480 Hz, default 440. */
  reference?: Setting<number>;
  /** Default "mid", changes the latency. */
  range?: Setting<'low' | 'mid' | 'high'>;
}

export function pitchCorrect(options: PitchCorrectOptions = {}): Node {
  return block('pitchCorrect', options);
}

export interface GranularOptions extends CommonOptions {
  /** 5 to 500 ms, default 80. */
  size?: Setting<number> | Beats | Mod;
  /** 0.5 to 200 Hz, default 25. */
  density?: Setting<number> | Beats | Mod;
  /** 0 to 2000 ms, default 0. */
  position?: Setting<number> | Beats | Mod;
  /** 0 to 500 ms, default 20. */
  positionJitter?: Setting<number> | Mod;
  /** -24 to 24 semitones, default 0. */
  pitch?: Setting<number> | Mod;
  /** 0 to 12 semitones, default 0. */
  pitchJitter?: Setting<number> | Mod;
  /** 0 to 100 %, default 0. */
  timingJitter?: Setting<number> | Mod;
  /** 0 to 100 %, default 50. */
  spread?: Setting<number> | Mod;
  /** 0 to 100 %, default 0. */
  reverse?: Setting<number> | Mod;
  /** Default "hann". */
  shape?: Setting<'hann' | 'triangle' | 'flat'>;
  /** Default false. */
  freeze?: Setting<boolean>;
  /** 0 to 65535, default 0. */
  seed?: number;
}

export function granular(options: GranularOptions = {}): Node {
  return block('granular', options);
}

export interface SpectralOptions extends CommonOptions {
  /** Default "2048", changes the latency. */
  fftSize?: Setting<'1024' | '2048' | '4096' | '8192' | 1024 | 2048 | 4096 | 8192>;
  /** -120 to 0 dB, default -120. */
  threshold?: Setting<number> | Mod;
  /** 0 to 120 dB, default 60. */
  reduction?: Setting<number> | Mod;
  /** 0 to 5000 ms, default 0. */
  blur?: Setting<number> | Mod;
  /** Default false. */
  freeze?: Setting<boolean>;
}

export function spectral(options: SpectralOptions = {}): Node {
  return block('spectral', options);
}

export interface OscillatorOptions extends CommonOptions {
  /** -48 to 48 semitones, default 0. */
  transpose?: Setting<number> | Mod;
  /** -100 to 100 cents, default 0. */
  fine?: Setting<number> | Mod;
  /** Default true. */
  keyTrack?: Setting<boolean>;
  /** -120 to 12 dB, default -12. */
  level?: Setting<number> | Mod;
  /** Default "saw". */
  shape?: Setting<'sine' | 'triangle' | 'saw' | 'square'>;
  /** 1 to 99 %, default 50. */
  pulseWidth?: Setting<number> | Mod;
  /** 0 to 360, default 0. */
  phase?: Setting<number>;
  /** Default false. */
  randomPhase?: Setting<boolean>;
  /** 1 to 8, default 1. */
  unison?: number;
  /** 0 to 100 cents, default 20. */
  detune?: Setting<number> | Mod;
  /** 0 to 100 %, default 50. */
  spread?: Setting<number> | Mod;
}

export function oscillator(options: OscillatorOptions = {}): Node {
  return block('oscillator', options);
}

export interface WavetableOptions extends CommonOptions {
  /** -48 to 48 semitones, default 0. */
  transpose?: Setting<number> | Mod;
  /** -100 to 100 cents, default 0. */
  fine?: Setting<number> | Mod;
  /** Default true. */
  keyTrack?: Setting<boolean>;
  /** -120 to 12 dB, default -12. */
  level?: Setting<number> | Mod;
  table: ResourceRef;
  /** 0 to 100 %, default 0. */
  position?: Setting<number> | Mod;
  /** 0 to 360, default 0. */
  phase?: Setting<number>;
  /** Default false. */
  randomPhase?: Setting<boolean>;
  /** 1 to 8, default 1. */
  unison?: number;
  /** 0 to 100 cents, default 20. */
  detune?: Setting<number> | Mod;
  /** 0 to 100 %, default 50. */
  spread?: Setting<number> | Mod;
}

export function wavetable(options: WavetableOptions): Node {
  return block('wavetable', options);
}

export interface FmOptions extends CommonOptions {
  /** -48 to 48 semitones, default 0. */
  transpose?: Setting<number> | Mod;
  /** -100 to 100 cents, default 0. */
  fine?: Setting<number> | Mod;
  /** Default true. */
  keyTrack?: Setting<boolean>;
  /** -120 to 12 dB, default -12. */
  level?: Setting<number> | Mod;
  /** Default "1". */
  algorithm?: Setting<'1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8>;
  /** 0.125 to 32 ratio, default 1. */
  ratio1?: Setting<number> | Mod;
  /** 0.125 to 32 ratio, default 1. */
  ratio2?: Setting<number> | Mod;
  /** 0.125 to 32 ratio, default 1. */
  ratio3?: Setting<number> | Mod;
  /** 0.125 to 32 ratio, default 1. */
  ratio4?: Setting<number> | Mod;
  /** 0 to 100 %, default 100. */
  level1?: Setting<number> | Mod;
  /** 0 to 100 %, default 0. */
  level2?: Setting<number> | Mod;
  /** 0 to 100 %, default 0. */
  level3?: Setting<number> | Mod;
  /** 0 to 100 %, default 0. */
  level4?: Setting<number> | Mod;
  /** 0 to 100 %, default 0. */
  feedback?: Setting<number> | Mod;
}

export function fm(options: FmOptions = {}): Node {
  return block('fm', options);
}

export interface NoiseOptions extends CommonOptions {
  /** Default "white". */
  color?: Setting<'white' | 'pink' | 'brown'>;
  /** -120 to 12 dB, default -12. */
  level?: Setting<number> | Mod;
  /** Default true. */
  stereo?: Setting<boolean>;
  /** 0 to 65535, default 0. */
  seed?: number;
}

export function noise(options: NoiseOptions = {}): Node {
  return block('noise', options);
}

export interface SamplerZone {
  sample?: ResourceRef;
  /** 0 to 127, default 60. */
  root?: number;
  /** 0 to 127, default 0. */
  keyLow?: number;
  /** 0 to 127, default 127. */
  keyHigh?: number;
  /** 1 to 127, default 1. */
  velocityLow?: number;
  /** 1 to 127, default 127. */
  velocityHigh?: number;
  /** -60 to 24 dB, default 0. */
  gain?: Setting<number>;
}

export interface SamplerOptions extends CommonOptions {
  /** 1 to 64 zones. */
  zones?: readonly SamplerZone[];
  /** -48 to 48 semitones, default 0. */
  transpose?: Setting<number> | Mod;
  /** -100 to 100 cents, default 0. */
  fine?: Setting<number> | Mod;
  /** Default true. */
  keyTrack?: Setting<boolean>;
  /** -120 to 12 dB, default -12. */
  level?: Setting<number> | Mod;
  /** Default "normal". */
  playback?: Setting<'normal' | 'loop' | 'oneShot'>;
  /** 0 to 100 %, default 0. */
  start?: Setting<number>;
  /** 0 to 100 %, default 0. */
  loopStart?: Setting<number>;
  /** 0 to 100 %, default 100. */
  loopEnd?: Setting<number>;
  /** 0 to 500 ms, default 10. */
  loopCrossfade?: Setting<number>;
  /** Default false. */
  reverse?: Setting<boolean>;
}

export function sampler(options: SamplerOptions = {}): Node {
  return block('sampler', options);
}

export interface ArpeggiatorOptions extends CommonOptions {
  /** Default "up". */
  pattern?: Setting<'up' | 'down' | 'upDown' | 'played' | 'random' | 'chord'>;
  /** 0.1 to 50 Hz, default 8. */
  rate?: Setting<number> | Beats;
  /** 1 to 4, default 1. */
  octaves?: Setting<number>;
  /** 1 to 200 %, default 50. */
  gate?: Setting<number>;
  /** 0 to 75 %, default 0. */
  swing?: Setting<number>;
  /** Default false. */
  hold?: Setting<boolean>;
  /** Default true. */
  sync?: Setting<boolean>;
  /** 0 to 65535, default 0. */
  seed?: number;
}

export function arpeggiator(options: ArpeggiatorOptions = {}): Node {
  return block('arpeggiator', options);
}

export interface ChordOptions extends CommonOptions {
  /** 1 to 8 notes, each -48 to 48 semitones. */
  notes?: readonly (Setting<number>)[];
  /** 0 to 500 ms, default 0. */
  strum?: Setting<number>;
}

export function chord(options: ChordOptions = {}): Node {
  return block('chord', options);
}

export interface TransposeOptions extends CommonOptions {
  /** -48 to 48 semitones, default 0. */
  semitones?: Setting<number>;
}

export function transpose(options: TransposeOptions = {}): Node {
  return block('transpose', options);
}

export interface ScaleQuantizeOptions extends CommonOptions {
  /** Default "C". */
  root?: Setting<'C' | 'C#' | 'D' | 'D#' | 'E' | 'F' | 'F#' | 'G' | 'G#' | 'A' | 'A#' | 'B'>;
  /** Default "major". */
  scale?: Setting<'major' | 'minor' | 'harmonicMinor' | 'melodicMinor' | 'dorian' | 'phrygian' | 'lydian' | 'mixolydian' | 'locrian' | 'majorPentatonic' | 'minorPentatonic' | 'blues' | 'wholeTone'>;
  /** Default "nearest". */
  mode?: Setting<'nearest' | 'up' | 'down' | 'drop'>;
}

export function scaleQuantize(options: ScaleQuantizeOptions = {}): Node {
  return block('scaleQuantize', options);
}

export interface VelocityCurveOptions extends CommonOptions {
  /** -100 to 100 %, default 0. */
  curve?: Setting<number>;
  /** 1 to 127, default 1. */
  min?: Setting<number>;
  /** 1 to 127, default 127. */
  max?: Setting<number>;
}

export function velocityCurve(options: VelocityCurveOptions = {}): Node {
  return block('velocityCurve', options);
}

export interface NoteFilterOptions extends CommonOptions {
  /** 0 to 127, default 0. */
  keyLow?: Setting<number>;
  /** 0 to 127, default 127. */
  keyHigh?: Setting<number>;
  /** 1 to 127, default 1. */
  velocityLow?: Setting<number>;
  /** 1 to 127, default 127. */
  velocityHigh?: Setting<number>;
  /** 0 to 16, default 0. */
  channel?: Setting<number>;
}

export function noteFilter(options: NoteFilterOptions = {}): Node {
  return block('noteFilter', options);
}

export interface AnalyzerOptions extends CommonOptions {
  /** Default "2048". */
  fftSize?: '512' | '1024' | '2048' | '4096' | '8192' | '16384' | 512 | 1024 | 2048 | 4096 | 8192 | 16384;
  /** Default "hann". */
  window?: 'hann' | 'blackmanHarris' | 'flatTop';
  /** Default "50". */
  overlap?: '0' | '50' | '75' | 0 | 50 | 75;
  /** Default "mid". */
  channel?: 'mid' | 'side' | 'left' | 'right';
  /** 0 to 2000 ms, default 100. */
  average?: number;
  /** 0 to 6 dB, default 0. */
  slope?: number;
  /** The id under which the screen receives the data. The id of the node by default. */
  stream?: string;
}

export function analyzer(options: AnalyzerOptions = {}): Node {
  return block('analyzer', options);
}

export interface MeterOptions extends CommonOptions {
  /** Default false. */
  truePeak?: boolean;
  /** 50 to 3000 ms, default 300. */
  rmsWindow?: number;
  /** The id under which the screen receives the data. The id of the node by default. */
  stream?: string;
}

export function meter(options: MeterOptions = {}): Node {
  return block('meter', options);
}

export interface LoudnessOptions extends CommonOptions {
  /** Default false. */
  reset?: Setting<boolean>;
  /** The id under which the screen receives the data. The id of the node by default. */
  stream?: string;
}

export function loudness(options: LoudnessOptions = {}): Node {
  return block('loudness', options);
}

export interface ScopeOptions extends CommonOptions {
  /** 5 to 4000 ms, default 50. */
  length?: number;
  /** 64 to 4096, default 512. */
  points?: number;
  /** Default "rising". */
  trigger?: 'none' | 'rising' | 'beat';
  /** The id under which the screen receives the data. The id of the node by default. */
  stream?: string;
}

export function scope(options: ScopeOptions = {}): Node {
  return block('scope', options);
}

export interface CorrelationOptions extends CommonOptions {
  /** 50 to 1000 ms, default 300. */
  window?: number;
  /** 0 to 4096, default 1024. */
  points?: number;
  /** The id under which the screen receives the data. The id of the node by default. */
  stream?: string;
}

export function correlation(options: CorrelationOptions = {}): Node {
  return block('correlation', options);
}
