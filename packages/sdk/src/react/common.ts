import { useLayoutEffect, useRef, type RefObject } from 'react';
import { connect, getHello } from '../core/index.ts';

let problem: unknown;

/** Suspends the component until the engine answers. Throws when there is no engine. */
export function waitForHello(): void {
  if (getHello()) {
    problem = undefined;
    return;
  }
  if (problem) throw problem;
  throw connect().then(
    () => {},
    (error: unknown) => {
      problem = error;
    },
  );
}

/** Lets a subscription call the function of the last render. */
export function useLatest<T>(value: T): RefObject<T> {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}
