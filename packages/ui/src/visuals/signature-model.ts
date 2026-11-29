/**
 * The motion of the Orbital Spectrum: three rings around the cover (bass, mid, high) and the slow waves that leave the bass ring.
 * Pure maths, no canvas: the component only draws what this says, and the tests run on plain arrays.
 *
 * Everything is continuous. Each point of each ring follows its part of the spectrum through a time-based low-pass filter (quick to
 * rise, slow to fall) and a spatial blur, so the rings flow and breathe between drum hits instead of twitching on them. A bass wave
 * is started by a rise in the smoothed bass level (or a strong kick), never more often than every 450 ms.
 */

export const RING_POINTS = 128;
export const MAX_WAVES = 4;
const WAVE_GAP_MS = 450;
const WAVE_LIFE_MS = 1800;

export interface Wave {
  /** 0 at the bass ring, 1 gone. */
  age: number;
  strength: number;
}

export interface SignatureInput {
  readonly dtMs: number;
  /** Log-frequency spectrum, 0..1, low to high (any length >= 8). */
  readonly spectrum: ArrayLike<number>;
  readonly bass: number;
  readonly mid: number;
  readonly treble: number;
  readonly level: number;
  /** 0..1 envelope of the last kick (optional: only used to nudge a wave). */
  readonly kick?: number;
  /** Amplitude scale: the listener's Subtle / Balanced / Punchy choice. */
  readonly gain: number;
  /** 0.3..1, from the performance budget: fewer ring points on a slow machine. */
  readonly detail: number;
  readonly nowMs: number;
  /** No real audio data: breathe calmly. */
  readonly synthetic?: boolean;
}

export interface SignatureState {
  /** Points actually used (<= RING_POINTS), a multiple of 8. */
  count: number;
  readonly bassRing: Float32Array;
  readonly midRing: Float32Array;
  readonly highRing: Float32Array;
  /** Radians. The rings turn at different speeds and in different directions, a little faster when the music is louder. */
  rotationBass: number;
  rotationMid: number;
  rotationHigh: number;
  /** Smoothed 0..1 levels for the other layers and the idle breathing. */
  bass: number;
  mid: number;
  treble: number;
  energy: number;
  readonly waves: Wave[];
  fastBass: number;
  slowBass: number;
  sinceWave: number;
  lastKick: number;
}

export function createSignature(): SignatureState {
  return {
    count: RING_POINTS,
    bassRing: new Float32Array(RING_POINTS),
    midRing: new Float32Array(RING_POINTS),
    highRing: new Float32Array(RING_POINTS),
    rotationBass: 0,
    rotationMid: 0,
    rotationHigh: 0,
    bass: 0,
    mid: 0,
    treble: 0,
    energy: 0,
    waves: [],
    fastBass: 0,
    slowBass: 0,
    sinceWave: WAVE_GAP_MS,
    lastKick: 0,
  };
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** The spectrum value for a position 0..1 across `from`..`to` (fractions of the whole spectrum), linearly interpolated. */
function sample(spectrum: ArrayLike<number>, from: number, to: number, t: number): number {
  const last = spectrum.length - 1;
  const position = (from + (to - from) * t) * last;
  const index = Math.max(0, Math.min(last, Math.floor(position)));
  const next = Math.min(last, index + 1);
  const fraction = position - index;
  return (spectrum[index] as number) * (1 - fraction) + (spectrum[next] as number) * fraction;
}

/** 0 at the top of the ring, 1 at the bottom, the same on both sides (so everything drawn from it is left-right symmetric). */
function mirrored(i: number, count: number): number {
  return i <= count / 2 ? i / (count / 2) : (count - i) / (count / 2);
}

/** Fills `target` with one ring's goal shape: mirrored left-right (low notes at the top, rising round both sides). */
function ringGoal(target: Float32Array, count: number, spectrum: ArrayLike<number>, from: number, to: number, boost: number): void {
  for (let i = 0; i < count; i += 1) {
    target[i] = clamp01(sample(spectrum, from, to, mirrored(i, count)) * boost);
  }
}

/** One pass of [1 2 1] / 4 round the ring: neighbouring points move together, which is what makes the line flow. */
function blurRing(values: Float32Array, count: number, scratch: Float32Array): void {
  for (let i = 0; i < count; i += 1) {
    scratch[i] = 0.25 * (values[(i + count - 1) % count] as number) + 0.5 * (values[i] as number) + 0.25 * (values[(i + 1) % count] as number);
  }
  for (let i = 0; i < count; i += 1) values[i] = scratch[i] as number;
}

const scratch = new Float32Array(RING_POINTS);
const goal = new Float32Array(RING_POINTS);

export function stepSignature(s: SignatureState, input: SignatureInput): SignatureState {
  const dt = Math.max(0, Math.min(100, input.dtMs));
  const gain = Math.max(0, input.gain);
  s.count = Math.max(48, Math.min(RING_POINTS, Math.round((RING_POINTS * Math.max(0.3, Math.min(1, input.detail))) / 8) * 8));
  const count = s.count;
  const attack = 1 - Math.exp(-dt / 55);
  const release = 1 - Math.exp(-dt / 260);
  const idle = input.synthetic === true;

  const follow = (value: number, target: number, rise: number, fall: number): number => value + (target - value) * (target > value ? rise : fall);
  s.bass = follow(s.bass, clamp01(input.bass), attack, release);
  s.mid = follow(s.mid, clamp01(input.mid), attack, release);
  s.treble = follow(s.treble, clamp01(input.treble), attack, release);
  s.energy = follow(s.energy, clamp01(input.level), 1 - Math.exp(-dt / 140), 1 - Math.exp(-dt / 700));

  const rings: ReadonlyArray<readonly [Float32Array, number, number, number]> = [
    [s.bassRing, 0, 0.34, 1.25],
    [s.midRing, 0.2, 0.66, 1.4],
    [s.highRing, 0.5, 1, 1.7],
  ];
  const seconds = input.nowMs / 1000;
  for (const [ring, from, to, boost] of rings) {
    if (idle) {
      for (let i = 0; i < count; i += 1) goal[i] = 0.1 + 0.07 * Math.sin(seconds * 1.1 + mirrored(i, count) * Math.PI * 3 + from * 9);
    } else {
      ringGoal(goal, count, input.spectrum, from, to, boost * gain);
      // A little breathing even in a quiet passage, so the rings never look dead between notes.
      for (let i = 0; i < count; i += 1) goal[i] = (goal[i] as number) + 0.035 * (0.5 + 0.5 * Math.sin(seconds * 0.9 + mirrored(i, count) * Math.PI * 2 + from * 7));
    }
    blurRing(goal as Float32Array, count, scratch);
    for (let i = 0; i < count; i += 1) {
      const target = goal[i] as number;
      const previous = ring[i] as number;
      ring[i] = previous + (target - previous) * (target > previous ? attack : release);
    }
  }

  const speed = 0.045 + s.energy * 0.16; // radians per second at the slowest ring
  s.rotationBass = (s.rotationBass + (dt / 1000) * speed) % (Math.PI * 2);
  s.rotationMid = (s.rotationMid - (dt / 1000) * speed * 1.7 + Math.PI * 2) % (Math.PI * 2);
  s.rotationHigh = (s.rotationHigh + (dt / 1000) * speed * 2.6) % (Math.PI * 2);

  // Waves: a rise in the smoothed bass (the low end swelling), or a strong kick, sends one ring outward.
  s.fastBass += (clamp01(input.bass) - s.fastBass) * (1 - Math.exp(-dt / 40));
  s.slowBass += (clamp01(input.bass) - s.slowBass) * (1 - Math.exp(-dt / 380));
  s.sinceWave += dt;
  const flux = s.fastBass - s.slowBass;
  const kick = clamp01(input.kick ?? 0);
  const kicked = kick > 0.55 && s.lastKick <= 0.55;
  s.lastKick = kick;
  if (!idle && gain > 0 && s.sinceWave >= WAVE_GAP_MS && ((flux > 0.1 && s.fastBass > 0.25) || (kicked && s.fastBass > 0.18))) {
    s.waves.push({ age: 0, strength: clamp01(0.3 + flux * 2.2 + kick * 0.3) });
    if (s.waves.length > MAX_WAVES) s.waves.shift();
    s.sinceWave = 0;
  }
  for (const wave of s.waves) wave.age += dt / (WAVE_LIFE_MS / (0.85 + 0.3 * wave.strength));
  const alive = s.waves.filter((wave) => wave.age < 1);
  if (alive.length !== s.waves.length) {
    s.waves.length = 0;
    s.waves.push(...alive);
  }
  return s;
}
