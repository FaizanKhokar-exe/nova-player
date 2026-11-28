/**
 * Offline beat analysis of one song (the "beat map"): done once from the decoded audio, so the visuals can follow the music
 * EXACTLY (they know when the next hit comes) instead of reacting to the sound a moment after it was heard.
 *
 *   mono signal -> STFT (1024 / hop 10 ms) -> per-band spectral flux (low / mid / high) -> onset envelope
 *   -> tempo (autocorrelation with a tempo prior) -> beat grid (dynamic programming, Ellis 2007)
 *   -> per-band hits (peak picking) and a slow energy curve (build-ups and drops).
 *
 * Pure and deterministic, no Web Audio, no DOM: unit-tested on synthetic signals. Long work yields to the event loop
 * every few milliseconds (`yieldNow`), so the window keeps painting while a song is analysed.
 */

import { kthSmallest } from './select.js';

export type HitBand = 0 | 1 | 2; // 0 low (kick / bass), 1 mid (snare / clap / voice attacks), 2 high (hi-hat / shimmer)

export interface BeatMap {
  readonly durationSeconds: number;
  /** Beats per minute of the steady pulse; 0 when the music has none we could find. */
  readonly bpm: number;
  /** 0..1: how well the beat grid agrees with the real onsets. Under `CONFIDENT` the grid is not trusted for pulsing. */
  readonly confidence: number;
  /** Beat times in seconds, ascending, and each beat's strength 0..1. */
  readonly beatTimes: Float32Array;
  readonly beatStrengths: Float32Array;
  /** Individual hits, ascending in time: when, which band, how hard (0..1). */
  readonly hitTimes: Float32Array;
  readonly hitBands: Uint8Array;
  readonly hitStrengths: Float32Array;
  /** Loudness 0..1 in `ENERGY_RATE` samples per second (slowly varying: intro, build-up, drop, break). */
  readonly energy: Float32Array;
  /** Times (seconds) where the music suddenly gets much louder after a calmer stretch. */
  readonly drops: readonly number[];
}

/** A beat grid is only used for pulsing above this confidence. */
export const CONFIDENT = 0.55;
export const ENERGY_RATE = 4;

const WINDOW = 1024;
const HOP_SECONDS = 0.01;
const MIN_BPM = 62;
const MAX_BPM = 190;
/** Tempo prior: people tap around 118 BPM; the prior only breaks ties between octaves (60 vs 120 vs 240). */
const PRIOR_BPM = 118;
const PRIOR_SPREAD_OCTAVES = 0.95;
const TIGHTNESS = 70;
/**
 * A 64 ms analysis window first "sees" a hit when it reaches the window's tail, so a frame's start time is about this much
 * before the hit itself. Measured on synthetic kicks, snares and hats; added back when frames become seconds.
 */
const ONSET_DELAY_SECONDS = 0.05;
/** Songs longer than this are not analysed (the live detector stays in charge): a mix or a podcast. */
export const MAX_ANALYSIS_SECONDS = 20 * 60;

export interface AnalysisSignal {
  readonly samples: Float32Array;
  readonly sampleRate: number;
}
export interface AnalyseOptions {
  /** Called now and then so the caller can let the page paint; awaited. Default: no yielding (tests). */
  readonly yieldNow?: () => Promise<void>;
  /** Return true to stop (the song changed). */
  readonly cancelled?: () => boolean;
}

/** In-place iterative radix-2 FFT of `size` points (power of two). */
function createFft(size: number) {
  const levels = Math.log2(size);
  const reverse = new Uint16Array(size);
  for (let i = 0; i < size; i += 1) {
    let r = 0;
    for (let b = 0; b < levels; b += 1) r |= ((i >> b) & 1) << (levels - 1 - b);
    reverse[i] = r;
  }
  const cos = new Float32Array(size / 2);
  const sin = new Float32Array(size / 2);
  for (let i = 0; i < size / 2; i += 1) {
    cos[i] = Math.cos((2 * Math.PI * i) / size);
    sin[i] = -Math.sin((2 * Math.PI * i) / size);
  }
  return (re: Float32Array, im: Float32Array): void => {
    for (let i = 0; i < size; i += 1) {
      const j = reverse[i] as number;
      if (j > i) {
        const tr = re[i] as number;
        re[i] = re[j] as number;
        re[j] = tr;
        const ti = im[i] as number;
        im[i] = im[j] as number;
        im[j] = ti;
      }
    }
    for (let half = 1; half < size; half <<= 1) {
      const step = size / (half * 2);
      for (let start = 0; start < size; start += half * 2) {
        for (let k = 0; k < half; k += 1) {
          const wr = cos[k * step] as number;
          const wi = sin[k * step] as number;
          const a = start + k;
          const b = a + half;
          const xr = (re[b] as number) * wr - (im[b] as number) * wi;
          const xi = (re[b] as number) * wi + (im[b] as number) * wr;
          re[b] = (re[a] as number) - xr;
          im[b] = (im[a] as number) - xi;
          re[a] = (re[a] as number) + xr;
          im[a] = (im[a] as number) + xi;
        }
      }
    }
  };
}

/** Moving average with a centred window of `radius` frames either side. */
function movingAverage(values: Float32Array, radius: number): Float32Array {
  const out = new Float32Array(values.length);
  let sum = 0;
  let from = 0;
  let to = -1;
  for (let i = 0; i < values.length; i += 1) {
    const wantTo = Math.min(values.length - 1, i + radius);
    while (to < wantTo) {
      to += 1;
      sum += values[to] as number;
    }
    const wantFrom = Math.max(0, i - radius);
    while (from < wantFrom) {
      sum -= values[from] as number;
      from += 1;
    }
    out[i] = sum / (to - from + 1);
  }
  return out;
}

function meanOf(values: Float32Array): number {
  let sum = 0;
  for (const v of values) sum += v;
  return values.length === 0 ? 0 : sum / values.length;
}

/** The per-frame onset strength of three bands plus loudness, at 100 frames a second. */
interface Spectrogram {
  readonly frameRate: number;
  readonly flux: readonly [Float32Array, Float32Array, Float32Array];
  readonly loudness: Float32Array;
}

async function spectrogram(signal: AnalysisSignal, options: AnalyseOptions): Promise<Spectrogram | undefined> {
  const { samples, sampleRate } = signal;
  const hop = Math.max(1, Math.round(sampleRate * HOP_SECONDS));
  const frameRate = sampleRate / hop;
  const frames = Math.max(0, Math.floor((samples.length - WINDOW) / hop));
  const fft = createFft(WINDOW);
  const window = new Float32Array(WINDOW);
  for (let i = 0; i < WINDOW; i += 1) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WINDOW - 1));
  const binHz = sampleRate / WINDOW;
  const edges = [Math.max(1, Math.round(35 / binHz)), Math.round(160 / binHz), Math.round(2_600 / binHz), Math.min(WINDOW / 2 - 1, Math.round(7_500 / binHz))];
  const flux: [Float32Array, Float32Array, Float32Array] = [new Float32Array(frames), new Float32Array(frames), new Float32Array(frames)];
  const loudness = new Float32Array(frames);
  const re = new Float32Array(WINDOW);
  const im = new Float32Array(WINDOW);
  let previous = new Float32Array(WINDOW / 2);
  let current = new Float32Array(WINDOW / 2);
  const slice = Math.max(40, Math.round(0.006 * frameRate * 100)); // frames between yields: roughly 10-15 ms of work
  for (let f = 0; f < frames; f += 1) {
    const base = f * hop;
    let energy = 0;
    for (let i = 0; i < WINDOW; i += 1) {
      const s = samples[base + i] as number;
      re[i] = s * (window[i] as number);
      im[i] = 0;
      energy += s * s;
    }
    fft(re, im);
    for (let k = 1; k < WINDOW / 2; k += 1) current[k] = Math.log1p(Math.hypot(re[k] as number, im[k] as number) * 30);
    for (let band = 0; band < 3; band += 1) {
      const from = edges[band] as number;
      const to = Math.max(from + 1, edges[band + 1] as number);
      let rise = 0;
      for (let k = from; k < to; k += 1) {
        // "Super-flux": compare with the loudest of the neighbouring bins one frame ago, so a steady vibrato does not count as an onset.
        const reference = Math.max(previous[k - 1] ?? 0, previous[k] as number, previous[k + 1] ?? 0);
        const d = (current[k] as number) - reference;
        if (d > 0) rise += d;
      }
      (flux[band] as Float32Array)[f] = rise / (to - from);
    }
    loudness[f] = Math.sqrt(energy / WINDOW);
    [previous, current] = [current, previous];
    if (options.yieldNow !== undefined && f % slice === slice - 1) {
      await options.yieldNow();
      if (options.cancelled?.() === true) return undefined;
    }
  }
  return { frameRate, flux, loudness };
}

/** Scales a band so a quiet band and a loud band count alike, removes its slow level, and keeps only the rises. */
function normaliseBand(flux: Float32Array, frameRate: number): Float32Array {
  const mean = meanOf(flux);
  if (mean <= 1e-9) return new Float32Array(flux.length);
  const local = movingAverage(flux, Math.round(0.35 * frameRate));
  const out = new Float32Array(flux.length);
  for (let i = 0; i < flux.length; i += 1) out[i] = Math.max(0, ((flux[i] as number) - (local[i] as number) * 1.05) / mean);
  return out;
}

function estimateTempo(envelope: Float32Array, frameRate: number): { lag: number; bpm: number } | undefined {
  const minLag = Math.floor((60 / MAX_BPM) * frameRate);
  const maxLag = Math.ceil((60 / MIN_BPM) * frameRate);
  if (envelope.length < maxLag * 4) return undefined;
  const autocorrelation = new Float32Array(maxLag * 4 + 2);
  for (let lag = 1; lag < autocorrelation.length; lag += 1) {
    let sum = 0;
    for (let t = 0; t + lag < envelope.length; t += 1) sum += (envelope[t] as number) * (envelope[t + lag] as number);
    autocorrelation[lag] = sum / (envelope.length - lag);
  }
  let best = -1;
  let bestScore = 0;
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    // A real tempo also repeats at twice and four times the lag; this separates it from a one-off coincidence.
    const support = (autocorrelation[lag] as number) + 0.5 * (autocorrelation[lag * 2] as number) + 0.25 * (autocorrelation[lag * 4] as number);
    const bpm = (60 * frameRate) / lag;
    const prior = Math.exp(-0.5 * (Math.log2(bpm / PRIOR_BPM) / PRIOR_SPREAD_OCTAVES) ** 2);
    const score = support * prior;
    if (score > bestScore) {
      bestScore = score;
      best = lag;
    }
  }
  if (best < 0 || bestScore <= 0) return undefined;
  // Parabolic refinement: the true period is rarely a whole number of frames, and the grid drifts if it is rounded.
  const a = autocorrelation[best - 1] as number;
  const b = autocorrelation[best] as number;
  const c = autocorrelation[best + 1] as number;
  const denominator = a - 2 * b + c;
  const shift = denominator === 0 ? 0 : Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / denominator));
  const lag = best + shift;
  return { lag, bpm: (60 * frameRate) / lag };
}

/** Beat positions (frame indexes) that best fit both the onsets and a steady period `lag` (Ellis 2007, dynamic programming). */
function trackBeats(envelope: Float32Array, lag: number): number[] {
  const length = envelope.length;
  const score = new Float32Array(length);
  const from = new Int32Array(length).fill(-1);
  const low = Math.max(1, Math.round(lag / 2));
  const high = Math.round(lag * 2);
  for (let t = 0; t < length; t += 1) {
    let best = 0;
    let bestFrom = -1;
    for (let tau = low; tau <= high && tau <= t; tau += 1) {
      const candidate = (score[t - tau] as number) - TIGHTNESS * Math.log(tau / lag) ** 2;
      if (candidate > best) {
        best = candidate;
        bestFrom = t - tau;
      }
    }
    score[t] = (envelope[t] as number) + best;
    from[t] = bestFrom;
  }
  // Start the backtrace at the best score near the end (a beat in the last period).
  let end = length - 1;
  let bestEnd = -Infinity;
  for (let t = Math.max(0, length - Math.round(lag)); t < length; t += 1) {
    if ((score[t] as number) > bestEnd) {
      bestEnd = score[t] as number;
      end = t;
    }
  }
  const beats: number[] = [];
  for (let t = end; t >= 0; t = from[t] as number) {
    beats.push(t);
    if ((from[t] as number) < 0) break;
  }
  return beats.reverse();
}

/** Local maxima of `values` clearly above their surroundings, at least `gap` frames apart. */
function pickPeaks(values: Float32Array, frameRate: number, gapSeconds: number, floor: number): Array<{ frame: number; value: number }> {
  const average = movingAverage(values, Math.round(0.5 * frameRate));
  const gap = Math.max(1, Math.round(gapSeconds * frameRate));
  const reach = Math.max(1, Math.round(0.03 * frameRate));
  const peaks: Array<{ frame: number; value: number }> = [];
  for (let i = reach; i < values.length - reach; i += 1) {
    const v = values[i] as number;
    if (v < floor || v < (average[i] as number) * 2) continue;
    let isMax = true;
    for (let k = i - reach; k <= i + reach && isMax; k += 1) if ((values[k] as number) > v) isMax = false;
    if (!isMax) continue;
    const last = peaks[peaks.length - 1];
    if (last !== undefined && i - last.frame < gap) {
      if (v > last.value) peaks[peaks.length - 1] = { frame: i, value: v };
      continue;
    }
    peaks.push({ frame: i, value: v });
  }
  return peaks;
}

/** Merges lists that are each already ascending by frame into one ascending list (no sorting: the lists come out of the scan in order). */
function mergeByFrame<T extends { frame: number }>(lists: readonly T[][]): T[] {
  const out: T[] = [];
  const at = lists.map(() => 0);
  for (;;) {
    let pick = -1;
    for (let l = 0; l < lists.length; l += 1) {
      const item = (lists[l] as T[])[at[l] as number];
      if (item !== undefined && (pick < 0 || item.frame < ((lists[pick] as T[])[at[pick] as number] as T).frame)) pick = l;
    }
    if (pick < 0) return out;
    out.push((lists[pick] as T[])[at[pick] as number] as T);
    at[pick] = (at[pick] as number) + 1;
  }
}

const EMPTY: Omit<BeatMap, 'durationSeconds'> = {
  bpm: 0,
  confidence: 0,
  beatTimes: new Float32Array(0),
  beatStrengths: new Float32Array(0),
  hitTimes: new Float32Array(0),
  hitBands: new Uint8Array(0),
  hitStrengths: new Float32Array(0),
  energy: new Float32Array(0),
  drops: [],
};

/** Analyses a song. `undefined`: too long, too short or cancelled (the caller falls back to the live detector). */
export async function analyseBeats(signal: AnalysisSignal, options: AnalyseOptions = {}): Promise<BeatMap | undefined> {
  const durationSeconds = signal.samples.length / signal.sampleRate;
  if (durationSeconds > MAX_ANALYSIS_SECONDS || durationSeconds < 4) return undefined;
  const spec = await spectrogram(signal, options);
  if (spec === undefined) return undefined;
  const { frameRate } = spec;
  const pause = async (): Promise<boolean> => {
    await options.yieldNow?.();
    return options.cancelled?.() === true;
  };
  const bands = spec.flux.map((flux) => normaliseBand(flux, frameRate));
  const weights = [1, 0.85, 0.5];
  const envelope = new Float32Array(bands[0]?.length ?? 0);
  for (let i = 0; i < envelope.length; i += 1) {
    envelope[i] = bands.reduce((sum, band, index) => sum + (band[i] as number) * (weights[index] as number), 0);
  }
  const scale = Math.sqrt(meanOf(envelope.map((v) => v * v))) || 1;
  const normalised = envelope.map((v) => v / scale);

  if (await pause()) return undefined;
  // Hits per band: the actual drum events, whether or not they sit on a steady grid.
  const thresholds = [0.5, 0.55, 0.65];
  const gaps = [0.11, 0.09, 0.055];
  const perBand: Array<Array<{ frame: number; band: HitBand; value: number }>> = [[], [], []];
  bands.forEach((band, index) => {
    const bandScale = Math.sqrt(meanOf(band.map((v) => v * v))) || 1;
    const scaled = band.map((v) => v / bandScale);
    for (const peak of pickPeaks(scaled, frameRate, gaps[index] as number, thresholds[index] as number * 1.6)) {
      (perBand[index] as Array<{ frame: number; band: HitBand; value: number }>).push({ frame: peak.frame, band: index as HitBand, value: Math.min(1, peak.value / 5) });
    }
  });
  const hits = mergeByFrame(perBand);
  if (await pause()) return undefined;

  // Tempo and the beat grid.
  const tempo = estimateTempo(normalised, frameRate);
  if (await pause()) return undefined;
  let beatFrames: number[] = [];
  let confidence = 0;
  let bpm = 0;
  if (tempo !== undefined) {
    beatFrames = trackBeats(normalised, tempo.lag);
    if (await pause()) return undefined;
    bpm = tempo.bpm;
    // Confidence: do beats sit on real onsets (within 50 ms), and is the beat spacing steady?
    const near = Math.max(1, Math.round(0.05 * frameRate));
    let supported = 0;
    for (const frame of beatFrames) {
      let top = 0;
      for (let k = Math.max(0, frame - near); k <= Math.min(normalised.length - 1, frame + near); k += 1) top = Math.max(top, normalised[k] as number);
      if (top >= 2.2) supported += 1;
    }
    const support = beatFrames.length === 0 ? 0 : supported / beatFrames.length;
    const gapsList = beatFrames.slice(1).map((frame, i) => frame - (beatFrames[i] as number));
    const steady = gapsList.length === 0 ? 0 : gapsList.filter((gap) => Math.abs(gap - tempo.lag) <= tempo.lag * 0.12).length / gapsList.length;
    confidence = Math.max(0, Math.min(1, support * 0.6 + steady * 0.4));
    if (beatFrames.length < 8) confidence = 0;
  }
  const beatStrengths = new Float32Array(beatFrames.length);
  const reach = Math.max(1, Math.round(0.04 * frameRate));
  beatFrames.forEach((frame, index) => {
    let top = 0;
    for (let k = Math.max(0, frame - reach); k <= Math.min(normalised.length - 1, frame + reach); k += 1) top = Math.max(top, normalised[k] as number);
    beatStrengths[index] = Math.max(0.25, Math.min(1, top / 4));
  });

  // Energy (slow loudness) and drops.
  const energyFrames = Math.floor(spec.loudness.length / (frameRate / ENERGY_RATE));
  const energy = new Float32Array(energyFrames);
  const perSample = frameRate / ENERGY_RATE;
  let loudest = 1e-9;
  for (let i = 0; i < energyFrames; i += 1) {
    let sum = 0;
    const start = Math.floor(i * perSample);
    const end = Math.max(start + 1, Math.floor((i + 1) * perSample));
    for (let k = start; k < end; k += 1) sum += spec.loudness[k] as number;
    energy[i] = sum / (end - start);
    loudest = Math.max(loudest, energy[i] as number);
  }
  const reference = Math.max(1e-9, energy.length === 0 ? loudest : kthSmallest(energy, Math.floor(energy.length * 0.95)));
  for (let i = 0; i < energy.length; i += 1) energy[i] = Math.min(1, (energy[i] as number) / reference);
  const drops: number[] = [];
  const before = 4 * ENERGY_RATE;
  const after = 2 * ENERGY_RATE;
  for (let i = before; i + after < energy.length; i += 1) {
    let calm = 0;
    let loud = 0;
    for (let k = i - before; k < i; k += 1) calm += energy[k] as number;
    for (let k = i; k < i + after; k += 1) loud += energy[k] as number;
    calm /= before;
    loud /= after;
    const last = drops[drops.length - 1];
    if (loud > calm * 1.55 && loud > 0.45 && (last === undefined || i / ENERGY_RATE - last > 12)) drops.push(i / ENERGY_RATE);
  }

  const toSeconds = (frame: number): number => frame / frameRate + ONSET_DELAY_SECONDS;
  return {
    ...EMPTY,
    durationSeconds,
    bpm: Math.round(bpm * 10) / 10,
    confidence,
    beatTimes: Float32Array.from(beatFrames, toSeconds),
    beatStrengths,
    hitTimes: Float32Array.from(hits, (hit) => toSeconds(hit.frame)),
    hitBands: Uint8Array.from(hits, (hit) => hit.band),
    hitStrengths: Float32Array.from(hits, (hit) => hit.value),
    energy,
    drops,
  };
}
