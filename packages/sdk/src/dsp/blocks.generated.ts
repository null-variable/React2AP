// Generated from the engine's block catalog by scripts/generate-blocks.ts. Do not edit.
import type { Node } from '../core/index.ts';
import { type CommonOptions, block } from './block.ts';
import type { Beats, ResourceRef, Setting } from './setting.ts';

export interface GainOptions extends CommonOptions {
  /** -120 to 24 dB, default 0. */
  db?: Setting<number>;
}

export function gain(options: GainOptions = {}): Node {
  return block('gain', options);
}

export interface PanOptions extends CommonOptions {
  /** -100 to 100 %, default 0. */
  pan?: Setting<number>;
  /** Default "-3dB". */
  law?: Setting<'0dB' | '-3dB' | '-4.5dB' | '-6dB'>;
}

export function pan(options: PanOptions = {}): Node {
  return block('pan', options);
}

export interface StereoOptions extends CommonOptions {
  /** 0 to 200 %, default 100. */
  width?: Setting<number>;
  /** Default false. */
  swap?: Setting<boolean>;
  /** Default false. */
  mono?: Setting<boolean>;
  /** Default false. */
  bassMono?: Setting<boolean>;
  /** 20 to 500 Hz, default 120. */
  bassMonoFrequency?: Setting<number>;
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
  frequency?: Setting<number>;
  /** 0.1 to 18, default 0.707. */
  q?: Setting<number>;
  /** -30 to 30 dB, default 0. */
  gain?: Setting<number>;
  /** Default "12". */
  slope?: Setting<'6' | '12' | '24' | '36' | '48' | 6 | 12 | 24 | 36 | 48>;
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
  frequency?: Setting<number>;
  /** -30 to 30 dB, default 0. */
  gain?: Setting<number>;
  /** 0.1 to 18, default 0.707. */
  q?: Setting<number>;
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
  frequency?: Setting<number>;
  /** 0.1 to 18, default 0.707. */
  q?: Setting<number>;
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
  delay?: Setting<number> | Beats;
  /** -99 to 99 %, default 50. */
  feedback?: Setting<number>;
  /** Default "feedback". */
  mode?: Setting<'feedback' | 'feedforward'>;
  /** 200 to 20000 Hz, default 20000. */
  damping?: Setting<number>;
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
  morph?: Setting<number>;
  /** -12 to 12 semitones, default 0. */
  shift?: Setting<number>;
  /** 1 to 30, default 8. */
  q?: Setting<number>;
}

export function formantFilter(options: FormantFilterOptions = {}): Node {
  return block('formantFilter', options);
}

export interface CompressorOptions extends CommonOptions {
  /** -60 to 0 dB, default -18. */
  threshold?: Setting<number>;
  /** 1 to 100 ratio, default 4. */
  ratio?: Setting<number>;
  /** 0 to 24 dB, default 6. */
  knee?: Setting<number>;
  /** 0.01 to 500 ms, default 10. */
  attack?: Setting<number>;
  /** 1 to 5000 ms, default 150. */
  release?: Setting<number>;
  /** Default false. */
  autoRelease?: Setting<boolean>;
  /** -24 to 24 dB, default 0. */
  makeup?: Setting<number>;
  /** Default false. */
  autoMakeup?: Setting<boolean>;
  /** Default "feedforward". */
  topology?: Setting<'feedforward' | 'feedback'>;
  /** Default "peak". */
  detector?: Setting<'peak' | 'rms'>;
  /** 0 to 100 %, default 100. */
  stereoLink?: Setting<number>;
  /** 20 to 2000 Hz, default 20. */
  detectorLowCut?: Setting<number>;
  /** 1000 to 20000 Hz, default 20000. */
  detectorHighCut?: Setting<number>;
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
  release?: Setting<number>;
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
  threshold?: Setting<number>;
  /** 0 to 12 dB, default 3. */
  hysteresis?: Setting<number>;
  /** -80 to 0 dB, default -80. */
  range?: Setting<number>;
  /** 0.01 to 100 ms, default 0.5. */
  attack?: Setting<number>;
  /** 0 to 2000 ms, default 20. */
  hold?: Setting<number>;
  /** 1 to 5000 ms, default 100. */
  release?: Setting<number>;
  /** Default "gate". */
  mode?: Setting<'gate' | 'duck'>;
  /** Default "peak". */
  detector?: Setting<'peak' | 'rms'>;
  /** 0 to 100 %, default 100. */
  stereoLink?: Setting<number>;
  /** 20 to 2000 Hz, default 20. */
  detectorLowCut?: Setting<number>;
  /** 1000 to 20000 Hz, default 20000. */
  detectorHighCut?: Setting<number>;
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
  attack?: Setting<number>;
  /** -100 to 100 %, default 0. */
  sustain?: Setting<number>;
  /** 1 to 50 ms, default 10. */
  speed?: Setting<number>;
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
  frequency?: Setting<number>;
  /** 0.1 to 18, default 1. */
  q?: Setting<number>;
  /** -30 to 30 dB, default 0. */
  gain?: Setting<number>;
  /** -60 to 0 dB, default -24. */
  threshold?: Setting<number>;
  /** -24 to 24 dB, default -6. */
  range?: Setting<number>;
  /** 1 to 20 ratio, default 4. */
  ratio?: Setting<number>;
  /** 0.1 to 500 ms, default 5. */
  attack?: Setting<number>;
  /** 1 to 5000 ms, default 100. */
  release?: Setting<number>;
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
  drive?: Setting<number>;
  /** Default "tanh". */
  curve?: Setting<'tanh' | 'tape' | 'tube' | 'hardClip' | 'fold'>;
  /** -100 to 100 %, default 0. */
  bias?: Setting<number>;
  /** -48 to 12 dB, default 0. */
  output?: Setting<number>;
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
  drive?: Setting<number>;
  /** -48 to 12 dB, default 0. */
  output?: Setting<number>;
}

export function waveshaper(options: WaveshaperOptions = {}): Node {
  return block('waveshaper', options);
}

export interface BitcrusherOptions extends CommonOptions {
  /** 1 to 24, default 24. */
  bits?: Setting<number>;
  /** 100 to 192000 Hz, default 192000. */
  rate?: Setting<number>;
  /** Default false. */
  dither?: Setting<boolean>;
  /** 0 to 100 %, default 100. */
  mix?: Setting<number>;
}

export function bitcrusher(options: BitcrusherOptions = {}): Node {
  return block('bitcrusher', options);
}

export interface DelayOptions extends CommonOptions {
  /** 1 to 10000 ms, default 375. */
  time?: Setting<number> | Beats;
  /** 1 to 10000 ms, default 375. */
  timeRight?: Setting<number> | Beats;
  /** Default true. */
  link?: Setting<boolean>;
  /** 0 to 110 %, default 35. */
  feedback?: Setting<number>;
  /** Default "stereo". */
  mode?: Setting<'stereo' | 'pingPong' | 'mono'>;
  /** 20 to 2000 Hz, default 20. */
  lowCut?: Setting<number>;
  /** 1000 to 20000 Hz, default 20000. */
  highCut?: Setting<number>;
  /** 0 to 100 %, default 0. */
  saturation?: Setting<number>;
  /** Default true. */
  limit?: Setting<boolean>;
  /** 0 to 100 %, default 0. */
  wow?: Setting<number>;
  /** 0 to 100 %, default 0. */
  flutter?: Setting<number>;
  /** Default "crossfade". */
  smoothing?: Setting<'interpolate' | 'crossfade' | 'pitch'>;
  /** 0 to 100 %, default 35. */
  mix?: Setting<number>;
}

export function delay(options: DelayOptions = {}): Node {
  return block('delay', options);
}

export interface ReverbOptions extends CommonOptions {
  /** Default "hall". */
  algorithm?: Setting<'room' | 'hall' | 'plate' | 'spring'>;
  /** 0 to 100 %, default 50. */
  size?: Setting<number>;
  /** 0.1 to 30 s, default 2.5. */
  decay?: Setting<number>;
  /** 0 to 500 ms, default 10. */
  predelay?: Setting<number> | Beats;
  /** 1000 to 20000 Hz, default 8000. */
  damping?: Setting<number>;
  /** 25 to 200 %, default 100. */
  lowDecay?: Setting<number>;
  /** 0 to 100 %, default 70. */
  diffusion?: Setting<number>;
  /** 0 to 100 %, default 20. */
  modulation?: Setting<number>;
  /** 0 to 200 %, default 100. */
  width?: Setting<number>;
  /** 20 to 1000 Hz, default 20. */
  lowCut?: Setting<number>;
  /** 1000 to 20000 Hz, default 20000. */
  highCut?: Setting<number>;
  /** Default false. */
  freeze?: Setting<boolean>;
  /** 0 to 100 %, default 30. */
  mix?: Setting<number>;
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
  lowCut?: Setting<number>;
  /** 1000 to 20000 Hz, default 20000. */
  highCut?: Setting<number>;
  /** Default true. */
  normalize?: Setting<boolean>;
  /** 0 to 100 %, default 100. */
  mix?: Setting<number>;
}

export function convolution(options: ConvolutionOptions): Node {
  return block('convolution', options);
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
