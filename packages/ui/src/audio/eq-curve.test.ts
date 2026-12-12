import { describe, expect, it } from 'vitest';
import { eqResponseDb, logFrequencies } from './eq-curve.js';

const flat = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
describe('the equaliser curve', () => {
  it('is flat for flat gains', () => {
    for (const db of eqResponseDb(flat, logFrequencies(40))) expect(Math.abs(db)).toBeLessThan(0.01);
  });
  it('a boost at 1 kHz peaks there at about the set gain and fades away from it', () => {
    const gains = [...flat];
    gains[5] = 6;
    const [at1k, at100, at10k] = eqResponseDb(gains, [1_000, 100, 10_000]) as [number, number, number];
    expect(at1k).toBeGreaterThan(5.5);
    expect(at1k).toBeLessThan(6.5);
    expect(Math.abs(at100)).toBeLessThan(1);
    expect(Math.abs(at10k)).toBeLessThan(1);
  });
  it('the end bands are shelves: a bass boost lifts everything below, a treble cut lowers everything above', () => {
    const bass = [...flat];
    bass[0] = 8;
    const [deep, mid] = eqResponseDb(bass, [20, 2_000]) as [number, number];
    expect(deep).toBeGreaterThan(6);
    expect(Math.abs(mid)).toBeLessThan(0.5);
    const treble = [...flat];
    treble[9] = -8;
    const [air, low] = eqResponseDb(treble, [20_000, 500]) as [number, number];
    expect(air).toBeLessThan(-6);
    expect(Math.abs(low)).toBeLessThan(0.5);
  });
  it('logFrequencies spans the axis', () => {
    const f = logFrequencies(5);
    expect(f[0]).toBeCloseTo(20);
    expect(f[4]).toBeCloseTo(20_000);
  });
});
