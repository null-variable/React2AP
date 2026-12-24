import { useRef } from 'react';
import type { ParamId } from '@react2ap/sdk';
import { useParameter, useSpectrum } from '@react2ap/sdk/react';

const width = 512;
const height = 140;
const floorDb = -90;
/** The lowest frequency in the picture is this share of the highest. */
const lowest = 1 / 1000;

function Spectrum() {
  const canvas = useRef<HTMLCanvasElement>(null);
  // Called for every frame of data, without rendering the component again.
  useSpectrum('spectrum', (levels) => {
    const context = canvas.current?.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, width, height);
    context.fillStyle = '#b48cff';
    for (let x = 0; x < width; ++x) {
      // A logarithmic scale gives every octave the same width.
      const bin = Math.round((levels.length - 1) * lowest ** (1 - x / (width - 1)));
      const share = Math.min(Math.max(1 - levels[bin]! / floorDb, 0), 1);
      context.fillRect(x, height * (1 - share), 1, height * share);
    }
  });
  return <canvas ref={canvas} width={width} height={height} aria-label="Spectrum" role="img" />;
}

function Slider({ id, label }: { id: ParamId; label: string }) {
  const [, , { normalized, setNormalized, reset, text }] = useParameter(id);
  return (
    <label>
      <span>{label}</span>
      <input
        type="range"
        min={0}
        max={1}
        step="any"
        value={normalized}
        aria-valuetext={text}
        onChange={(event) => setNormalized(event.target.valueAsNumber)}
        onDoubleClick={reset}
      />
      <output>{text}</output>
    </label>
  );
}

export default function App() {
  return (
    <main>
      <Spectrum />
      <Slider id="time" label="Time" />
      <Slider id="repeats" label="Repeats" />
      <Slider id="interval" label="Interval" />
      <Slider id="tone" label="Tone" />
      <Slider id="space" label="Space" />
      <Slider id="amount" label="Mix" />
      <Slider id="output" label="Output" />
    </main>
  );
}
