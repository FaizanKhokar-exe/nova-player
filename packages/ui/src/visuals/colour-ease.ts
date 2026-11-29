import type { Accents, Rgb } from '../theme/palette.js';

/** A colour ease: a new song's palette fades in over about a second instead of cutting. Pure maths. */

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
