import type { Accents, Rgb } from '../theme/palette.js';

/**
 * The ambient background: three large soft blobs of the artwork's own colours drifting slowly, plus a colour ease so that a new song
 * fades its palette in over about a second instead of cutting. Pure maths; the component paints it on a very small canvas that the
 * browser scales up, which is what makes it soft for free.
 */

export interface ColourEase {
  /** The colours currently shown. */
  readonly shown: [Rgb, Rgb, Rgb];
  step(target: Accents, dtMs: number): void;
}

export function createColourEase(start: Accents): ColourEase {
  const shown: [Rgb, Rgb, Rgb] = [{ ...start.primary }, { ...start.secondary }, { ...start.highlight }];
  return {
    shown,
    step(target, dtMs) {
      const k = 1 - Math.exp(-Math.max(0, Math.min(200, dtMs)) / 420);
      const goals = [target.primary, target.secondary, target.highlight] as const;
      for (let i = 0; i < 3; i += 1) {
        const now = shown[i] as Rgb;
        const goal = goals[i] as Rgb;
        shown[i] = { r: now.r + (goal.r - now.r) * k, g: now.g + (goal.g - now.g) * k, b: now.b + (goal.b - now.b) * k };
      }
    },
  };
}

export interface Blob {
  /** Centre and radius as fractions of the canvas width / height / larger side. */
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly alpha: number;
  readonly colour: Rgb;
}

export interface AmbientState {
  bass: number;
  energy: number;
  time: number;
}

export function createAmbient(): AmbientState {
  return { bass: 0, energy: 0, time: 0 };
}

export function stepAmbient(s: AmbientState, input: { dtMs: number; bass: number; level: number }): void {
  const dt = Math.max(0, Math.min(200, input.dtMs)) / 1000;
  const follow = (value: number, target: number, tau: number): number => value + (Math.max(0, Math.min(1, target)) - value) * (1 - Math.exp(-dt / tau));
  s.bass = follow(s.bass, input.bass, 0.9); // slow on purpose: the background breathes, it does not pulse
  s.energy = follow(s.energy, input.level, 1.6);
  s.time += dt * (0.7 + s.energy * 0.6);
}

/** Where the three blobs are and how bright. `gain` is the listener's intensity choice (0 = a still, dim wash). */
export function blobsOf(s: AmbientState, colours: readonly [Rgb, Rgb, Rgb], gain: number): Blob[] {
  const g = Math.max(0, Math.min(1.3, gain));
  const t = s.time;
  const swell = 1 + s.bass * 0.18 * g;
  const bright = 0.34 + s.energy * 0.22 * g;
  return [
    { x: 0.28 + 0.2 * Math.sin(t * 0.21), y: 0.32 + 0.18 * Math.cos(t * 0.17 + 1), radius: 0.62 * swell, alpha: bright, colour: colours[0] },
    { x: 0.74 + 0.18 * Math.cos(t * 0.19 + 2), y: 0.7 + 0.17 * Math.sin(t * 0.23 + 0.5), radius: 0.58 * swell, alpha: bright * 0.92, colour: colours[1] },
    { x: 0.52 + 0.24 * Math.sin(t * 0.13 + 4), y: 0.5 + 0.22 * Math.cos(t * 0.11 + 3), radius: 0.46 * (1 + s.bass * 0.1 * g), alpha: bright * 0.6, colour: colours[2] },
  ];
}
