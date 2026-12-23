import {
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from 'react';
import type { ParamId, ParamValue } from '../core/index.ts';
import {
  beginEdit,
  endEdit,
  getParameter,
  setParameter,
  setParameterNormalized,
} from '../parameters/index.ts';
import { numberToNormalized, rangeOf, stepOf, valueToNumber } from '../parameters/scale.ts';
import { useLatest } from './common.ts';
import { useParamState } from './parameter.ts';

export interface DragOptions {
  /** `vertical` by default. Up and right increase the value. */
  direction?: 'vertical' | 'horizontal' | 'both';
  /** The pixels from one end to the other. 200 by default. */
  sensitivity?: number;
  /** The key that makes movements 10 times finer. `shift` by default. */
  fineModifier?: 'shift' | 'alt' | 'meta' | null;
  resetOnDoubleClick?: boolean;
  wheel?: boolean;
}

/** What to spread onto the element. A `ref` or `style` of your own after it replaces the one in here. */
export interface DragBindProps {
  ref: (element: HTMLElement | null) => void;
  role: 'slider';
  tabIndex: number;
  style: CSSProperties;
  'aria-valuemin': number;
  'aria-valuemax': number;
  'aria-valuenow': number;
  'aria-valuetext': string;
  'aria-orientation': 'vertical' | 'horizontal';
  onPointerDown(event: PointerEvent<HTMLElement>): void;
  onPointerMove(event: PointerEvent<HTMLElement>): void;
  onPointerUp(event: PointerEvent<HTMLElement>): void;
  onPointerCancel(event: PointerEvent<HTMLElement>): void;
  onLostPointerCapture(event: PointerEvent<HTMLElement>): void;
  onKeyDown(event: KeyboardEvent<HTMLElement>): void;
  onDoubleClick(): void;
}

const defaults = {
  direction: 'vertical',
  sensitivity: 200,
  fineModifier: 'shift',
  resetOnDoubleClick: true,
  wheel: true,
} satisfies DragOptions;

/** The browser must neither scroll nor select text during a drag. */
const style: CSSProperties = { touchAction: 'none', userSelect: 'none', WebkitUserSelect: 'none' };

const keyStep = 0.01;
const pageStep = 0.1;
/** The share of the range for 100 pixels, which is about one notch of a mouse wheel. */
const wheelStep = 0.05;
const wheelPauseMs = 300;
const pixelsPerLine = 33;

const clamp = (share: number) => Math.min(Math.max(share, 0), 1);

type Modifiers = Pick<globalThis.MouseEvent, 'shiftKey' | 'altKey' | 'metaKey' | 'ctrlKey'>;

/** Turns a knob, a slider or anything else into a control of a parameter. */
export function useParameterDrag(
  id: ParamId,
  options: DragOptions = {},
): { value: number; normalized: number; dragging: boolean; bind: DragBindProps } {
  const { value, text, normalized, info } = useParamState(id);
  const [dragging, setDragging] = useState(false);
  const settings = { ...defaults, ...options };
  const latest = useLatest<Required<DragOptions>>(settings);
  const { finish, ...handlers } = useMemo(() => makeHandlers(id, latest, setDragging), [id, latest]);
  useEffect(() => finish, [finish]);
  const [min, max] = rangeOf(info);
  const number = valueToNumber(info, value);
  return {
    value: number,
    normalized,
    dragging,
    bind: {
      ...handlers,
      role: 'slider',
      tabIndex: 0,
      style,
      'aria-valuemin': min,
      'aria-valuemax': max,
      'aria-valuenow': number,
      'aria-valuetext': text,
      'aria-orientation': settings.direction === 'horizontal' ? 'horizontal' : 'vertical',
    },
  };
}

function makeHandlers(id: ParamId, options: RefObject<Required<DragOptions>>, setDragging: (is: boolean) => void) {
  // The positions are not rounded to the steps of the parameter, so that slow movements add up.
  let drag: { pointer: number; x: number; y: number; position: number } | undefined;
  let wheel = { time: -Infinity, position: 0 };
  let element: HTMLElement | null = null;

  const isFine = (event: Modifiers) => {
    const key = options.current.fineModifier;
    return key !== null && event[`${key}Key`];
  };

  const finish = () => {
    if (!drag) return;
    drag = undefined;
    setDragging(false);
    endEdit(id);
  };
  const finishPointer = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerId === drag?.pointer) finish();
  };

  const turnWheel = (event: WheelEvent) => {
    if (!options.current.wheel || drag) return;
    event.preventDefault();
    const { info, normalized } = getParameter(id);
    const [min, max] = rangeOf(info);
    // With shift, some systems turn the wheel sideways.
    const pixels = (event.deltaY || event.deltaX) * (event.deltaMode === 0 ? 1 : pixelsPerLine);
    // One notch is at least one step.
    const share = Math.max(wheelStep, stepOf(info) / (max - min)) * (isFine(event) ? 0.1 : 1);
    const start = event.timeStamp - wheel.time > wheelPauseMs ? normalized : wheel.position;
    wheel = { time: event.timeStamp, position: clamp(start - (pixels / 100) * share) };
    setParameterNormalized(id, wheel.position);
  };

  /** By steps when the parameter has them. */
  const move = (direction: 1 | -1, share: number, isSingle: boolean) => {
    const { info, value, normalized } = getParameter(id);
    const step = stepOf(info);
    if (step === 0) return setParameterNormalized(id, clamp(normalized + direction * share));
    const [min, max] = rangeOf(info);
    const steps = isSingle ? 1 : Math.max(1, Math.round(((max - min) * share) / step));
    const number = valueToNumber(info, value) + direction * steps * step;
    setParameterNormalized(id, numberToNormalized(info, number));
  };

  return {
    finish,
    // React listens to the wheel passively, which does not keep the page from scrolling.
    ref(next: HTMLElement | null) {
      element?.removeEventListener('wheel', turnWheel);
      element = next;
      element?.addEventListener('wheel', turnWheel, { passive: false });
    },
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (drag || event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      drag = {
        pointer: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        position: getParameter(id).normalized,
      };
      setDragging(true);
      beginEdit(id);
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      if (event.pointerId !== drag?.pointer) return;
      const { direction, sensitivity } = options.current;
      const right = direction === 'vertical' ? 0 : event.clientX - drag.x;
      const up = direction === 'horizontal' ? 0 : drag.y - event.clientY;
      drag.x = event.clientX;
      drag.y = event.clientY;
      if (right + up === 0) return;
      drag.position = clamp(drag.position + ((right + up) / sensitivity) * (isFine(event) ? 0.1 : 1));
      setParameterNormalized(id, drag.position);
    },
    onPointerUp: finishPointer,
    onPointerCancel: finishPointer,
    onLostPointerCapture: finishPointer,
    onKeyDown(event: KeyboardEvent<HTMLElement>) {
      const fine = isFine(event);
      const { fineModifier } = options.current;
      // The shortcuts of the host.
      if (event.ctrlKey || (event.altKey && fineModifier !== 'alt') || (event.metaKey && fineModifier !== 'meta')) return;
      const share = (step: number) => step * (fine ? 0.1 : 1);
      switch (event.key) {
        case 'ArrowUp':
        case 'ArrowRight':
          move(1, share(keyStep), true);
          break;
        case 'ArrowDown':
        case 'ArrowLeft':
          move(-1, share(keyStep), true);
          break;
        case 'PageUp':
          move(1, share(pageStep), false);
          break;
        case 'PageDown':
          move(-1, share(pageStep), false);
          break;
        case 'Home':
          setParameterNormalized(id, 0);
          break;
        case 'End':
          setParameterNormalized(id, 1);
          break;
        default:
          return;
      }
      event.preventDefault();
    },
    onDoubleClick() {
      if (!options.current.resetOnDoubleClick) return;
      beginEdit(id);
      setParameter(id, getParameter(id).info.default as ParamValue);
      endEdit(id);
    },
  };
}
