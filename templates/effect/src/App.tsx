import { useRef } from 'react';
import { useMeter, useParameter } from '@react2ap/sdk/react';

function Slider({ id, label }: { id: 'frequency' | 'output'; label: string }) {
  const [, , { normalized, setNormalized, reset, text }] = useParameter(id);
  return (
    <label className="slider">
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

function Level() {
  const bar = useRef<HTMLDivElement>(null);
  // Called for every frame of data, without rendering the component again.
  useMeter('level', (data) => {
    if (!bar.current || !('peak' in data)) return;
    const share = 1 + Math.max(...data.peak) / 60;
    bar.current.style.transform = `scaleX(${Math.min(Math.max(share, 0), 1)})`;
  });
  return (
    <div className="level">
      <div ref={bar} />
    </div>
  );
}

export default function App() {
  return (
    <main>
      <Slider id="frequency" label="Frequency" />
      <Slider id="output" label="Output" />
      <Level />
    </main>
  );
}
