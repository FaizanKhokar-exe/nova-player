import { EQ_BANDS } from './eq-presets.js';

/**
 * The equaliser's frequency response, computed from the same biquad filters the audio engine uses (a low shelf, eight peaking
 * bands, a high shelf; Q 1.1), straight from the Web Audio specification's coefficients. It lets the panel draw the real curve
 * live while a slider moves, without touching the audio.
 */
const Q = 1.1;
const SAMPLE_RATE = 48_000;

interface Coefficients {
  readonly b0: number;
  readonly b1: number;
  readonly b2: number;
  readonly a1: number;
  readonly a2: number;
}

function coefficients(kind: 'lowshelf' | 'peaking' | 'highshelf', frequency: number, gainDb: number): Coefficients {
  const A = 10 ** (gainDb / 40);
  const w0 = (2 * Math.PI * frequency) / SAMPLE_RATE;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
  if (kind === 'peaking') {
    const alpha = sin / (2 * Q);
    b0 = 1 + alpha * A;
    b1 = -2 * cos;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * cos;
    a2 = 1 - alpha / A;
  } else {
    const alpha = (sin / 2) * Math.SQRT2; // shelf slope S = 1
    const root = 2 * Math.sqrt(A) * alpha;
    if (kind === 'lowshelf') {
      b0 = A * (A + 1 - (A - 1) * cos + root);
      b1 = 2 * A * (A - 1 - (A + 1) * cos);
      b2 = A * (A + 1 - (A - 1) * cos - root);
      a0 = A + 1 + (A - 1) * cos + root;
      a1 = -2 * (A - 1 + (A + 1) * cos);
      a2 = A + 1 + (A - 1) * cos - root;
    } else {
      b0 = A * (A + 1 + (A - 1) * cos + root);
      b1 = -2 * A * (A - 1 + (A + 1) * cos);
      b2 = A * (A + 1 + (A - 1) * cos - root);
      a0 = A + 1 - (A - 1) * cos + root;
      a1 = 2 * (A - 1 - (A + 1) * cos);
      a2 = A + 1 - (A - 1) * cos - root;
    }
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

function magnitudeDb(c: Coefficients, frequency: number): number {
  const w = (2 * Math.PI * frequency) / SAMPLE_RATE;
  const cos1 = Math.cos(w);
  const sin1 = Math.sin(w);
  const cos2 = Math.cos(2 * w);
  const sin2 = Math.sin(2 * w);
  const nr = c.b0 + c.b1 * cos1 + c.b2 * cos2;
  const ni = -(c.b1 * sin1 + c.b2 * sin2);
  const dr = 1 + c.a1 * cos1 + c.a2 * cos2;
  const di = -(c.a1 * sin1 + c.a2 * sin2);
  return 10 * Math.log10((nr * nr + ni * ni) / (dr * dr + di * di));
}

/** The combined response in dB at each of `frequencies` (Hz) for the ten band gains. */
export function eqResponseDb(gains: readonly number[], frequencies: readonly number[]): number[] {
  const stages = EQ_BANDS.map((frequency, index) => coefficients(index === 0 ? 'lowshelf' : index === EQ_BANDS.length - 1 ? 'highshelf' : 'peaking', frequency, gains[index] ?? 0));
  return frequencies.map((frequency) => stages.reduce((sum, stage) => sum + magnitudeDb(stage, frequency), 0));
}

/** `count` frequencies spaced evenly on a log axis between `low` and `high` Hz. */
export function logFrequencies(count: number, low = 20, high = 20_000): number[] {
  return Array.from({ length: count }, (_, i) => low * (high / low) ** (i / Math.max(1, count - 1)));
}
