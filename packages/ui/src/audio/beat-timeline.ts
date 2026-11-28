import { CONFIDENT, ENERGY_RATE, type BeatMap } from './beat-map.js';

/**
 * Plays a beat map back against the song's clock: for every frame it says which hits happened since the last frame and keeps
 * a few smooth, frame-rate independent envelopes (kick, snare, hat, pulse, impact) that effects can read directly.
 *
 * It never guesses: everything comes from the map, and a seek just moves the pointers (nothing fires for the skipped time).
 */

export interface TimelineFrame {
  /** True for exactly the frame a beat (grid beat, or a strong hit when the song has no steady pulse) passed. */
  readonly beat: boolean;
  /** 0..1 strength of that beat (0 when `beat` is false). */
  readonly strength: number;
  /** 0..1 envelopes: jump to the hit's strength, then fall with their own speed. */
  readonly kick: number;
  readonly snare: number;
  readonly hat: number;
  /** Beat pulse: kicks and grid beats, falls over about 0.4 s. */
  readonly pulse: number;
  /** 1 at a drop, falls over about a second. */
  readonly impact: number;
  /** 0..1 how loud this part of the song is compared with its loudest parts. */
  readonly intensity: number;
  readonly bpm: number;
  /** Hits that passed in this frame, for effects that spawn one thing per hit. */
  readonly hits: ReadonlyArray<{ readonly band: 0 | 1 | 2; readonly strength: number }>;
}

export interface Timeline {
  /** `seconds`: the song position being HEARD now; `nowMs`: any monotonic clock (drives the envelope decay). */
  advance(seconds: number, nowMs: number): TimelineFrame;
  reset(): void;
}

/** First index whose time is greater than `seconds`. */
function firstAfter(times: Float32Array, seconds: number): number {
  let low = 0;
  let high = times.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((times[mid] as number) <= seconds) low = mid + 1;
    else high = mid;
  }
  return low;
}

const DECAY_MS = { kick: 150, snare: 120, hat: 70, pulse: 260, impact: 520 };
/** A hit weaker than this does not count as a beat when the song has no steady pulse. */
const FREE_BEAT_MIN = 0.3;
/** More than this many seconds between two frames is a seek or a stall, not playback. */
const JUMP_SECONDS = 0.6;

export function createTimeline(map: BeatMap): Timeline {
  const grid = map.confidence >= CONFIDENT && map.beatTimes.length > 0;
  let lastSeconds: number | undefined;
  let lastMs: number | undefined;
  let beatIndex = 0;
  let hitIndex = 0;
  let dropIndex = 0;
  let kick = 0;
  let snare = 0;
  let hat = 0;
  let pulse = 0;
  let impact = 0;

  const seek = (seconds: number): void => {
    beatIndex = firstAfter(map.beatTimes, seconds);
    hitIndex = firstAfter(map.hitTimes, seconds);
    dropIndex = map.drops.findIndex((time) => time > seconds);
    if (dropIndex < 0) dropIndex = map.drops.length;
  };

  return {
    advance(seconds, nowMs) {
      const dtMs = lastMs === undefined ? 16 : Math.max(0, Math.min(100, nowMs - lastMs));
      const wasSeek = lastSeconds === undefined || seconds < lastSeconds - 0.03 || seconds - lastSeconds > JUMP_SECONDS;
      lastMs = nowMs;
      lastSeconds = seconds;
      const fall = (value: number, ms: number): number => value * Math.exp(-dtMs / ms);
      kick = fall(kick, DECAY_MS.kick);
      snare = fall(snare, DECAY_MS.snare);
      hat = fall(hat, DECAY_MS.hat);
      pulse = fall(pulse, DECAY_MS.pulse);
      impact = fall(impact, DECAY_MS.impact);
      if (wasSeek) {
        seek(seconds);
        kick = snare = hat = pulse = impact = 0;
      }

      let beat = false;
      let strength = 0;
      const hits: Array<{ band: 0 | 1 | 2; strength: number }> = [];
      if (!wasSeek) {
        while (beatIndex < map.beatTimes.length && (map.beatTimes[beatIndex] as number) <= seconds) {
          if (grid) {
            beat = true;
            strength = Math.max(strength, map.beatStrengths[beatIndex] as number);
          }
          beatIndex += 1;
        }
        while (hitIndex < map.hitTimes.length && (map.hitTimes[hitIndex] as number) <= seconds) {
          const band = map.hitBands[hitIndex] as 0 | 1 | 2;
          const value = map.hitStrengths[hitIndex] as number;
          hits.push({ band, strength: value });
          if (band === 0) kick = Math.max(kick, value);
          else if (band === 1) snare = Math.max(snare, value);
          else hat = Math.max(hat, value);
          // Without a steady pulse (free-time music, a voice with a drum) the real hits are the beat.
          if (!grid && band < 2 && value >= FREE_BEAT_MIN) {
            beat = true;
            strength = Math.max(strength, value);
          }
          hitIndex += 1;
        }
        while (dropIndex < map.drops.length && (map.drops[dropIndex] as number) <= seconds) {
          impact = 1;
          dropIndex += 1;
        }
      }
      if (beat) pulse = Math.max(pulse, 0.35 + 0.65 * strength);
      const position = seconds * ENERGY_RATE;
      const index = Math.max(0, Math.min(map.energy.length - 1, Math.floor(position)));
      const next = Math.min(map.energy.length - 1, index + 1);
      const fraction = position - Math.floor(position);
      const intensity = map.energy.length === 0 ? 0.5 : (map.energy[index] as number) * (1 - fraction) + (map.energy[next] as number) * fraction;
      return { beat, strength, kick, snare, hat, pulse, impact, intensity, bpm: grid ? map.bpm : 0, hits };
    },
    reset() {
      lastSeconds = undefined;
      lastMs = undefined;
      kick = snare = hat = pulse = impact = 0;
    },
  };
}
