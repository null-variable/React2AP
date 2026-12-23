/**
 * Where the build tool puts a function that learns of every part of a declaration while it is made. A global,
 * because the project can load another copy of the SDK than the one the build tool runs from.
 */
export const originHook = Symbol.for('react2ap.origin');

/** Lets the build tool, when it is running, note the line that made a part of the declaration. */
export function markOrigin<T extends object>(part: T): T {
  (globalThis as { [originHook]?: (part: object) => void })[originHook]?.(part);
  return part;
}
