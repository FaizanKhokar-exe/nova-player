/**
 * Turns raw frequency data (an AnalyserNode's 0..255 bins) into the few numbers the visuals need: smoothed bass / mid /
 * treble levels, an overall level, and a BEAT flag. Pure and clock-injected, so it is unit-tested without Web Audio.
 *
 * Beat rule: the bass energy of this frame is compared with its own running average. A frame whose bass is clearly
 * above that average (ratio >= `sensitivity`) and above a floor, and at least `minGapMs` after the previous beat,
 * is a beat. This is the classic "energy vs local average" onset detector: cheap (O(bins)), and it adapts to quiet
 * and loud tracks alike because the reference is the track's own recent energy.
 */

import { kthSmallest } from './select.js';

export interface AudioLevels {
  /** 0..1, smoothed. */
  readonly bass: number;
  readonly mid: number;
  readonly treble: number;
  readonly level: number;
  /** True for exactly the frame a beat was detected. */
  readonly beat: boolean;
  /** 0..1 pulse that jumps to 1 on a beat and decays - convenient for scaling and glow. */
  readonly pulse: number;
  /** 0..1 how hard the last beat was (0 when `beat` is false). */
  readonly strength: number;
  /** 0..1 envelopes per drum voice: jump on a hit, fall by themselves. Same meaning from the beat map and from the live detector. */
  readonly kick: number;
  readonly snare: number;
  readonly hat: number;
  /** 1 at a drop (a sudden jump in loudness), then falls. Only the beat map knows about drops. */
  readonly impact: number;
  /** 0..1 how loud this part of the song is compared with its loudest parts. */
  readonly intensity: number;
  /** The individual drum hits that landed in this frame (0 low / kick, 1 mid / snare, 2 high / hat) - one entry per hit. */
  readonly hits: ReadonlyArray<{ readonly band: 0 | 1 | 2; readonly strength: number }>;
  /** Tempo when known, else 0. */
  readonly bpm: number;
  /** Where the beats come from: `map` = the analysed song (exact), `live` = guessed from the sound as it plays. */
  readonly source: 'map' | 'live';
}

export const SILENT_LEVELS: AudioLevels = { bass: 0, mid: 0, treble: 0, level: 0, beat: false, pulse: 0, strength: 0, kick: 0, snare: 0, hat: 0, impact: 0, intensity: 0, hits: [], bpm: 0, source: 'live' };

export interface BeatAnalyzerOptions {
  /** Bass must be this many times its running average. Default 1.16. */
  readonly sensitivity?: number;
  /** Shortest time between two beats (ms). Default 125 (up to 480 per minute). */
  readonly minGapMs?: number;
  /** Bass below this (0..1) never counts as a beat. Default 0.1. */
  readonly floor?: number;
  /** Seconds-ish memory of the running average, in frames. Default 30 (about 0.5 s at 60 fps). */
  readonly averageFrames?: number;
}

export interface BeatAnalyzer {
  /** `bins`: frequency data, low to high. `binHz`: width of one bin. `nowMs`: a monotonic clock. */
  analyze(bins: Uint8Array, binHz: number, nowMs: number): AudioLevels;
  reset(): void;
}

function bandAverage(bins: Uint8Array, binHz: number, fromHz: number, toHz: number): number {
  const from = Math.max(0, Math.floor(fromHz / binHz));
  const to = Math.min(bins.length, Math.max(from + 1, Math.ceil(toHz / binHz)));
  let sum = 0;
  for (let i = from; i < to; i += 1) sum += bins[i] as number;
  return sum / (to - from) / 255;
}

/** Below this loudest-band reading (0..1 of the analyser range) the track counts as silence: nothing is boosted and nothing beats. */
const SILENCE = 0.02;
/** Quietest tracks are lifted at most this much (about +18 dB). */
const MAX_GAIN = 8;
/** The peak follower forgets over roughly four seconds at 60 fps. */
const PEAK_FRAMES = 240;

export function createBeatAnalyzer(options: BeatAnalyzerOptions = {}): BeatAnalyzer {
  const sensitivity = options.sensitivity ?? 1.16;
  const minGapMs = options.minGapMs ?? 230;
  const floor = options.floor ?? 0.1;
  const window = Math.max(2, options.averageFrames ?? 30);

  let bass = 0;
  let mid = 0;
  let treble = 0;
  let average = 0;
  let midAverage = 0;
  let fluxAverage = 0;
  let peak = 0;
  let previous = new Uint8Array(0);
  let pulse = 0;
  let lastBeatMs = -Infinity;
  let lastMs: number | undefined;
  let frames = 0;
  let kickEnv = 0;
  let snareEnv = 0;
  let hatEnv = 0;
  let loudness = 0;
  const intervals: number[] = [];
  let gapEstimate: number | undefined;

  return {
    analyze(bins, binHz, nowMs) {
      // Auto-gain: a quiet or heavily compressed ("phone") recording sits low and flat in the analyser's range, so the
      // fixed floors below would never be reached. Everything is scaled so the track's own recent peak reads ~0.75 (loud tracks are left alone, never turned down).
      const loudest = Math.max(bandAverage(bins, binHz, 30, 150), bandAverage(bins, binHz, 150, 2_000), bandAverage(bins, binHz, 2_000, 12_000));
      if (frames === 0) peak = loudest; // start at this track's level, so the gain does not creep up and fake an onset
      // The gain comes from the peak BEFORE this frame, so a hit is never shrunk by its own loudness.
      const gain = peak > SILENCE ? Math.max(1, Math.min(MAX_GAIN, 0.75 / peak)) : 1;
      peak = loudest > peak ? peak + (loudest - peak) / 4 : peak + (loudest - peak) / PEAK_FRAMES;
      const rawBass = Math.min(1, bandAverage(bins, binHz, 30, 150) * gain);
      const rawMid = Math.min(1, bandAverage(bins, binHz, 150, 2_000) * gain);
      const rawTreble = Math.min(1, bandAverage(bins, binHz, 2_000, 12_000) * gain);
      // Spectral flux: how much the whole 60 Hz - 6 kHz spectrum rose since the last frame. Works when a speaker-grade
      // mix has almost no bass (drums then show up as broadband jumps instead).
      const fluxFrom = Math.max(1, Math.floor(60 / binHz));
      const fluxTo = Math.min(bins.length, Math.ceil(6_000 / binHz));
      if (previous.length !== bins.length) previous = new Uint8Array(bins.length);
      let rise = 0;
      for (let i = fluxFrom; i < fluxTo; i += 1) {
        const d = (bins[i] as number) - (previous[i] as number);
        if (d > 0) rise += d;
      }
      previous.set(bins);
      const rawFlux = Math.min(1, (rise / Math.max(1, fluxTo - fluxFrom) / 255) * gain * 6);
      const dt = lastMs === undefined ? 16 : Math.max(0, Math.min(100, nowMs - lastMs));
      lastMs = nowMs;
      // Fast attack, slower release, by TIME (not per frame), so 30 fps and 120 fps look the same.
      const attack = 1 - Math.exp(-dt / 15);
      const release = 1 - Math.exp(-dt / 80);
      const ease = (previous: number, next: number): number => previous + (next - previous) * (next > previous ? attack : release);
      bass = ease(bass, rawBass);
      mid = ease(mid, rawMid);
      treble = ease(treble, rawTreble);
      const fall = Math.exp(-dt / 150);
      kickEnv *= fall;
      snareEnv *= Math.exp(-dt / 120);
      hatEnv *= Math.exp(-dt / 70);
      pulse = Math.max(0, pulse - dt / 480);
      const follow = dt / (1000 / 60); // 1 at 60 fps: the running averages below keep their old speed at any frame rate

      let beat = false;
      let beatStrength = 0;
      const hits: Array<{ band: 0 | 1 | 2; strength: number }> = [];
      // The first frames only teach the average what this track sounds like; nothing can be "above" an average yet.
      if (frames === 0) { average = rawBass; midAverage = rawMid; fluxAverage = rawFlux; }
      frames += 1;
      // A kick (bass) OR a snare / clap / hi-hat hit (mid band) counts, so busy tracks pulse far more often than a bass-only rule would.
      const kick = rawBass >= floor && rawBass >= average * sensitivity;
      const snare = rawMid >= floor * 1.4 && rawMid >= midAverage * (sensitivity + 0.22);
      const hit = rawFlux >= 0.06 && rawFlux >= fluxAverage * (sensitivity + 0.9);
      // Once a steady pulse is heard, two hits closer than about 60 % of the beat interval are one beat (a snare right after a kick).
      const gap = gapEstimate === undefined ? minGapMs : Math.max(minGapMs * 0.85, gapEstimate * 0.62);
      if (frames > 10 && peak > SILENCE && (kick || snare || hit) && nowMs - lastBeatMs >= gap) {
        beat = true;
        if (Number.isFinite(lastBeatMs)) {
          intervals.push(nowMs - lastBeatMs);
          if (intervals.length > 8) intervals.shift();
          if (intervals.length >= 4) {
            const median = kthSmallest(intervals, intervals.length >> 1);
            gapEstimate = median >= 280 && median <= 1000 ? median : undefined;
          }
        }
        lastBeatMs = nowMs;
        // A soft hit gives a soft pulse and a hard hit a strong one (how far it rose above what this track normally does), instead of
        // every hit being the same full-size flash. Never below what it was already showing, so a quick second hit does not dip.
        const over = Math.max(kick ? rawBass / Math.max(1e-3, average * sensitivity) : 0, snare ? rawMid / Math.max(1e-3, midAverage * (sensitivity + 0.22)) : 0, hit ? rawFlux / Math.max(1e-3, fluxAverage * (sensitivity + 0.9)) : 0);
        const strength = Math.max(0, Math.min(1, (over - 1) * 2.5));
        pulse = Math.max(pulse, 0.4 + 0.45 * strength);
        beatStrength = strength;
        const voice = 0.35 + 0.65 * strength;
        if (kick) { kickEnv = Math.max(kickEnv, voice); hits.push({ band: 0, strength: voice }); }
        if (snare) { snareEnv = Math.max(snareEnv, voice); hits.push({ band: 1, strength: voice }); }
        if (hit && !kick && !snare) { hatEnv = Math.max(hatEnv, voice); hits.push({ band: 2, strength: voice }); }
        else if (hit) hatEnv = Math.max(hatEnv, voice * 0.6);
      }
      // Rises quickly (a new loud passage becomes the reference within a few frames), falls slowly.
      const track = (value: number, now: number, denominator: number): number => value + ((now - value) * (1 - (1 - 1 / denominator) ** follow));
      average = track(average, rawBass, rawBass > average ? 8 : window);
      midAverage = track(midAverage, rawMid, rawMid > midAverage ? 8 : window);
      fluxAverage = track(fluxAverage, rawFlux, rawFlux > fluxAverage ? 8 : window);

      const level = Math.min(1, (bass * 1.2 + mid + treble * 0.8) / 3);
      loudness += (level - loudness) * (1 - Math.exp(-dt / 1500));
      return { bass, mid, treble, level, beat, pulse, strength: beatStrength, kick: kickEnv, snare: snareEnv, hat: hatEnv, impact: 0, intensity: Math.min(1, loudness * 1.4), hits, bpm: gapEstimate === undefined ? 0 : Math.round(60_000 / gapEstimate), source: 'live' };
    },
    reset() {
      bass = mid = treble = average = midAverage = fluxAverage = peak = pulse = kickEnv = snareEnv = hatEnv = loudness = 0;
      intervals.length = 0;
      gapEstimate = undefined;
      previous = new Uint8Array(0);
      lastBeatMs = -Infinity;
      lastMs = undefined;
      frames = 0;
    },
  };
}

/** Collapses `bins` into `count` display bars on a logarithmic frequency scale (so bass is not squeezed into one bar). Writes into `out`. */
export function logBars(bins: Uint8Array, binHz: number, out: Float32Array, minHz = 40, maxHz = 14_000): void {
  const count = out.length;
  const ratio = maxHz / minHz;
  for (let i = 0; i < count; i += 1) {
    const from = minHz * ratio ** (i / count);
    const to = minHz * ratio ** ((i + 1) / count);
    out[i] = bandAverage(bins, binHz, from, to);
  }
}
