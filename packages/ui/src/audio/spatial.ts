/**
 * 8D audio, the pure part: the settings, their limits, the orbit geometry and the room's impulse response. No Web Audio in here,
 * so all of it is unit-testable; `audio-engine.ts` turns it into nodes.
 *
 * What 8D is: the song seems to circle around the listener's head. It is built for headphones and earbuds (the head-related
 * transfer function that places a sound in 3D only means something when each ear hears its own channel) and is done live,
 * on the audio that is playing: nothing is stored and no file is ever changed.
 */

export interface SpatialConfig {
  readonly enabled: boolean;
  /** Seconds the sound takes to go once round the head. */
  readonly secondsPerTurn: number;
  /** 0..1: how far out to the sides it swings (small = stays near the front, large = wide). */
  readonly width: number;
  /** 0..1: how much of the sound is the "room" (a soft, short reverb that makes the circling feel outside the head). */
  readonly room: number;
  readonly direction: 'clockwise' | 'counter';
}

export const SPATIAL_SECONDS_RANGE = { min: 3, max: 40 } as const;

export const SPATIAL_DEFAULT: SpatialConfig = { enabled: false, secondsPerTurn: 12, width: 0.7, room: 0.25, direction: 'clockwise' };

export interface SpatialPreset {
  readonly id: string;
  readonly label: string;
  readonly secondsPerTurn: number;
  readonly width: number;
  readonly room: number;
}

export const SPATIAL_PRESETS: readonly SpatialPreset[] = [
  { id: 'gentle', label: 'Gentle', secondsPerTurn: 20, width: 0.55, room: 0.2 },
  { id: 'classic', label: 'Classic 8D', secondsPerTurn: 12, width: 0.75, room: 0.3 },
  { id: 'swirl', label: 'Swirl', secondsPerTurn: 6, width: 0.9, room: 0.3 },
  { id: 'wide', label: 'Wide room', secondsPerTurn: 14, width: 1, room: 0.55 },
];

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const finite = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);

/** Any stored/typed value -> a valid config (never throws, never leaves a range). */
export function sanitizeSpatial(raw: unknown): SpatialConfig {
  const p = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    enabled: p['enabled'] === true,
    secondsPerTurn: clamp(Math.round(finite(p['secondsPerTurn'], SPATIAL_DEFAULT.secondsPerTurn) * 2) / 2, SPATIAL_SECONDS_RANGE.min, SPATIAL_SECONDS_RANGE.max),
    width: clamp(Math.round(finite(p['width'], SPATIAL_DEFAULT.width) * 100) / 100, 0, 1),
    room: clamp(Math.round(finite(p['room'], SPATIAL_DEFAULT.room) * 100) / 100, 0, 1),
    direction: p['direction'] === 'counter' ? 'counter' : 'clockwise',
  };
}

/** The distance the sound circles at (metres in the panner's space). Everything sits on or inside this radius, so the level never rises above the original. */
export const ORBIT_RADIUS = 2;

/** How wide the side-to-side swing is, as a fraction of the radius, for a `width` of 0..1. Never below 0.35: a nearly mono swing would barely move. */
export const swingFor = (width: number): number => 0.35 + 0.65 * clamp(width, 0, 1);

/** Where the sound is at `seconds` into the effect (x to the listener's right, z towards the front is negative). Used by the engine's tests and the on-screen orbit. */
export function orbitPosition(config: SpatialConfig, seconds: number): { x: number; z: number } {
  const angle = (2 * Math.PI * seconds) / config.secondsPerTurn;
  const side = config.direction === 'counter' ? -1 : 1;
  return { x: side * ORBIT_RADIUS * swingFor(config.width) * Math.sin(angle), z: -ORBIT_RADIUS * Math.cos(angle) };
}

/** A small deterministic generator (the interface may not use Math.random; a fixed seed also makes the room sound the same every time). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A short, soft "room": exponentially decaying noise, different in each ear (that difference is what makes it feel wide), with
 * the very beginning faded in so it never clicks. About 0.9 s long.
 */
export function roomImpulse(sampleRate: number, seconds = 0.9): [Float32Array, Float32Array] {
  const length = Math.max(64, Math.round(sampleRate * seconds));
  const make = (seed: number): Float32Array => {
    const random = mulberry32(seed);
    const out = new Float32Array(length);
    const attack = Math.max(1, Math.round(sampleRate * 0.004));
    let low = 0;
    for (let i = 0; i < length; i += 1) {
      const decay = Math.exp((-6.9 * i) / length); // -60 dB at the end
      low += 0.35 * ((random() * 2 - 1) - low); // a gentle low-pass: a warm room, not a hiss
      out[i] = low * decay * Math.min(1, i / attack);
    }
    return out;
  };
  return [make(0x8d8d), make(0xd8d8)];
}
