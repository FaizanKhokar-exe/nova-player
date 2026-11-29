/**
 * Floating particles: a fixed set that drifts slowly upward and sways, in three depth layers (near ones are bigger, brighter and
 * faster, far ones smaller and dimmer: that is the depth). They are never "born" on a hit. The music only changes how they move
 * and shine: louder music moves them faster, bass swells them a little, treble makes the finest ones twinkle, and on a beat they
 * shake a little and flare (both scaled by the listener's own strength settings). Used by Lyrics Mode only.
 */

export interface Floaters {
  readonly count: number;
  /** Position 0..1 across the canvas. */
  readonly x: Float32Array;
  readonly y: Float32Array;
  /** Depth 0.15..1: 1 is nearest. */
  readonly z: Float32Array;
  /** Individual phase so nothing moves in step. */
  readonly phase: Float32Array;
  /** The finest particles (small and far): the ones that answer to treble. */
  readonly fine: Uint8Array;
  /** Seconds of motion so far. */
  time: number;
  /** Smoothed 0..1 audio levels. */
  energy: number;
  bass: number;
  treble: number;
  /** Smoothed beat pulse 0..1 (quick to rise, quick to let go): drives the shake. */
  beat: number;
  /** Smoothed hit flash 0..1 (slower to let go): drives the glow burst. */
  burst: number;
}

export function createFloaters(count: number, random: () => number): Floaters {
  const f: Floaters = {
    count,
    x: new Float32Array(count),
    y: new Float32Array(count),
    z: new Float32Array(count),
    phase: new Float32Array(count),
    fine: new Uint8Array(count),
    time: 0,
    energy: 0,
    bass: 0,
    treble: 0,
    beat: 0,
    burst: 0,
  };
  for (let i = 0; i < count; i += 1) {
    f.x[i] = random();
    f.y[i] = random();
    // three layers, far ones most numerous
    const layer = random();
    f.z[i] = layer < 0.5 ? 0.15 + random() * 0.25 : layer < 0.82 ? 0.45 + random() * 0.25 : 0.75 + random() * 0.25;
    f.phase[i] = random() * Math.PI * 2;
    f.fine[i] = (f.z[i] as number) < 0.42 && random() < 0.6 ? 1 : 0;
  }
  return f;
}

export interface FloaterInput {
  readonly dtMs: number;
  readonly energy: number;
  readonly bass: number;
  readonly treble: number;
  /** The beat pulse and the hit flash, 0..1 (0 when there is no beat). */
  readonly beat?: number;
  readonly burst?: number;
  /** The listener's intensity choice (about 0.6 / 0.9 / 1.25) - scales speed a little, never the count. */
  readonly gain: number;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

export function stepFloaters(f: Floaters, input: FloaterInput): Floaters {
  const dt = Math.max(0, Math.min(100, input.dtMs)) / 1000;
  const smooth = (value: number, target: number, rise: number, fall: number): number => value + (clamp01(target) - value) * (1 - Math.exp(-dt / (target > value ? rise : fall)));
  f.energy = smooth(f.energy, input.energy, 0.18, 0.9);
  f.bass = smooth(f.bass, input.bass, 0.06, 0.4);
  f.treble = smooth(f.treble, input.treble, 0.05, 0.25);
  f.beat = smooth(f.beat, input.beat ?? 0, 0.03, 0.14);
  f.burst = smooth(f.burst, input.burst ?? 0, 0.04, 0.4);
  f.time += dt;
  const pace = (0.012 + f.energy * 0.05) * Math.max(0.4, Math.min(1.4, input.gain));
  for (let i = 0; i < f.count; i += 1) {
    const z = f.z[i] as number;
    const phase = f.phase[i] as number;
    f.y[i] = (f.y[i] as number) - dt * pace * (0.35 + z * 1.1);
    f.x[i] = (f.x[i] as number) + dt * 0.006 * Math.sin(f.time * (0.35 + z * 0.4) + phase) * (0.5 + z);
    if ((f.y[i] as number) < -0.03) {
      f.y[i] = 1.03; // wraps round: nothing is born or dies, it just comes back in at the bottom
      f.x[i] = (f.x[i] as number) * 0.5 + (0.5 + 0.5 * Math.sin(phase * 7.3)) * 0.5;
    }
    if ((f.x[i] as number) < -0.03) f.x[i] = 1.03;
    else if ((f.x[i] as number) > 1.03) f.x[i] = -0.03;
  }
  return f;
}

export interface LookOptions {
  /** 0..1: how strongly a beat shakes and flares the particles (0 = not at all). */
  readonly beatStrength?: number;
  /** 0..1: baseline brightness and the size of the soft light round each particle. */
  readonly glow?: number;
}

export interface Look {
  /** Radius of the bright core in CSS px, and its opacity. */
  readonly radius: number;
  readonly alpha: number;
  /** Beat shake, in CSS px. */
  readonly dx: number;
  readonly dy: number;
  /** How large the soft halo is, as a multiple of the radius (0 = none), and how bright. */
  readonly halo: number;
  readonly haloAlpha: number;
}

/** How a particle looks right now. Used by the renderer and by the tests. */
export function floaterLook(f: Floaters, i: number, options: LookOptions = {}): Look {
  const strength = clamp01(options.beatStrength ?? 0);
  const glow = clamp01(options.glow ?? 0.5);
  const z = f.z[i] as number;
  const phase = f.phase[i] as number;
  const twinkle = 0.78 + 0.22 * Math.sin(f.time * 3.1 + phase * 3);
  const base = (0.1 + 0.42 * z) * (0.55 + glow * 0.9);
  const flare = 1 + f.burst * strength * (0.9 + glow);
  const alpha = (f.fine[i] === 1 ? base * (0.35 + f.treble * 1.5) * twinkle : base * (0.8 + f.energy * 0.5)) * flare;
  const radius = (0.6 + z * 1.9) * (1 + f.bass * 0.25 + f.beat * strength * 0.35) * (f.fine[i] === 1 ? 0.75 : 1);
  // Shake: a fast, small, per-particle wobble that exists only while the beat pulse does; near particles move more.
  const shake = f.beat * strength * (1.2 + z * 4.5);
  const dx = shake * Math.sin(f.time * 41 + phase * 5);
  const dy = shake * Math.cos(f.time * 37 + phase * 3);
  const halo = glow < 0.05 ? 0 : (2.2 + glow * 2.8) * (1 + f.burst * strength * 0.6);
  const haloAlpha = Math.min(0.6, (0.12 + 0.3 * glow) * (0.5 + z) * flare);
  return { radius, alpha: Math.min(0.9, alpha), dx, dy, halo, haloAlpha };
}
