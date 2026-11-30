/**
 * The beat STANDARD: which beats are worth showing. Only meaningful beats, silence-aware, phonk-aware.
 *
 *   1. Percussive share of the song (a median-filter harmonic/percussive split, "HPSS"): voices and pads cannot create beats.
 *   2. Every beat of the grid is gated by: strength (>= 55 % of the song's median beat), loudness (not in silence, not in a
 *      break of 0.6 s or more), and, for phonk, a real kick/808 in the low band.
 *   3. The song's class sets how dense the beats are:
 *        FULL   kick-driven music           every beat that passes the gates
 *        PHONK  808 / cowbell music         only kick-locked beats
 *        SOFT   light percussion            1 beat in 2
 *        SPARSE almost no percussion        1 beat per bar (1 in 4), the strongest bar position
 *
 * Pure and deterministic. The class limits (-10 dB, -8.5 dB) and the gates come from the owner's reference detector run on 20 songs.
 */

import { createFft } from './fft.js';
import { kthSmallest } from './select.js';

export type BeatTier = 'full' | 'soft' | 'sparse' | 'phonk';

export const STANDARD = {
  /** Loudness below this (dB, relative to the song's 95th percentile) is silence: no beats at all. */
  silenceDb: -35,
  /** Loudness below this for at least `breakSeconds` is a musical break: beats are muted. */
  breakDb: -24,
  breakSeconds: 0.6,
  /** A beat must be at least this share of the song's median beat strength. */
  minRelativeStrength: 0.55,
  /** Percussive loudness (dB against the whole mix) under this is SPARSE (1 beat per bar), under `softDb` SOFT (1 in 2). */
  sparseDb: -10,
  softDb: -8.5,
  /** Words in a song's name that mark phonk / funk (808 and cowbell music). */
  phonkWords: ['montagem', 'phonk', 'funk', 'mandala', 'pegadora', 'pukare', 'sem demora'],
} as const;

export function isPhonkName(name: string | undefined): boolean {
  if (name === undefined) return false;
  const lower = name.toLowerCase();
  return STANDARD.phonkWords.some((word) => lower.includes(word));
}

/** The tier from the percussive loudness and the name. (Phonk by name only: the audio alone does not tell it apart reliably.) */
export function tierOf(percussiveDb: number, phonk: boolean): BeatTier {
  if (percussiveDb < STANDARD.sparseDb) return 'sparse';
  if (percussiveDb < STANDARD.softDb && !phonk) return 'soft';
  return phonk ? 'phonk' : 'full';
}

const HPSS_WINDOW = 1024;
const HPSS_HOP_SECONDS = 0.04;
const HPSS_TIME_KERNEL = 17;
const HPSS_FREQ_KERNEL = 21;

/** Running median of a sequence by keeping the window sorted (insert / remove by binary search): no sorting call, O(kernel) per step. */
function slidingMedian(input: Float32Array, kernel: number, out: Float32Array): void {
  const half = kernel >> 1;
  const sorted = new Float32Array(kernel + 2);
  let size = 0;
  const find = (value: number): number => {
    let low = 0;
    let high = size;
    while (low < high) {
      const mid = (low + high) >> 1;
      if ((sorted[mid] as number) < value) low = mid + 1;
      else high = mid;
    }
    return low;
  };
  const insert = (value: number): void => {
    const at = find(value);
    sorted.copyWithin(at + 1, at, size);
    sorted[at] = value;
    size += 1;
  };
  const remove = (value: number): void => {
    const at = find(value);
    sorted.copyWithin(at, at + 1, size);
    size -= 1;
  };
  const n = input.length;
  for (let i = 0; i < Math.min(n, half + 1); i += 1) insert(input[i] as number);
  for (let i = 0; i < n; i += 1) {
    out[i] = sorted[size >> 1] as number;
    const add = i + half + 1;
    const drop = i - half;
    if (add < n) insert(input[add] as number);
    if (drop >= 0) remove(input[drop] as number);
  }
}

/**
 * How much of the song is percussive, in dB against the whole mix (0 dB = all of it; typical music is -5 to -12).
 * Harmonic = median over time, percussive = median over frequency, then a soft mask P^2 / (H^2 + P^2).
 */
export async function percussiveDb(
  samples: Float32Array,
  sampleRate: number,
  options: { yieldNow?: () => Promise<void>; cancelled?: () => boolean } = {},
): Promise<number | undefined> {
  const hop = Math.max(1, Math.round(sampleRate * HPSS_HOP_SECONDS));
  const frames = Math.floor((samples.length - HPSS_WINDOW) / hop);
  if (frames < HPSS_TIME_KERNEL * 2) return undefined;
  const bins = HPSS_WINDOW / 2;
  const fft = createFft(HPSS_WINDOW);
  const window = new Float32Array(HPSS_WINDOW);
  for (let i = 0; i < HPSS_WINDOW; i += 1) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (HPSS_WINDOW - 1));
  // Magnitudes, frame-major then bin-major copies for the two median directions.
  const byFrame = new Float32Array(frames * bins);
  const re = new Float32Array(HPSS_WINDOW);
  const im = new Float32Array(HPSS_WINDOW);
  for (let f = 0; f < frames; f += 1) {
    const base = f * hop;
    for (let i = 0; i < HPSS_WINDOW; i += 1) {
      re[i] = (samples[base + i] as number) * (window[i] as number);
      im[i] = 0;
    }
    fft(re, im);
    for (let k = 0; k < bins; k += 1) byFrame[f * bins + k] = Math.hypot(re[k] as number, im[k] as number);
    if (options.yieldNow !== undefined && f % 120 === 119) {
      await options.yieldNow();
      if (options.cancelled?.() === true) return undefined;
    }
  }
  const harmonic = new Float32Array(frames * bins);
  const track = new Float32Array(frames);
  const medianOut = new Float32Array(frames);
  for (let k = 1; k < bins; k += 1) {
    for (let f = 0; f < frames; f += 1) track[f] = byFrame[f * bins + k] as number;
    slidingMedian(track, HPSS_TIME_KERNEL, medianOut);
    for (let f = 0; f < frames; f += 1) harmonic[f * bins + k] = medianOut[f] as number;
    if (options.yieldNow !== undefined && k % 64 === 63) {
      await options.yieldNow();
      if (options.cancelled?.() === true) return undefined;
    }
  }
  let whole = 1e-12;
  let percussive = 0;
  const row = new Float32Array(bins);
  const rowMedian = new Float32Array(bins);
  for (let f = 0; f < frames; f += 1) {
    for (let k = 0; k < bins; k += 1) row[k] = byFrame[f * bins + k] as number;
    slidingMedian(row, HPSS_FREQ_KERNEL, rowMedian);
    for (let k = 1; k < bins; k += 1) {
      const s = row[k] as number;
      const p = rowMedian[k] as number;
      const h = harmonic[f * bins + k] as number;
      const share = (p * p) / (h * h + p * p + 1e-12);
      whole += s * s;
      percussive += share * share * s * s;
    }
    if (options.yieldNow !== undefined && f % 200 === 199) {
      await options.yieldNow();
      if (options.cancelled?.() === true) return undefined;
    }
  }
  return 10 * Math.log10(percussive / whole + 1e-9);
}

export interface StandardInput {
  /** Loudness per analysis frame (RMS) and the frame rate; frame `i` is at `i / frameRate` seconds. */
  readonly loudness: Float32Array;
  readonly frameRate: number;
  /** The beat grid (seconds) with strengths 0..1, and the song's low-band onset strength per frame (for phonk). */
  readonly beatTimes: Float32Array;
  readonly beatStrengths: Float32Array;
  readonly lowOnset: Float32Array;
  /** Seconds the beat times are shifted from the frame times (the onset delay), so a beat maps back to its frame. */
  readonly timeShift: number;
  readonly tier: BeatTier;
}

export interface StandardBeats {
  readonly times: Float32Array;
  readonly strengths: Float32Array;
  /** How many grid beats the gates and the tier removed (for the status line and tests). */
  readonly removedShare: number;
}

/** Marks frames in silence, and frames in a break (quiet for at least `breakSeconds`). */
export function quietMasks(loudness: Float32Array, frameRate: number): { silence: Uint8Array; hole: Uint8Array } {
  const n = loudness.length;
  const db = new Float32Array(n);
  for (let i = 0; i < n; i += 1) db[i] = 20 * Math.log10((loudness[i] as number) + 1e-9);
  const reference = n === 0 ? 0 : kthSmallest(db, Math.floor(n * 0.95));
  const silence = new Uint8Array(n);
  const hole = new Uint8Array(n);
  const quiet = new Uint8Array(n);
  for (let i = 0; i < n; i += 1) {
    const rel = (db[i] as number) - reference;
    if (rel < STANDARD.silenceDb) silence[i] = 1;
    if (rel < STANDARD.breakDb) quiet[i] = 1;
  }
  const minFrames = Math.round(STANDARD.breakSeconds * frameRate);
  let i = 0;
  while (i < n) {
    if (quiet[i] === 0) {
      i += 1;
      continue;
    }
    let j = i;
    while (j < n && quiet[j] === 1) j += 1;
    if (j - i >= minFrames) hole.fill(1, i, j);
    i = j;
  }
  return { silence, hole };
}

export function applyStandard(input: StandardInput): StandardBeats {
  const { beatTimes, beatStrengths, frameRate, tier } = input;
  const count = beatTimes.length;
  if (count === 0) return { times: new Float32Array(0), strengths: new Float32Array(0), removedShare: 0 };
  const { silence, hole } = quietMasks(input.loudness, frameRate);
  const median = kthSmallest(beatStrengths, count >> 1);
  const lowThreshold = input.lowOnset.length === 0 ? 0 : kthSmallest(input.lowOnset, Math.floor(input.lowOnset.length * 0.75));
  const kept: number[] = [];
  for (let b = 0; b < count; b += 1) {
    const frame = Math.max(0, Math.min(input.loudness.length - 1, Math.round(((beatTimes[b] as number) - input.timeShift) * frameRate)));
    if (silence[frame] === 1 || hole[frame] === 1) continue;
    if ((beatStrengths[b] as number) < STANDARD.minRelativeStrength * median) continue;
    if (tier === 'phonk') {
      let low = 0;
      const reach = Math.round(0.04 * frameRate);
      for (let k = Math.max(0, frame - reach); k <= Math.min(input.lowOnset.length - 1, frame + reach); k += 1) low = Math.max(low, input.lowOnset[k] as number);
      if (low < lowThreshold) continue;
    }
    kept.push(b);
  }
  const step = tier === 'sparse' ? 4 : tier === 'soft' ? 2 : 1;
  let chosen = kept;
  if (step > 1 && kept.length > 0) {
    // Keep the bar position (phase) with the strongest accents, thin to one beat per `step`.
    let bestPhase = 0;
    let bestSum = -1;
    for (let phase = 0; phase < step; phase += 1) {
      let sum = 0;
      for (let i = phase; i < kept.length; i += step) sum += beatStrengths[kept[i] as number] as number;
      if (sum > bestSum) {
        bestSum = sum;
        bestPhase = phase;
      }
    }
    chosen = [];
    for (let i = bestPhase; i < kept.length; i += step) chosen.push(kept[i] as number);
  }
  return {
    times: Float32Array.from(chosen, (b) => beatTimes[b] as number),
    strengths: Float32Array.from(chosen, (b) => beatStrengths[b] as number),
    removedShare: 1 - chosen.length / count,
  };
}
