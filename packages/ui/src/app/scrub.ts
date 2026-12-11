import { useSyncExternalStore } from 'react';

/**
 * The position (ms) the listener is dragging the seek bar to RIGHT NOW, or undefined when not dragging. The audio is only sought
 * when the drag is released, but anything that follows the song (the lyrics) follows this live, so it moves with the thumb.
 */
let current: number | undefined;
const listeners = new Set<() => void>();

export function setScrubMs(value: number | undefined): void {
  if (value === current) return;
  current = value;
  for (const listener of listeners) listener();
}

export function useScrubMs(): number | undefined {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
    () => undefined,
  );
}
