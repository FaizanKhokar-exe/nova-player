import { describe, expect, it } from 'vitest';
import { DEFAULT_ACCENTS } from '../theme/palette.js';
import { createColourEase } from './colour-ease.js';

const red = { primary: { r: 220, g: 40, b: 40 }, secondary: { r: 200, g: 80, b: 30 }, highlight: { r: 250, g: 190, b: 60 } };

describe('colour ease', () => {
  it('fades a new palette in over about a second, never jumping', () => {
    const ease = createColourEase(DEFAULT_ACCENTS);
    ease.step(red, 16);
    expect(Math.abs(ease.shown[0].r - DEFAULT_ACCENTS.primary.r)).toBeLessThan(15); // one frame: barely moved
    for (let i = 0; i < 12; i += 1) ease.step(red, 16); // ~200 ms
    expect(ease.shown[0].r).toBeGreaterThan(DEFAULT_ACCENTS.primary.r + 30);
    expect(ease.shown[0].r).toBeLessThan(red.primary.r);
    for (let i = 0; i < 200; i += 1) ease.step(red, 16);
    expect(ease.shown[0].r).toBeCloseTo(red.primary.r, 0);
    expect(ease.shown[2].b).toBeCloseTo(red.highlight.b, 0);
  });
});
