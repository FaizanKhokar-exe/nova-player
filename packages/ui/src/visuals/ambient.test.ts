import { describe, expect, it } from 'vitest';
import { DEFAULT_ACCENTS } from '../theme/palette.js';
import { blobsOf, createAmbient, createColourEase, stepAmbient } from './ambient.js';

const red = { primary: { r: 220, g: 40, b: 40 }, secondary: { r: 200, g: 80, b: 30 }, highlight: { r: 250, g: 190, b: 60 } };

describe('ambient background', () => {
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

  it('drifts slowly: no blob moves more than a few percent in a second', () => {
    const s = createAmbient();
    const colours = createColourEase(DEFAULT_ACCENTS).shown;
    stepAmbient(s, { dtMs: 16, bass: 0.5, level: 0.5 });
    const a = blobsOf(s, colours, 1);
    for (let i = 0; i < 60; i += 1) stepAmbient(s, { dtMs: 16, bass: 0.5, level: 0.5 });
    const b = blobsOf(s, colours, 1);
    a.forEach((blob, i) => expect(Math.hypot(blob.x - (b[i]?.x ?? 0), blob.y - (b[i]?.y ?? 0))).toBeLessThan(0.18));
  });

  it('breathes with the bass over seconds (slow) and gets brighter with a louder passage', () => {
    const colours = createColourEase(DEFAULT_ACCENTS).shown;
    const quiet = createAmbient();
    const loud = createAmbient();
    for (let i = 0; i < 300; i += 1) {
      stepAmbient(quiet, { dtMs: 16, bass: 0, level: 0.05 });
      stepAmbient(loud, { dtMs: 16, bass: 1, level: 0.9 });
    }
    expect(blobsOf(loud, colours, 1)[0]?.alpha ?? 0).toBeGreaterThan((blobsOf(quiet, colours, 1)[0]?.alpha ?? 0) + 0.1);
    expect(blobsOf(loud, colours, 1)[0]?.radius ?? 0).toBeGreaterThan(blobsOf(quiet, colours, 1)[0]?.radius ?? 1);
    const one = createAmbient();
    stepAmbient(one, { dtMs: 16, bass: 1, level: 1 });
    expect(one.bass).toBeLessThan(0.05); // one loud frame barely moves it
  });

  it('gain 0 gives a still, dim wash with the base brightness only', () => {
    const colours = createColourEase(DEFAULT_ACCENTS).shown;
    const s = createAmbient();
    for (let i = 0; i < 300; i += 1) stepAmbient(s, { dtMs: 16, bass: 1, level: 1 });
    const off = blobsOf(s, colours, 0);
    expect(off[0]?.alpha ?? 1).toBeCloseTo(0.34, 2);
    expect(off[0]?.radius ?? 0).toBeCloseTo(0.62, 2);
  });
});
