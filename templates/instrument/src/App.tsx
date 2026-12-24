import { useRef } from 'react';
import { sendMidi } from '@react2ap/sdk/host';
import { useMeter, useParameter } from '@react2ap/sdk/react';

function Slider({ id, label }: { id: 'cutoff' | 'attack' | 'release' | 'output'; label: string }) {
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

function Key({ note, label }: { note: number; label: string }) {
  const isDown = useRef(false);
  // An event is [seconds, status, note, velocity].
  const press = () => {
    if (isDown.current) return;
    isDown.current = true;
    sendMidi([[0, 0x90, note, 100]]);
  };
  const release = () => {
    if (!isDown.current) return;
    isDown.current = false;
    sendMidi([[0, 0x80, note, 0]]);
  };
  return (
    <button
      type="button"
      onPointerDown={(event) => {
        // The release then arrives here even when the pointer has left the key.
        event.currentTarget.setPointerCapture(event.pointerId);
        press();
      }}
      onLostPointerCapture={release}
    >
      {label}
    </button>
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
      <Slider id="cutoff" label="Cutoff" />
      <Slider id="attack" label="Attack" />
      <Slider id="release" label="Release" />
      <Slider id="output" label="Output" />
      <div className="keys">
        <Key note={60} label="C" />
        <Key note={62} label="D" />
        <Key note={64} label="E" />
        <Key note={65} label="F" />
        <Key note={67} label="G" />
        <Key note={69} label="A" />
        <Key note={71} label="B" />
        <Key note={72} label="C" />
      </div>
      <Level />
    </main>
  );
}
