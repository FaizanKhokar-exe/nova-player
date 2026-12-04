/**
 * The Lyrics Mode particle field (the original look, brought back): glowing particles drift slowly upward, the music's level
 * speeds them up, and every BEAT kicks each one outward from the centre and lights it up. New in this version: the field is
 * CONTAINED - a particle never leaves the screen. Sideways it bounces softly off the edges, and up/down it fades out near the
 * top and fades in from the bottom, so nothing is ever seen flying out of view. Pure maths over typed arrays (no canvas, no DOM).
 */

import type { AudioLevels } from '../audio/beat-detector.js';
import { visualRandom } from './random.js';

export interface ParticleSystem {
  readonly count: number;
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  /** Base radius in px. */
  readonly size: Float32Array;
  /** 0..1, how strongly the particle is lit by a beat; decays. */
  readonly glow: Float32Array;
  /** 0..1 depth: far particles are small, slow and dim. */
  readonly depth: Float32Array;
  /** Which of the three accent sprites to use (0, 1, 2). */
  readonly tint: Uint8Array;
  /** The column (px) this particle keeps coming back to: a gentle spring, so beats can never herd the field into the corners. */
  readonly home: Float32Array;
}

export interface Settings {
  /** Motion multiplier from the Particle Intensity setting (about 0.6 / 1 / 1.4). */
  readonly intensity: number;
  /** 0..1.67: how hard a beat kicks and lights the particles (the slider: 0 = not at all, 0.6 = the original look). */
  readonly beat: number;
}

export interface ParticleInput extends Settings {
  /** Seconds since the previous step (clamped inside). */
  readonly dt: number;
  /** 0..1 overall music level. */
  readonly level: number;
  /** True on the frame a beat lands. */
  readonly onBeat: boolean;
  readonly width: number;
  readonly height: number;
}

/** Fastest a particle may move (px/s) however many beats arrive. */
export const MAX_PARTICLE_SPEED = 58;
/** Particles stay this many px inside the left and right edges. */
export const SIDE_MARGIN = 6;
/** How far (as a fraction of the width) a particle may stray from its home column. */
export const MAX_DRIFT_FROM_HOME = 0.2;
/** Fraction of the height, at the top and at the bottom, over which a particle fades away / in. */
export const FADE_BAND = 0.12;

export function createParticles(count: number, width: number, height: number, random: () => number = visualRandom): ParticleSystem {
  const system: ParticleSystem = {
    count,
    x: new Float32Array(count),
    y: new Float32Array(count),
    vx: new Float32Array(count),
    vy: new Float32Array(count),
    size: new Float32Array(count),
    glow: new Float32Array(count),
    depth: new Float32Array(count),
    tint: new Uint8Array(count),
    home: new Float32Array(count),
  };
  for (let i = 0; i < count; i += 1) respawn(system, i, width, height, random, true);
  return system;
}

function respawn(s: ParticleSystem, i: number, width: number, height: number, random: () => number, anywhere: boolean): void {
  const depth = random();
  s.depth[i] = depth;
  // A re-entering particle starts just inside the bottom edge (invisible there: it fades in as it rises).
  s.y[i] = anywhere ? random() * height : height - random() * height * 0.04;
  s.vx[i] = (random() - 0.5) * 8 * (0.4 + depth);
  s.vy[i] = -(6 + random() * 14) * (0.4 + depth);
  s.size[i] = 1.4 + depth * 4.6 + random() * 1.5;
  s.glow[i] = 0;
  s.tint[i] = Math.floor(random() * 3);
  // Home columns: half spread evenly, half bunched towards the middle, so the middle of the screen is never the empty part.
  const span = Math.max(1, width - SIDE_MARGIN * 2);
  const unit = random() < 0.5 ? random() : (random() + random()) / 2;
  s.home[i] = SIDE_MARGIN + unit * span;
  // It starts in its own column (a little off-centre of it), so the leash never has to snap it anywhere.
  s.x[i] = Math.min(width - SIDE_MARGIN, Math.max(SIDE_MARGIN, (s.home[i] as number) + (random() - 0.5) * span * 0.1));
}

export function stepParticles(s: ParticleSystem, input: ParticleInput, random: () => number = visualRandom): void {
  const dt = Math.min(0.05, Math.max(0, input.dt));
  const speed = (0.55 + input.level * 2.4) * input.intensity;
  const cx = input.width / 2;
  const cy = input.height / 2;
  const left = SIDE_MARGIN;
  const right = Math.max(left + 1, input.width - SIDE_MARGIN);
  for (let i = 0; i < s.count; i += 1) {
    const depth = s.depth[i] as number;
    if (input.onBeat && input.beat > 0) {
      // A push away from the centre (a little extra upward lift), stronger for near particles.
      const dx = (s.x[i] as number) - cx;
      const dy = (s.y[i] as number) - cy;
      const length = Math.hypot(dx, dy) || 1;
      const strength = (7 + depth * 20) * input.beat * input.intensity;
      // The sideways part of the kick fades out towards the edges: a particle already out there is not pushed further out.
      const edgeness = Math.min(1, Math.abs(dx) / Math.max(1, cx));
      s.vx[i] = (s.vx[i] as number) + (dx / length) * strength * 0.55 * (1 - edgeness * edgeness);
      // Upwards only: a kick used to push the lower half DOWN as well, and with beats every quarter second those particles were
      // held against the bottom edge (where they are invisible) and never rose again - the screen emptied from the middle.
      s.vy[i] = (s.vy[i] as number) + Math.min(0, dy / length) * strength - depth * 6 * input.beat;
      s.glow[i] = Math.min(1, input.beat);
    }
    // Drag pulls velocity back to a gentle drift, so a kick fades instead of flinging particles away.
    const drag = Math.exp(-dt * 3.2);
    const driftY = -(6 + depth * 14) * speed;
    // The spring towards the home column (about a one-second pull), stronger the further out it is, so a long run of dense beats
    // still leaves the particles spread across the whole width.
    let vx = ((s.vx[i] as number) + ((s.home[i] as number) - (s.x[i] as number)) * 0.9 * dt) * drag;
    let vy = driftY + ((s.vy[i] as number) - driftY) * drag;
    const v = Math.hypot(vx, vy);
    if (v > MAX_PARTICLE_SPEED * input.intensity) {
      vx = (vx / v) * MAX_PARTICLE_SPEED * input.intensity;
      vy = (vy / v) * MAX_PARTICLE_SPEED * input.intensity;
    }
    let nextX = (s.x[i] as number) + vx * dt * speed;
    // Contained sideways: a soft bounce off the edges (the particle turns back; it never leaves).
    if (nextX < left) {
      nextX = left + (left - nextX);
      vx = Math.abs(vx);
    } else if (nextX > right) {
      nextX = right - (nextX - right);
      vx = -Math.abs(vx);
    }
    // However many beats arrive, a particle stays within a leash of its home column (about a fifth of the width): kicks make it
    // swing out and come back, they never move it for good. This is what keeps the middle filled and the corners from filling up.
    const leash = Math.max(24, (right - left) * MAX_DRIFT_FROM_HOME);
    const home = s.home[i] as number;
    if (nextX > home + leash) {
      nextX = home + leash;
      vx = Math.min(vx, 0);
    } else if (nextX < home - leash) {
      nextX = home - leash;
      vx = Math.max(vx, 0);
    }
    s.vx[i] = vx;
    s.vy[i] = vy;
    s.x[i] = Math.min(right, Math.max(left, nextX));
    s.y[i] = (s.y[i] as number) + vy * dt * speed;
    s.glow[i] = Math.max(0, (s.glow[i] as number) - dt * 2.2);
    // Contained vertically: past the top it is already invisible, so it comes back in at the bottom (also invisible). A kick
    // that pushes one below the bottom is held at the bottom edge.
    if ((s.y[i] as number) < 0) respawn(s, i, input.width, input.height, random, false);
    else if ((s.y[i] as number) > input.height) {
      s.y[i] = input.height;
      s.vy[i] = Math.min(s.vy[i] as number, 0);
    }
  }
}

/** 0..1 visibility from the particle's height: it fades out near the top and in from the bottom, so it never pops in or out. */
export function edgeFade(y: number, height: number): number {
  const band = Math.max(1, height * FADE_BAND);
  const top = Math.min(1, Math.max(0, y / band));
  const bottom = Math.min(1, Math.max(0, (height - y) / band));
  return top * top * (3 - 2 * top) * (bottom * bottom * (3 - 2 * bottom));
}

/** A kick at least this strong, or a snare at least this strong, makes the particles burst. */

/**
 * What the particles burst on. From the analysed song it is the song's REAL drum hits (kick, strong snare), not the steady beat
 * grid: measured on six real songs, the grid (a metronome) sat on a real kick only ~65 % of the time and missed about half of the
 * strong kicks, while the real hits sat on a kick ~72 % of the time and caught more of them; songs with off-beat drums (trap,
 * Punjabi, Jersey club) were the worst for the grid. From the live detector `beat` already comes from the sound itself.
 */
/** A kick or snare from the song's analysis bursts only when it is this strong. */
const KICK_BURST_MIN = 0.3;
const SNARE_BURST_MIN = 0.45;

export function burstOf(levels: Pick<AudioLevels, 'source' | 'beat' | 'hits'>): boolean {
  if (levels.source === 'live') return levels.beat;
  return levels.hits.some((hit) => (hit.band === 0 && hit.strength >= KICK_BURST_MIN) || (hit.band === 1 && hit.strength >= SNARE_BURST_MIN));
}

/** The glow behind the lyrics follows the drum envelopes (not the metronome pulse) when the song is analysed. */
export function glowPulseOf(levels: Pick<AudioLevels, 'source' | 'pulse' | 'kick' | 'snare'>): number {
  return levels.source === 'live' ? levels.pulse : Math.max(levels.kick, levels.snare * 0.8);
}
