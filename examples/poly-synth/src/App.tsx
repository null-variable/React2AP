import { useRef } from 'react';
import type { ParamId } from '@react2ap/sdk';
import { useMeter, useParameter, useParameterDrag } from '@react2ap/sdk/react';

function Knob({ id, label }: { id: ParamId; label: string }) {
  const [, , { text }] = useParameter(id);
  const { normalized, bind } = useParameterDrag(id);
  return (
    <div className="knob">
      <span>{label}</span>
      {/* Adds dragging, the wheel, the keyboard and what screen readers need. */}
      <div className="dial" aria-label={label} {...bind}>
        <div className="pointer" style={{ transform: `rotate(${normalized * 270 - 135}deg)` }} />
      </div>
      <output>{text}</output>
    </div>
  );
}

function Shape() {
  const [shape, setShape, { options }] = useParameter('shape');
  return (
    <div className="shape" role="group" aria-label="Shape">
      {options.map((option) => (
        <button key={option} type="button" aria-pressed={option === shape} onClick={() => setShape(option)}>
          {option}
        </button>
      ))}
    </div>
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
      <Shape />
      <section>
        <Knob id="detune" label="Detune" />
        <Knob id="vibratoDepth" label="Vibrato" />
        <Knob id="cutoff" label="Cutoff" />
        <Knob id="resonance" label="Resonance" />
        <Knob id="sweepAmount" label="Sweep" />
        <Knob id="space" label="Space" />
      </section>
      <section>
        <Knob id="attack" label="Attack" />
        <Knob id="decay" label="Decay" />
        <Knob id="sustain" label="Sustain" />
        <Knob id="release" label="Release" />
        <Knob id="output" label="Output" />
      </section>
      <Level />
    </main>
  );
}
