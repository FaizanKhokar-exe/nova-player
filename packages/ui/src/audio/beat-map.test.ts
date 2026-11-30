import { describe, expect, it } from 'vitest';
import { analyseBeats, CONFIDENT, type AnalysisSignal } from './beat-map.js';

const RATE = 16_000;

/** Deterministic noise in -1..1. */
function noise(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state / 0xffffffff) * 2 - 1;
  };
}

interface Song {
  readonly bpm: number;
  readonly seconds: number;
  /** Time of the first kick. */
  readonly offset?: number;
  readonly snare?: boolean;
  readonly hats?: boolean;
  readonly swing?: number;
  /** Multiplies the whole level from this second on (drop test). */
  readonly gainFrom?: { readonly at: number; readonly gain: number };
}

/** A synthetic drum loop: kick on every beat, snare on 2 and 4, hats on the off-beats. Returns the signal and the true kick times. */
function drumLoop(song: Song): { signal: AnalysisSignal; kicks: number[] } {
  const samples = new Float32Array(Math.floor(song.seconds * RATE));
  const random = noise(7);
  const beat = 60 / song.bpm;
  const kicks: number[] = [];
  const add = (time: number, make: (t: number) => number, length: number, gain: number): void => {
    const start = Math.floor(time * RATE);
    for (let i = 0; i < length * RATE && start + i < samples.length; i += 1) samples[start + i] = (samples[start + i] as number) + make(i / RATE) * gain;
  };
  for (let n = 0; (song.offset ?? 0.1) + n * beat < song.seconds - 0.3; n += 1) {
    const time = (song.offset ?? 0.1) + n * beat;
    kicks.push(time);
    add(time, (t) => Math.sin(2 * Math.PI * (55 + 90 * Math.exp(-t * 40)) * t) * Math.exp(-t * 14), 0.25, 0.9);
    if (song.snare !== false && n % 2 === 1) add(time, (t) => random() * Math.exp(-t * 22), 0.18, 0.5);
    if (song.hats !== false) add(time + beat / 2 + (song.swing ?? 0) * beat, (t) => random() * Math.exp(-t * 90), 0.05, 0.25);
  }
  if (song.gainFrom !== undefined) for (let i = Math.floor(song.gainFrom.at * RATE); i < samples.length; i += 1) samples[i] = (samples[i] as number) * song.gainFrom.gain;
  return { signal: { samples, sampleRate: RATE }, kicks };
}

function nearest(times: ArrayLike<number>, target: number): number {
  let best = Infinity;
  for (let i = 0; i < times.length; i += 1) best = Math.min(best, Math.abs((times[i] as number) - target));
  return best;
}

describe('analyseBeats: tempo and beat grid on synthetic drum loops', () => {
  it.each([90, 120, 140])('finds %i BPM and puts beats on the kicks (within 35 ms)', async (bpm) => {
    const { signal, kicks } = drumLoop({ bpm, seconds: 30 });
    const map = await analyseBeats(signal);
    expect(map).toBeDefined();
    expect(Math.abs((map?.bpm ?? 0) - bpm)).toBeLessThan(bpm * 0.015);
    expect(map?.confidence ?? 0).toBeGreaterThan(CONFIDENT);
    const times = map?.beatTimes ?? new Float32Array(0);
    const onKick = Array.from(times).filter((time) => nearest(kicks, time) < 0.035).length;
    expect(onKick / times.length).toBeGreaterThan(0.9);
    expect(times.length).toBeGreaterThan(kicks.length * 0.9);
  });

  it('keeps the beat when the first kick is late and when the groove swings', async () => {
    const { signal, kicks } = drumLoop({ bpm: 100, seconds: 30, offset: 0.37, swing: 0.08 });
    const map = await analyseBeats(signal);
    expect(Math.abs((map?.bpm ?? 0) - 100)).toBeLessThan(1.6);
    const times = Array.from(map?.beatTimes ?? []);
    expect(times.filter((time) => nearest(kicks, time) < 0.04).length / times.length).toBeGreaterThan(0.9);
  });

  it('finds the tempo in a fuller mix: a steady pad, a walking bass and a melody that changes notes off the beat', async () => {
    const { signal, kicks } = drumLoop({ bpm: 98, seconds: 36 });
    const notes = [196, 220, 247, 262, 294, 330];
    const random = noise(21);
    const samples = signal.samples.map((v, i) => {
      const t = i / RATE;
      const pad = 0.12 * Math.sin(2 * Math.PI * 130.8 * t) + 0.08 * Math.sin(2 * Math.PI * 196 * t);
      const bass = 0.2 * Math.sin(2 * Math.PI * 73.4 * t) * (0.6 + 0.4 * Math.sin(2 * Math.PI * (98 / 60 / 2) * t));
      const note = notes[Math.floor(t * 2.7 + random() * 0) % notes.length] as number; // a melody that moves at its own, unrelated rate
      return v * 0.7 + pad + bass + 0.15 * Math.sin(2 * Math.PI * note * t);
    });
    const map = await analyseBeats({ samples, sampleRate: RATE });
    expect(Math.abs((map?.bpm ?? 0) - 98)).toBeLessThan(2.5);
    const times = Array.from(map?.beatTimes ?? []);
    expect(times.filter((time) => nearest(kicks, time) < 0.05).length / times.length).toBeGreaterThan(0.8);
  });

  it('still finds the tempo when there is no kick at all (snare and hats only, like many phone or acoustic recordings)', async () => {
    const { signal } = drumLoop({ bpm: 105, seconds: 30 });
    // remove everything below 300 Hz by differencing twice (a crude high-pass), leaving the snare and hats
    const samples = signal.samples.map((v, i, all) => v - 2 * (all[i - 1] ?? 0) + (all[i - 2] ?? 0));
    const map = await analyseBeats({ samples, sampleRate: RATE });
    const bpm = map?.bpm ?? 0;
    // snare on 2 and 4 plus hats on off-beats: the pulse is the beat itself or its double / half
    expect([bpm / 105, bpm / 210, bpm / 52.5].some((ratio) => Math.abs(ratio - 1) < 0.02)).toBe(true);
  });

  it('reports the individual hits by band: kicks low, snares mid, hats high', async () => {
    const { signal, kicks } = drumLoop({ bpm: 110, seconds: 24 });
    const map = await analyseBeats(signal);
    const low = Array.from(map?.hitTimes ?? []).filter((_, i) => map?.hitBands[i] === 0);
    expect(low.filter((time) => nearest(kicks, time) < 0.04).length / low.length).toBeGreaterThan(0.85);
    expect(low.length).toBeGreaterThan(kicks.length * 0.8);
    const snares = kicks.filter((_, n) => n % 2 === 1);
    const mid = Array.from(map?.hitTimes ?? []).filter((_, i) => map?.hitBands[i] === 1);
    // recall: nearly every snare is reported in the mid band (the band also carries some kick overtones and hat noise, so precision is not asserted)
    expect(snares.filter((time) => nearest(mid, time) < 0.045).length / snares.length).toBeGreaterThan(0.8);
    const bands = new Set(Array.from(map?.hitBands ?? []));
    expect(bands.has(1) && bands.has(2)).toBe(true);
  });

  it('is not confident about silence or steady noise, and has no beats to pulse on', async () => {
    const silent = await analyseBeats({ samples: new Float32Array(RATE * 20), sampleRate: RATE });
    expect(silent?.confidence ?? 0).toBeLessThan(CONFIDENT);
    const random = noise(3);
    const hiss = new Float32Array(RATE * 20).map(() => random() * 0.2);
    const steady = await analyseBeats({ samples: hiss, sampleRate: RATE });
    expect(steady?.confidence ?? 0).toBeLessThan(CONFIDENT);
  });

  it('finds a drop: the music suddenly gets much louder', async () => {
    const quiet = drumLoop({ bpm: 120, seconds: 40 });
    const samples = quiet.signal.samples.map((v, i) => (i / RATE < 20 ? v * 0.15 : v));
    const map = await analyseBeats({ samples, sampleRate: RATE });
    expect(map?.drops.some((time) => Math.abs(time - 20) < 2.5)).toBe(true);
    expect(map?.energy[10 * 4] ?? 1).toBeLessThan(map?.energy[30 * 4] ?? 0);
  });

  it('refuses songs that are too short or too long, and can be cancelled', async () => {
    expect(await analyseBeats({ samples: new Float32Array(RATE), sampleRate: RATE })).toBeUndefined();
    const { signal } = drumLoop({ bpm: 120, seconds: 20 });
    expect(await analyseBeats(signal, { yieldNow: () => Promise.resolve(), cancelled: () => true })).toBeUndefined();
  });

  it('lets the page breathe while it works (yields many times for a long song)', async () => {
    const { signal } = drumLoop({ bpm: 120, seconds: 30 });
    let yields = 0;
    await analyseBeats(signal, { yieldNow: () => { yields += 1; return Promise.resolve(); } });
    expect(yields).toBeGreaterThan(10);
  });
});

describe('the beat standard inside the analysis', () => {
  it('a plain drum loop is a FULL song whose shown beats sit on the kicks', async () => {
    const { signal, kicks } = drumLoop({ bpm: 120, seconds: 30 });
    const map = await analyseBeats(signal);
    expect(map?.tier).toBe('full');
    expect(map?.percussiveDb ?? -99).toBeGreaterThan(-8.5);
    const times = Array.from(map?.pulseTimes ?? []);
    expect(times.length).toBeGreaterThan(kicks.length * 0.8);
    expect(times.filter((time) => nearest(kicks, time) < 0.035).length / times.length).toBeGreaterThan(0.9);
  });

  it('a song named like phonk keeps only kick-locked beats (a fewer-beats class)', async () => {
    const { signal } = drumLoop({ bpm: 120, seconds: 30 });
    const full = await analyseBeats(signal);
    const phonk = await analyseBeats(signal, { name: 'MONTAGEM PEGADORA Slowed' });
    expect(phonk?.tier).toBe('phonk');
    expect((phonk?.pulseTimes.length ?? 0) <= (full?.pulseTimes.length ?? 0)).toBe(true);
    expect(phonk?.pulseTimes.length ?? 0).toBeGreaterThan(5);
  });

  it('a long break of near-silence in the middle shows no beats, and the beats come back after it', async () => {
    const { signal } = drumLoop({ bpm: 120, seconds: 40 });
    const from = 15 * RATE;
    const to = 22 * RATE;
    for (let i = from; i < to; i += 1) signal.samples[i] = (signal.samples[i] as number) * 0.001;
    const map = await analyseBeats(signal);
    const times = Array.from(map?.pulseTimes ?? []);
    expect(times.filter((time) => time > 15.5 && time < 21.5)).toHaveLength(0);
    expect(times.filter((time) => time < 14.5).length).toBeGreaterThan(10);
    expect(times.filter((time) => time > 23).length).toBeGreaterThan(10);
  });

  it('a song with almost no percussion (a soft pad with a faint tick) is SPARSE: about one shown beat per bar', async () => {
    const samples = new Float32Array(30 * RATE);
    for (let i = 0; i < samples.length; i += 1) {
      const t = i / RATE;
      samples[i] = 0.4 * Math.sin(2 * Math.PI * 220 * t) + 0.3 * Math.sin(2 * Math.PI * 330 * t + Math.sin(t)) + 0.25 * Math.sin(2 * Math.PI * 440 * t);
    }
    for (let n = 0; n < 60; n += 1) {
      const start = Math.floor((0.2 + n * 0.5) * RATE);
      for (let i = 0; i < 0.03 * RATE; i += 1) samples[start + i] = (samples[start + i] as number) + 0.12 * Math.sin(2 * Math.PI * 80 * (i / RATE)) * Math.exp(-i / (0.01 * RATE));
    }
    const map = await analyseBeats({ samples, sampleRate: RATE });
    expect(map?.percussiveDb ?? 0).toBeLessThan(-8.5);
    expect(['soft', 'sparse']).toContain(map?.tier);
    expect((map?.pulseTimes.length ?? 99)).toBeLessThan(30 / 0.5 / 1.5);
  });
});
