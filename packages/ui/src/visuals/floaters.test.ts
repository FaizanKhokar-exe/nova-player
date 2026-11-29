import { describe, expect, it } from 'vitest';
import { createFloaters, floaterLook, stepFloaters } from './floaters.js';

const rng = (): (() => number) => { let n = 5; return () => { n = (n * 16807) % 2147483647; return n / 2147483647; }; };
const input = { dtMs: 16, energy: 0, bass: 0, treble: 0, gain: 1 };

describe('floating particles', () => {
  it('has three depth layers, mostly far ones, and a set of fine ones', () => {
    const f = createFloaters(120, rng());
    const far = Array.from(f.z).filter((z) => z < 0.42).length;
    const near = Array.from(f.z).filter((z) => z >= 0.75).length;
    expect(far).toBeGreaterThan(near);
    expect(near).toBeGreaterThan(5);
    expect(Array.from(f.fine).some((v) => v === 1)).toBe(true);
  });

  it('never births or removes anything: every particle stays on screen forever, however long it drifts', () => {
    const f = createFloaters(90, rng());
    for (let i = 0; i < 6000; i += 1) stepFloaters(f, { ...input, energy: 0.6 });
    for (let i = 0; i < f.count; i += 1) {
      expect(f.y[i]).toBeGreaterThanOrEqual(-0.04);
      expect(f.y[i]).toBeLessThanOrEqual(1.04);
      expect(f.x[i]).toBeGreaterThanOrEqual(-0.04);
      expect(f.x[i]).toBeLessThanOrEqual(1.04);
    }
  });

  it('drifts upward, faster for louder music and for nearer particles, and still drifts in silence', () => {
    const travel = (energy: number): number => {
      const f = createFloaters(60, rng());
      const before = Float32Array.from(f.y);
      for (let i = 0; i < 30; i += 1) stepFloaters(f, { ...input, energy });
      return Array.from(f.y).reduce((sum, y, i) => sum + Math.min(0.5, (before[i] as number) - y > 0 ? (before[i] as number) - y : 0), 0);
    };
    expect(travel(0)).toBeGreaterThan(0);
    expect(travel(1)).toBeGreaterThan(travel(0) * 1.5);
  });

  it('treble makes the finest particles twinkle but leaves the near ones alone; bass swells all a little', () => {
    const f = createFloaters(120, rng());
    const fine = Array.from(f.fine).indexOf(1);
    const coarse = Array.from(f.fine).findIndex((v, i) => v === 0 && (f.z[i] as number) > 0.75);
    const quietFine = floaterLook(f, fine).alpha;
    const quietRadius = floaterLook(f, coarse).radius;
    for (let i = 0; i < 40; i += 1) stepFloaters(f, { ...input, treble: 1, bass: 1 });
    expect(floaterLook(f, fine).alpha).toBeGreaterThan(quietFine * 2);
    expect(floaterLook(f, coarse).radius).toBeGreaterThan(quietRadius);
    expect(floaterLook(f, coarse).alpha).toBeLessThan(0.86);
  });

  it('is frame-rate independent', () => {
    const run = (fps: number): number => {
      const f = createFloaters(40, rng());
      for (let i = 0; i < fps * 2; i += 1) stepFloaters(f, { ...input, dtMs: 1000 / fps, energy: 0.5 });
      return Array.from(f.y).reduce((a, b) => a + b, 0);
    };
    expect(Math.abs(run(30) - run(120))).toBeLessThan(0.6);
  });

  it('shakes and flares only while a beat pulse is present, scaled by the strength setting, and is still in silence', () => {
    const quiet = createFloaters(60, rng());
    for (let i = 0; i < 30; i += 1) stepFloaters(quiet, input);
    expect(Math.hypot(floaterLook(quiet, 5, { beatStrength: 1 }).dx, floaterLook(quiet, 5, { beatStrength: 1 }).dy)).toBe(0);
    const hit = createFloaters(60, rng());
    for (let i = 0; i < 12; i += 1) stepFloaters(hit, { ...input, beat: 1, burst: 1 });
    const shaken = Array.from({ length: 60 }, (_, i) => Math.hypot(floaterLook(hit, i, { beatStrength: 1 }).dx, floaterLook(hit, i, { beatStrength: 1 }).dy));
    expect(Math.max(...shaken)).toBeGreaterThan(1.5);
    expect(Math.max(...shaken)).toBeLessThan(8); // restrained: a tremble, not a jump
    const off = Array.from({ length: 60 }, (_, i) => Math.hypot(floaterLook(hit, i, { beatStrength: 0 }).dx, floaterLook(hit, i, { beatStrength: 0 }).dy));
    expect(Math.max(...off)).toBe(0);
    const calm = floaterLook(quiet, 5, { beatStrength: 1, glow: 0.6 }).alpha;
    expect(floaterLook(hit, 5, { beatStrength: 1, glow: 0.6 }).alpha).toBeGreaterThan(calm * 1.5);
    expect(floaterLook(hit, 5, { beatStrength: 0, glow: 0.6 }).alpha).toBeLessThan(calm * 1.3);
  });

  it('the beat pulse lets go within about half a second', () => {
    const f = createFloaters(10, rng());
    for (let i = 0; i < 12; i += 1) stepFloaters(f, { ...input, beat: 1, burst: 1 });
    for (let i = 0; i < 40; i += 1) stepFloaters(f, input);
    expect(f.beat).toBeLessThan(0.02);
    expect(f.burst).toBeLessThan(0.25);
  });

  it('glow strength sets the baseline brightness and the halo; zero glow has no halo', () => {
    const f = createFloaters(30, rng());
    expect(floaterLook(f, 3, { glow: 0 }).halo).toBe(0);
    expect(floaterLook(f, 3, { glow: 1 }).alpha).toBeGreaterThan(floaterLook(f, 3, { glow: 0.2 }).alpha);
    expect(floaterLook(f, 3, { glow: 1 }).halo).toBeGreaterThan(floaterLook(f, 3, { glow: 0.3 }).halo);
  });
});
