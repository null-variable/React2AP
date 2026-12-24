import { useParameter } from '@react2ap/sdk/react';

const patterns = [
  { value: 'up', label: 'Up' },
  { value: 'down', label: 'Down' },
  { value: 'upDown', label: 'Up and down' },
  { value: 'random', label: 'Random' },
] as const;

function Pattern() {
  const [pattern, setPattern] = useParameter('pattern');
  return (
    <div className="options" role="group" aria-label="Pattern">
      {patterns.map(({ value, label }) => (
        <button key={value} type="button" aria-pressed={value === pattern} onClick={() => setPattern(value)}>
          {label}
        </button>
      ))}
    </div>
  );
}

function Slider({ id, label }: { id: 'octaves' | 'gate' | 'semitones'; label: string }) {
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

export default function App() {
  return (
    <main>
      <Pattern />
      <Slider id="octaves" label="Octaves" />
      <Slider id="gate" label="Gate" />
      <Slider id="semitones" label="Transpose" />
    </main>
  );
}
