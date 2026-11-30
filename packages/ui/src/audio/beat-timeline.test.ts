import { describe, expect, it } from 'vitest';
import type { BeatMap } from './beat-map.js';
import { createTimeline } from './beat-timeline.js';

function map(over: Partial<BeatMap> = {}): BeatMap {
  return {
    durationSeconds: 20, bpm: 120, confidence: 0.9,
    beatTimes: Float32Array.from([1, 1.5, 2, 2.5, 3]), beatStrengths: Float32Array.from([1, 0.5, 1, 0.5, 1]),
    pulseTimes: Float32Array.from([1, 1.5, 2, 2.5, 3]), pulseStrengths: Float32Array.from([1, 0.5, 1, 0.5, 1]), tier: 'full', percussiveDb: -7,
    hitTimes: Float32Array.from([1, 1.25, 1.5]), hitBands: Uint8Array.from([0, 1, 2]), hitStrengths: Float32Array.from([0.9, 0.6, 0.4]),
    energy: Float32Array.from({ length: 80 }, (_, i) => (i < 40 ? 0.2 : 0.9)), drops: [10],
    ...over,
  };
}

/** Steps through [from, to] seconds at 60 fps and returns every frame. */
function run(timeline: ReturnType<typeof createTimeline>, from: number, to: number, startMs = 0) {
  const frames = [];
  for (let t = from, ms = startMs; t <= to + 1e-9; t += 1 / 60, ms += 1000 / 60) frames.push(timeline.advance(t, ms));
  return frames;
}

describe('beat timeline', () => {
  it('fires each grid beat exactly once, with its strength, and nothing in between', () => {
    const timeline = createTimeline(map());
    const frames = run(timeline, 0, 3.2);
    const beats = frames.filter((f) => f.beat);
    expect(beats).toHaveLength(5);
    expect(beats.map((f) => Math.round(f.strength * 10))).toEqual([10, 5, 10, 5, 10]);
    expect(frames.slice(0, 55).some((f) => f.beat)).toBe(false); // before 1.0 s: silence
  });

  it('keeps kick, snare and hat envelopes apart and lets them fall', () => {
    const timeline = createTimeline(map());
    const frames = run(timeline, 0, 2);
    const atKick = frames.find((f) => f.kick > 0.8);
    expect(atKick).toBeDefined();
    expect(atKick?.snare ?? 1).toBeLessThan(0.1);
    const last = frames[frames.length - 1];
    expect(last?.kick ?? 1).toBeLessThan(0.01);
    expect(frames.some((f) => f.snare > 0.5)).toBe(true);
    expect(frames.some((f) => f.hat > 0.3)).toBe(true);
  });

  it('decays by time, not by frame count: 30 fps and 120 fps fall alike', () => {
    const fall = (fps: number): number => {
      const timeline = createTimeline(map());
      let ms = 0;
      for (let t = 0; t <= 1.0; t += 1 / fps, ms += 1000 / fps) timeline.advance(t, ms);
      let value = 0;
      for (let t = 1.0 + 1 / fps; t <= 1.3; t += 1 / fps, ms += 1000 / fps) value = timeline.advance(t, ms).kick;
      return value;
    };
    // the hit is noticed on the first frame at or after it, so 30 fps may start up to 33 ms later: a small, bounded difference, not 4x
    expect(Math.abs(fall(30) - fall(120))).toBeLessThan(0.1);
  });

  it('a seek fires nothing for the skipped time and picks up the beats after it', () => {
    const timeline = createTimeline(map());
    run(timeline, 0, 0.5);
    const jumped = timeline.advance(2.9, 10_000);
    expect(jumped.beat).toBe(false);
    expect(jumped.kick).toBe(0);
    const after = run(timeline, 2.9, 3.2, 10_016);
    expect(after.filter((f) => f.beat)).toHaveLength(1);
  });

  it('a seek backwards starts over', () => {
    const timeline = createTimeline(map());
    run(timeline, 0, 3.2);
    timeline.advance(0.2, 5000);
    expect(run(timeline, 0.2, 1.2, 5016).filter((f) => f.beat)).toHaveLength(1);
  });

  it('only the map\'s meaningful beats (pulses) fire: a drum hit that is not one never does, and without a grid the tempo is 0', () => {
    const timeline = createTimeline(map({ confidence: 0.1, pulseTimes: Float32Array.from([1]), pulseStrengths: Float32Array.from([0.9]) }));
    const frames = run(timeline, 0, 3);
    expect(frames.filter((f) => f.beat)).toHaveLength(1);
    expect(frames.some((f) => f.snare > 0.5)).toBe(true); // the snare envelope still follows the real hit
    expect(frames.every((f) => f.bpm === 0)).toBe(true);
  });

  it('flags a drop as an impact that falls away, and reads the loudness of the part being played', () => {
    const timeline = createTimeline(map());
    const frames = run(timeline, 9, 12);
    expect(Math.max(...frames.map((f) => f.impact))).toBe(1);
    expect(frames[frames.length - 1]?.impact ?? 1).toBeLessThan(0.05);
    expect(timeline.advance(5, 20_000).intensity).toBeCloseTo(0.2, 1);
    expect(timeline.advance(15, 20_100).intensity).toBeCloseTo(0.9, 1);
  });

  it('survives an empty map', () => {
    const timeline = createTimeline(map({ pulseTimes: new Float32Array(0), pulseStrengths: new Float32Array(0), beatTimes: new Float32Array(0), beatStrengths: new Float32Array(0), hitTimes: new Float32Array(0), hitBands: new Uint8Array(0), hitStrengths: new Float32Array(0), energy: new Float32Array(0), drops: [] }));
    expect(run(timeline, 0, 2).every((f) => !f.beat && f.intensity === 0.5)).toBe(true);
  });
});
