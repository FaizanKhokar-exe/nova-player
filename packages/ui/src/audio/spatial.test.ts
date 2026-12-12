import { describe, expect, it } from 'vitest';
import { ORBIT_RADIUS, SPATIAL_DEFAULT, SPATIAL_PRESETS, orbitPosition, roomImpulse, sanitizeSpatial, swingFor } from './spatial.js';

describe('8D settings', () => {
  it('turns anything into a valid config', () => {
    expect(sanitizeSpatial(undefined)).toEqual(SPATIAL_DEFAULT);
    expect(sanitizeSpatial({ enabled: true, secondsPerTurn: 1, width: 5, room: -3, direction: 'counter' })).toEqual({ enabled: true, secondsPerTurn: 3, width: 1, room: 0, direction: 'counter' });
    expect(sanitizeSpatial({ secondsPerTurn: 'x', width: NaN, direction: 'sideways' })).toEqual(SPATIAL_DEFAULT);
    expect(sanitizeSpatial({ secondsPerTurn: 999 }).secondsPerTurn).toBe(40);
  });
  it('every preset is inside the limits', () => {
    for (const preset of SPATIAL_PRESETS) expect(sanitizeSpatial({ ...preset })).toMatchObject({ secondsPerTurn: preset.secondsPerTurn, width: preset.width, room: preset.room });
  });
});

describe('the orbit', () => {
  const config = { ...SPATIAL_DEFAULT, secondsPerTurn: 10, width: 1 };
  it('starts in front, is at the right after a quarter turn, behind after half, and is back after a full turn', () => {
    const start = orbitPosition(config, 0);
    expect(start.x).toBeCloseTo(0);
    expect(start.z).toBeCloseTo(-ORBIT_RADIUS);
    expect(orbitPosition(config, 2.5).x).toBeCloseTo(ORBIT_RADIUS * swingFor(1));
    expect(orbitPosition(config, 5).z).toBeCloseTo(ORBIT_RADIUS);
    expect(orbitPosition(config, 10).x).toBeCloseTo(0);
    expect(orbitPosition(config, 10).z).toBeCloseTo(-ORBIT_RADIUS);
  });
  it('counter-clockwise goes to the left first, and the sound never leaves the radius (so it never gets louder)', () => {
    expect(orbitPosition({ ...config, direction: 'counter' }, 2.5).x).toBeLessThan(0);
    for (let t = 0; t < 10; t += 0.25) {
      const { x, z } = orbitPosition(config, t);
      expect(Math.hypot(x, z)).toBeLessThanOrEqual(ORBIT_RADIUS + 1e-9);
    }
  });
  it('a narrower width swings less to the sides but never collapses to mono', () => {
    expect(swingFor(0)).toBeCloseTo(0.35);
    expect(swingFor(1)).toBeCloseTo(1);
  });
});

describe('the room', () => {
  it('is two different, decaying, click-free channels', () => {
    const [left, right] = roomImpulse(48_000, 0.5);
    expect(left.length).toBe(24_000);
    expect(left).not.toEqual(right);
    expect(Math.abs(left[0] as number)).toBeLessThan(0.01);
    const energy = (data: Float32Array, from: number, to: number): number => data.slice(from, to).reduce((s, v) => s + v * v, 0);
    expect(energy(left, 0, 6_000)).toBeGreaterThan(energy(left, 18_000, 24_000) * 5);
    expect(roomImpulse(48_000, 0.5)[0]).toEqual(left); // the same room every time
  });
});
