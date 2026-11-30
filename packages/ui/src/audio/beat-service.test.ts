import { describe, expect, it, vi } from 'vitest';
import type { BeatMap } from './beat-map.js';
import { createBeatService } from './beat-service.js';

const MAP: BeatMap = {
  durationSeconds: 30, bpm: 120, confidence: 0.9, beatTimes: Float32Array.from([1, 1.5, 2]), beatStrengths: Float32Array.from([1, 1, 1]),
  pulseTimes: Float32Array.from([1, 1.5, 2]), pulseStrengths: Float32Array.from([1, 1, 1]), tier: 'full', percussiveDb: -7,
  hitTimes: new Float32Array(0), hitBands: new Uint8Array(0), hitStrengths: new Float32Array(0), energy: new Float32Array(8).fill(0.5), drops: [],
};
const signal = async () => ({ samples: new Float32Array(100), sampleRate: 16_000 });
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('beat service', () => {
  it('answers nothing until the analysis is done, then follows the song clock', async () => {
    let seconds = 0;
    const service = createBeatService({ heardSeconds: () => seconds, analyse: async () => MAP, yieldNow: async () => undefined });
    service.load('a', signal);
    expect(service.status().state).toBe('analysing');
    expect(service.frame(0)).toBeUndefined();
    await settle();
    expect(service.status()).toMatchObject({ state: 'ready', bpm: 120, grid: true });
    seconds = 0.99;
    service.frame(0);
    seconds = 1.01;
    expect(service.frame(16)?.beat).toBe(true);
  });

  it('does not analyse the same song twice, and forgets the oldest beyond its capacity', async () => {
    const analyse = vi.fn(async () => MAP);
    const service = createBeatService({ heardSeconds: () => 0, analyse, yieldNow: async () => undefined, capacity: 2 });
    for (const id of ['a', 'b', 'a', 'c', 'a']) { service.load(id, signal); await settle(); }
    expect(analyse).toHaveBeenCalledTimes(3); // a, b, c; the second and third "a" came from memory (b was dropped, not a)
    service.load('b', signal);
    await settle();
    expect(analyse).toHaveBeenCalledTimes(4);
  });

  it('a song that changes mid-analysis cancels the old work and never shows its map', async () => {
    const analyse = vi.fn(async (_s: unknown, o?: { cancelled?: () => boolean }) => { await settle(); return o?.cancelled?.() === true ? undefined : MAP; });
    const service = createBeatService({ heardSeconds: () => 0, analyse: analyse as never, yieldNow: async () => undefined });
    service.load('a', signal);
    service.load('b', async () => undefined);
    await settle();
    await settle();
    expect(service.status()).toMatchObject({ trackId: 'b', state: 'unavailable' });
    expect(service.frame(0)).toBeUndefined();
  });

  it('a song that cannot be analysed or decoded leaves the live detector in charge, without retrying', async () => {
    const analyse = vi.fn(async () => { throw new Error('decode'); });
    const service = createBeatService({ heardSeconds: () => 0, analyse: analyse as never, yieldNow: async () => undefined });
    service.load('x', signal);
    await settle();
    expect(service.status().state).toBe('unavailable');
    expect(service.frame(0)).toBeUndefined();
    service.load(undefined, signal);
    service.load('x', signal);
    await settle();
    expect(analyse).toHaveBeenCalledTimes(1);
  });

  it('tells listeners when the state changes', async () => {
    const service = createBeatService({ heardSeconds: () => 0, analyse: async () => MAP, yieldNow: async () => undefined });
    const listener = vi.fn();
    service.subscribe(listener);
    service.load('a', signal);
    await settle();
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
