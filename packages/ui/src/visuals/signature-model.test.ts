import { describe, expect, it } from 'vitest';
import { createSignature, MAX_WAVES, RING_POINTS, stepSignature, type SignatureInput } from './signature-model.js';

const M = 48;
const spectrum = (low: number, mid: number, high: number): Float32Array => Float32Array.from({ length: M }, (_, i) => (i < M * 0.34 ? low : i < M * 0.66 ? mid : high));
const base: SignatureInput = { dtMs: 16, spectrum: spectrum(0, 0, 0), bass: 0, mid: 0, treble: 0, level: 0, gain: 1, detail: 1, nowMs: 0 };
const average = (ring: Float32Array): number => ring.reduce((sum, v) => sum + v, 0) / ring.length;

function run(frames: number, make: (frame: number) => Partial<SignatureInput>, dt = 16) {
  const state = createSignature();
  let now = 0;
  for (let f = 0; f < frames; f += 1) stepSignature(state, { ...base, dtMs: dt, nowMs: (now += dt), ...make(f) });
  return state;
}

describe('orbital spectrum model', () => {
  it('each ring follows its own part of the spectrum: bass loud moves the bass ring most, treble the high ring', () => {
    const bassy = run(60, () => ({ spectrum: spectrum(0.9, 0.05, 0.02), bass: 0.9 }));
    expect(average(bassy.bassRing)).toBeGreaterThan(average(bassy.midRing) * 2);
    expect(average(bassy.bassRing)).toBeGreaterThan(average(bassy.highRing) * 2);
    const bright = run(60, () => ({ spectrum: spectrum(0.02, 0.05, 0.9), treble: 0.9 }));
    expect(average(bright.highRing)).toBeGreaterThan(average(bright.bassRing) * 2);
  });

  it('is left-right symmetric (low notes at the top, rising down both sides)', () => {
    const state = run(60, () => ({ spectrum: Float32Array.from({ length: M }, (_, i) => i / M) }));
    for (let i = 1; i < state.count / 2; i += 1) expect(state.midRing[i]).toBeCloseTo(state.midRing[state.count - i] as number, 5);
  });

  it('flows: a sudden loud passage takes a few frames to arrive and longer to leave, never a one-frame jump', () => {
    const state = createSignature();
    stepSignature(state, { ...base, spectrum: spectrum(1, 1, 1), bass: 1, nowMs: 16 });
    const first = average(state.bassRing);
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(0.45);
    for (let i = 0; i < 20; i += 1) stepSignature(state, { ...base, spectrum: spectrum(1, 1, 1), bass: 1, nowMs: 32 + i * 16 });
    const peak = average(state.bassRing);
    expect(peak).toBeGreaterThan(first * 1.5);
    for (let i = 0; i < 6; i += 1) stepSignature(state, { ...base, nowMs: 400 + i * 16 }); // ~100 ms of silence
    expect(average(state.bassRing)).toBeGreaterThan(peak * 0.4); // still falling, not gone
  });

  it('looks the same at 30 and 120 fps (time-based smoothing)', () => {
    const at = (fps: number): number => average(run(Math.round(fps * 0.3), () => ({ spectrum: spectrum(0.8, 0.3, 0.1), bass: 0.8 }), 1000 / fps).bassRing);
    expect(Math.abs(at(30) - at(120))).toBeLessThan(0.08);
  });

  it('breathes a little even in silence, and idles calmly without real audio', () => {
    const quiet = run(120, () => ({}));
    expect(average(quiet.midRing)).toBeGreaterThan(0.005);
    expect(average(quiet.midRing)).toBeLessThan(0.1);
    const idle = run(120, () => ({ synthetic: true }));
    expect(average(idle.bassRing)).toBeGreaterThan(0.03);
    expect(idle.waves).toHaveLength(0);
  });

  it('sends a wave out when the low end swells, not more than one per 450 ms, and never for a steady tone', () => {
    const pulsing = run(180, (f) => ({ spectrum: spectrum(0.9, 0.2, 0.1), bass: Math.floor(f / 15) % 2 === 0 ? 0.9 : 0.1 })); // ~2 Hz swell, 3 s
    expect(pulsing.waves.length + 0).toBeGreaterThan(0);
    let started = 0;
    const state = createSignature();
    let now = 0;
    for (let f = 0; f < 180; f += 1) {
      const before = state.waves.filter((w) => w.age === 0).length;
      stepSignature(state, { ...base, nowMs: (now += 16), spectrum: spectrum(0.9, 0.2, 0.1), bass: Math.floor(f / 15) % 2 === 0 ? 0.9 : 0.1 });
      if (state.waves.some((w) => w.age < 0.01) && before === 0) started += 1;
    }
    expect(started).toBeGreaterThan(2);
    expect(started).toBeLessThanOrEqual(Math.ceil((180 * 16) / 450));
    const steady = run(300, () => ({ spectrum: spectrum(0.7, 0.3, 0.1), bass: 0.7 }));
    expect(steady.waves.length).toBeLessThanOrEqual(1); // the first swell, then nothing while the tone just stays
    expect(steady.waves.every((w) => w.age > 0.3) || steady.waves.length === 0).toBe(true);
  });

  it('waves age out, are capped, and gain 0 (Off) starts none', () => {
    const state = run(40, (f) => ({ bass: f % 20 < 10 ? 1 : 0, spectrum: spectrum(1, 0, 0) }));
    expect(state.waves.length).toBeLessThanOrEqual(MAX_WAVES);
    for (let i = 0; i < 200; i += 1) stepSignature(state, { ...base, nowMs: 10_000 + i * 16 });
    expect(state.waves).toHaveLength(0);
    const off = run(120, (f) => ({ bass: f % 20 < 10 ? 1 : 0, spectrum: spectrum(1, 0, 0), gain: 0 }));
    expect(off.waves).toHaveLength(0);
    expect(average(off.bassRing)).toBeLessThan(0.06);
  });

  it('uses fewer points on a slow machine and always a multiple of 8', () => {
    const state = createSignature();
    stepSignature(state, { ...base, detail: 0.3 });
    expect(state.count).toBeLessThan(RING_POINTS);
    expect(state.count % 8).toBe(0);
    stepSignature(state, { ...base, detail: 1 });
    expect(state.count).toBe(RING_POINTS);
  });

  it('turns the three rings at different speeds, and faster for louder music', () => {
    const quiet = run(120, () => ({}));
    const loud = run(120, () => ({ level: 1, bass: 1, spectrum: spectrum(1, 1, 1) }));
    expect(loud.rotationBass).toBeGreaterThan(quiet.rotationBass);
    expect(loud.rotationHigh).toBeGreaterThan(loud.rotationBass);
  });
});
