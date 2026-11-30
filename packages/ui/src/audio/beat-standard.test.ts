import { describe, expect, it } from 'vitest';
import { applyStandard, isPhonkName, quietMasks, STANDARD, tierOf } from './beat-standard.js';

describe('classes', () => {
  it('splits by percussive loudness at -10 and -8.5 dB (the owner\'s reference limits), phonk by name only', () => {
    expect(tierOf(-11.9, false)).toBe('sparse'); // Sami Rose in the reference run
    expect(tierOf(-8.7, false)).toBe('soft'); // Swim
    expect(tierOf(-7.6, false)).toBe('full'); // Jersey club
    expect(tierOf(-9, true)).toBe('phonk');
    expect(tierOf(-11, true)).toBe('sparse'); // very little percussion beats the name
  });
  it('knows the phonk words in any case', () => {
    expect(isPhonkName('MONTAGEM PEGADORA Slowed')).toBe(true);
    expect(isPhonkName('Funk Mandala')).toBe(true);
    expect(isPhonkName('SEM DEMORA')).toBe(true);
    expect(isPhonkName('Chase Atlantic - Swim')).toBe(false);
    expect(isPhonkName(undefined)).toBe(false);
  });
});

/** 100 frames a second; loudness 1 everywhere except the quiet stretch. */
function loudness(seconds: number, quiet?: { from: number; to: number; level: number }): Float32Array {
  const out = new Float32Array(seconds * 100).fill(1);
  if (quiet !== undefined) out.fill(quiet.level, quiet.from * 100, quiet.to * 100);
  return out;
}

describe('quiet masks', () => {
  it('marks real silence, and breaks only when they last 0.6 s or more', () => {
    const l = loudness(20, { from: 5, to: 5.4, level: 0.02 }); // 0.4 s dip of -34 dB: a gap, not a break
    l.fill(0.02, 800, 900); // 1 s of -34 dB: a break (under -24 dB, not silence)
    l.fill(0.0005, 1200, 1300); // -66 dB: silence
    const { silence, hole } = quietMasks(l, 100);
    expect(hole[850]).toBe(1);
    expect(silence[850]).toBe(0);
    expect(silence[1250]).toBe(1);
    expect(hole[520]).toBe(0);
    expect(hole[100]).toBe(0);
  });
});

function grid(count: number, step: number): { times: Float32Array; strengths: Float32Array } {
  return { times: Float32Array.from({ length: count }, (_, i) => 1 + i * step), strengths: new Float32Array(count).fill(0.8) };
}

describe('applying the standard to a beat grid', () => {
  const base = { frameRate: 100, timeShift: 0, lowOnset: new Float32Array(0) };
  it('FULL keeps every beat that passes the gates, and drops beats in a break', () => {
    const g = grid(30, 0.5);
    const l = loudness(20, { from: 6, to: 9, level: 0.02 });
    const result = applyStandard({ ...base, ...{ loudness: l, beatTimes: g.times, beatStrengths: g.strengths }, tier: 'full' });
    expect(Array.from(result.times).filter((t) => t > 6.1 && t < 8.9)).toHaveLength(0);
    expect(result.times.length).toBe(30 - 6);
  });
  it('drops weak beats (under 55 % of the median strength)', () => {
    const g = grid(20, 0.5);
    g.strengths[3] = 0.2;
    g.strengths[10] = 0.3;
    const result = applyStandard({ ...base, loudness: loudness(15), beatTimes: g.times, beatStrengths: g.strengths, tier: 'full' });
    expect(result.times.length).toBe(18);
  });
  it('SOFT shows 1 beat in 2 and SPARSE 1 in 4, on the bar position with the strongest accents', () => {
    const g = grid(32, 0.5);
    for (let i = 0; i < 32; i += 4) g.strengths[i] = 1; // accents on every 4th beat
    const soft = applyStandard({ ...base, loudness: loudness(20), beatTimes: g.times, beatStrengths: g.strengths, tier: 'soft' });
    expect(soft.times.length).toBe(16);
    const sparse = applyStandard({ ...base, loudness: loudness(20), beatTimes: g.times, beatStrengths: g.strengths, tier: 'sparse' });
    expect(sparse.times.length).toBe(8);
    expect(Array.from(sparse.strengths).every((s) => s === 1)).toBe(true);
  });
  it('PHONK keeps only beats with a kick (a strong low-band onset) beside them', () => {
    const g = grid(20, 0.5);
    const low = new Float32Array(1500);
    low.fill(1, 1100); // a loud low-band tail keeps the 75th-percentile bar above the silent gaps
    for (let i = 0; i < 20; i += 2) low[Math.round((1 + i * 0.5) * 100)] = 5; // kicks on every other beat
    const result = applyStandard({ ...base, loudness: loudness(15), beatTimes: g.times, beatStrengths: g.strengths, lowOnset: low, tier: 'phonk' });
    expect(result.times.length).toBe(10);
  });
  it('handles no beats and constants', () => {
    expect(applyStandard({ ...base, loudness: loudness(5), beatTimes: new Float32Array(0), beatStrengths: new Float32Array(0), tier: 'full' }).times).toHaveLength(0);
    expect(STANDARD.silenceDb).toBe(-35);
  });
});
