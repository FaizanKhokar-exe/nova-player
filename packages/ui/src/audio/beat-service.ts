import { analyseBeats, CONFIDENT, type BeatMap } from './beat-map.js';
import { createTimeline, type Timeline, type TimelineFrame } from './beat-timeline.js';

/**
 * Keeps the beat map of the song that is playing: analyses it in the background the first time it plays (a second or two, in
 * small slices so the window keeps painting), remembers the last few songs in memory, and answers "what is happening in the
 * music right now" for the visuals. While a song has no map yet - or cannot get one - it answers `undefined` and the live
 * detector stays in charge, so nothing ever waits for the analysis.
 *
 * Nothing is stored on disk and nothing leaves the computer.
 */

export interface BeatStatus {
  readonly state: 'idle' | 'analysing' | 'ready' | 'unavailable';
  readonly trackId?: string;
  readonly bpm?: number;
  readonly confidence?: number;
  /** True when the beat grid is trusted (steady pulse); false = the real hits are used instead. */
  readonly grid?: boolean;
}

export interface BeatService {
  /** The music at this moment, or undefined when no map is ready for the playing song. */
  frame(nowMs: number): TimelineFrame | undefined;
  status(): BeatStatus;
  /** Called when the playing song changes (or starts): begins the analysis if needed. */
  load(trackId: string | undefined, signal: () => Promise<{ samples: Float32Array; sampleRate: number } | undefined>, name?: string): void;
  subscribe(listener: () => void): () => void;
}

export interface BeatServiceOptions {
  /** The song position being HEARD, in seconds (the caller subtracts output latency and adds the user's offset). */
  readonly heardSeconds: () => number;
  readonly yieldNow?: () => Promise<void>;
  readonly analyse?: typeof analyseBeats;
  readonly capacity?: number;
}

export function createBeatService(options: BeatServiceOptions): BeatService {
  const yieldNow = options.yieldNow ?? (() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
  const analyse = options.analyse ?? analyseBeats;
  const capacity = options.capacity ?? 12;
  /** `null` = analysed and not usable (too long / failed): do not try again this session. */
  const maps = new Map<string, BeatMap | null>();
  const listeners = new Set<() => void>();
  let currentId: string | undefined;
  let timeline: Timeline | undefined;
  let analysing = false;

  const notify = (): void => listeners.forEach((listener) => listener());
  const remember = (trackId: string, map: BeatMap | null): void => {
    maps.delete(trackId);
    maps.set(trackId, map);
    while (maps.size > capacity) {
      const oldest = maps.keys().next().value;
      if (oldest === undefined) break;
      maps.delete(oldest);
    }
  };
  const select = (trackId: string): void => {
    const map = maps.get(trackId);
    timeline = map === undefined || map === null ? undefined : createTimeline(map);
  };

  return {
    frame(nowMs) {
      return timeline?.advance(options.heardSeconds(), nowMs);
    },
    status() {
      if (currentId === undefined) return { state: 'idle' };
      const map = maps.get(currentId);
      if (map === undefined) return { state: analysing ? 'analysing' : 'idle', trackId: currentId };
      if (map === null) return { state: 'unavailable', trackId: currentId };
      return { state: 'ready', trackId: currentId, bpm: map.bpm, confidence: map.confidence, grid: map.confidence >= CONFIDENT };
    },
    load(trackId, signal, name) {
      if (trackId === currentId) return;
      currentId = trackId;
      timeline = undefined;
      analysing = false;
      if (trackId === undefined) {
        notify();
        return;
      }
      const known = maps.get(trackId);
      if (known !== undefined) {
        remember(trackId, known); // refresh its place: the songs played most recently are the ones kept
        select(trackId);
        notify();
        return;
      }
      analysing = true;
      notify();
      void (async () => {
        let map: BeatMap | null = null;
        try {
          const mono = await signal();
          if (mono !== undefined && currentId === trackId) {
            map = (await analyse(mono, { ...(name === undefined ? {} : { name }), yieldNow, cancelled: () => currentId !== trackId })) ?? null;
          } else if (currentId !== trackId) {
            return; // the song changed while it loaded: a newer call is in charge
          }
        } catch {
          map = null;
        }
        if (currentId === trackId) {
          analysing = false;
          remember(trackId, map);
          select(trackId);
          notify();
        } else if (map !== null) {
          remember(trackId, map); // finished just as the song changed: keep it for next time
        }
      })();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
