import { createStore, type StoreApi } from 'zustand/vanilla';
import { EQ_BANDS, EQ_PRESETS, clampDb } from '../audio/eq-presets.js';
import { SPATIAL_DEFAULT, sanitizeSpatial, type SpatialConfig } from '../audio/spatial.js';

/**
 * The viewer's own preferences that are not the colour theme: equaliser, playback speed, spectrum, performance
 * level, wallpaper look and lyrics options. Persisted per viewer in localStorage (every read/write guarded; a blocked
 * store just means the choices last for the session). Every field has a sensible default, so a fresh install looks
 * and behaves well without touching Settings.
 */

export type VisualizerStyle = 'bars' | 'wave';
/** Low / Medium / High, used for the Lyrics Mode particle intensity and density. */
export type ParticleLevel = 'low' | 'medium' | 'high';
export type PerformanceMode = 'auto' | 'high' | 'balanced' | 'low';
/** How the next line arrives: Apple glides the whole list; Karaoke lifts the line and wipes colour across it. (The v0.13 "Magnet" style was removed; a saved "magnet" becomes Apple.) */
export type LyricsAnimation = 'apple' | 'karaoke';
/** What happens to lines already sung: dimmed (default), fading away over the next two lines, or gone at once. */
export type SungLines = 'dim' | 'fade' | 'hide';
export type LyricsAlign = 'left' | 'center';
export type LyricsCase = 'normal' | 'upper' | 'lower' | 'small-caps' | 'capitalize';
export type LyricsFont = 'default' | 'serif' | 'rounded' | 'mono';
export const BEAT_OFFSET_RANGE = { min: -150, max: 300 } as const;
export const TRACK_FADE_SECONDS = [0, 2, 4, 6] as const;
/** Action id -> key name (as in KeyboardEvent.key) the listener assigned to it; absent = the built-in key. */
export type ShortcutOverrides = Readonly<Record<string, string>>;

export const SPEEDS = [0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2] as const;
export const WALLPAPER_DIM_RANGE = { min: 0, max: 90 } as const;
export const WALLPAPER_BLUR_RANGE = { min: 0, max: 40 } as const;

/** A preset the listener saved from the equaliser sliders. */
export interface EqCustomPreset {
  readonly id: string;
  readonly name: string;
  readonly gains: readonly number[];
}
export const EQ_CUSTOM_LIMIT = 12;

export interface Prefs {
  readonly sidebarCollapsed: boolean;
  readonly eqEnabled: boolean;
  readonly eqGains: readonly number[];
  /** Presets the listener saved (at most EQ_CUSTOM_LIMIT). */
  readonly eqCustom: readonly EqCustomPreset[];
  /** 8D audio (live, headphones). */
  readonly spatial: SpatialConfig;
  readonly speed: number;
  readonly visualizer: VisualizerStyle;
  /** Show the live spectrum in the player bar. */
  readonly dockSpectrum: boolean;
  readonly performance: PerformanceMode;
  readonly wallpaperEnabled: boolean;
  /** Percent of black laid over the wallpaper (keeps text readable). */
  readonly wallpaperDim: number;
  /** Blur in px. */
  readonly wallpaperBlur: number;
  /** Blur the lines that are not being sung (Apple-style depth). */
  readonly lyricsDepthBlur: boolean;
  /** The listener agreed to let Lyric Studio send a song's title/artist to lrclib.net when they press Search. */
  readonly lyricsSearchConsent: boolean;
  readonly lyricsAnimation: LyricsAnimation;
  readonly sungLines: SungLines;
  readonly lyricsAlign: LyricsAlign;
  readonly lyricsCase: LyricsCase;
  readonly lyricsFont: LyricsFont;
  /** How strongly the beat moves the visuals (cover pulse, backdrop glow, particles). */
  /** Lyrics Mode particles (the only beat-reactive visual): on/off, intensity, beat reaction 0..100, density, glow 0..100. */
  readonly lyricsParticles: boolean;
  readonly lyricsParticleIntensity: ParticleLevel;
  readonly lyricsBeatStrength: number;
  readonly lyricsParticleDensity: ParticleLevel;
  readonly lyricsGlowStrength: number;
  /** Milliseconds the beat visuals are moved later (+) or earlier (-) to match the speakers: Bluetooth sound arrives late. */
  readonly beatOffsetMs: number;
  /** Seconds of fade-out at the end of each song and fade-in at the start of the next (0 = off). */
  readonly trackFadeSec: number;
  /** The sleep timer lowers the volume over its last 20 seconds instead of stopping abruptly. */
  readonly sleepFade: boolean;
  /** Ask GitHub once after launch whether a newer version exists (the only network use besides lyrics search). */
  readonly autoUpdateCheck: boolean;
  readonly shortcutOverrides: ShortcutOverrides;
}

export interface PrefsActions {
  setSidebarCollapsed(value: boolean): void;
  setEqEnabled(value: boolean): void;
  setEqGains(gains: readonly number[]): void;
  setEqBand(index: number, db: number): void;
  /** Saves the current sliders under a name (a new preset, or replaces one with the same name). `false` when the name is empty or the list is full. */
  saveEqPreset(name: string): boolean;
  deleteEqPreset(id: string): void;
  /** Changes some 8D settings; every value is clamped. */
  setSpatial(change: Partial<SpatialConfig>): void;
  setSpeed(speed: number): void;
  setVisualizer(style: VisualizerStyle): void;
  setDockSpectrum(value: boolean): void;
  setPerformance(mode: PerformanceMode): void;
  setWallpaperEnabled(value: boolean): void;
  setWallpaperDim(value: number): void;
  setWallpaperBlur(value: number): void;
  setLyricsDepthBlur(value: boolean): void;
  setLyricsSearchConsent(value: boolean): void;
  setLyricsAnimation(value: LyricsAnimation): void;
  setSungLines(value: SungLines): void;
  setLyricsAlign(value: LyricsAlign): void;
  setLyricsCase(value: LyricsCase): void;
  setLyricsFont(value: LyricsFont): void;
  setLyricsParticles(value: boolean): void;
  setLyricsParticleIntensity(value: ParticleLevel): void;
  setLyricsBeatStrength(value: number): void;
  setLyricsParticleDensity(value: ParticleLevel): void;
  setLyricsGlowStrength(value: number): void;
  setBeatOffsetMs(value: number): void;
  setTrackFadeSec(value: number): void;
  setSleepFade(value: boolean): void;
  setAutoUpdateCheck(value: boolean): void;
  /** `key` undefined removes the override. */
  setShortcut(action: string, key: string | undefined): void;
  resetAll(): void;
}

export type PrefsState = Prefs & PrefsActions;
export type PrefsStoreApi = StoreApi<PrefsState>;

export const DEFAULT_PREFS: Prefs = {
  sidebarCollapsed: false,
  eqEnabled: false,
  eqGains: EQ_PRESETS[0]!.gains,
  eqCustom: [],
  spatial: SPATIAL_DEFAULT,
  speed: 1,
  visualizer: 'bars',
  dockSpectrum: true,
  performance: 'auto',
  wallpaperEnabled: true,
  wallpaperDim: 45,
  wallpaperBlur: 8,
  lyricsDepthBlur: true,
  lyricsSearchConsent: false,
  lyricsAnimation: 'apple',
  sungLines: 'dim',
  lyricsAlign: 'left',
  lyricsCase: 'normal',
  lyricsFont: 'default',
  lyricsParticles: true,
  lyricsParticleIntensity: 'medium',
  lyricsBeatStrength: 60,
  lyricsParticleDensity: 'medium',
  lyricsGlowStrength: 60,
  beatOffsetMs: 0,
  trackFadeSec: 0,
  sleepFade: true,
  autoUpdateCheck: true,
  shortcutOverrides: {},
};

const KEY = 'raag.prefs.v1';
/** The key before v0.25.0 (RAAG was Nova): read once when the new key is empty, so nobody loses their settings. */
const LEGACY_KEY = 'nova.prefs.v1';
type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): StorageLike | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T => (typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback);

/** The nearest allowed speed (0.5..2). */
export function snapSpeed(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return SPEEDS.reduce((best, candidate) => (Math.abs(candidate - value) < Math.abs(best - value) ? candidate : best), 1 as number);
}

function sanitizeOverrides(raw: unknown): ShortcutOverrides {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [action, key] of Object.entries(raw as Record<string, unknown>)) {
    if (/^[a-zA-Z]{2,24}$/.test(action) && typeof key === 'string' && key.length >= 1 && key.length <= 12) out[action] = key;
  }
  return out;
}

function sanitizeCustom(raw: unknown): readonly EqCustomPreset[] {
  if (!Array.isArray(raw)) return [];
  const out: EqCustomPreset[] = [];
  for (const entry of raw) {
    if (out.length >= EQ_CUSTOM_LIMIT || typeof entry !== 'object' || entry === null) continue;
    const e = entry as Record<string, unknown>;
    const name = typeof e['name'] === 'string' ? e['name'].trim().slice(0, 24) : '';
    const id = typeof e['id'] === 'string' && /^[a-z0-9-]{1,40}$/.test(e['id']) ? e['id'] : '';
    const gains = e['gains'];
    if (name === '' || id === '' || !Array.isArray(gains) || gains.length !== EQ_BANDS.length || !gains.every((g) => typeof g === 'number')) continue;
    out.push({ id, name, gains: (gains as number[]).map(clampDb) });
  }
  return out;
}

function sanitize(raw: unknown): Prefs {
  const p = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const gains = Array.isArray(p.eqGains) && p.eqGains.length === EQ_BANDS.length && p.eqGains.every((g) => typeof g === 'number') ? (p.eqGains as number[]).map(clampDb) : DEFAULT_PREFS.eqGains;
  const num = (value: unknown, fallback: number, min: number, max: number): number => (typeof value === 'number' && Number.isFinite(value) ? clamp(Math.round(value), min, max) : fallback);
  return {
    sidebarCollapsed: p.sidebarCollapsed === true,
    eqEnabled: p.eqEnabled === true,
    eqGains: gains,
    eqCustom: sanitizeCustom(p.eqCustom),
    spatial: sanitizeSpatial(p.spatial),
    speed: typeof p.speed === 'number' ? snapSpeed(p.speed) : DEFAULT_PREFS.speed,
    visualizer: oneOf(p.visualizer, ['bars', 'wave'], DEFAULT_PREFS.visualizer),
    dockSpectrum: typeof p.dockSpectrum === 'boolean' ? p.dockSpectrum : DEFAULT_PREFS.dockSpectrum,
    performance: oneOf(p.performance, ['auto', 'high', 'balanced', 'low'], DEFAULT_PREFS.performance),
    wallpaperEnabled: typeof p.wallpaperEnabled === 'boolean' ? p.wallpaperEnabled : DEFAULT_PREFS.wallpaperEnabled,
    wallpaperDim: num(p.wallpaperDim, DEFAULT_PREFS.wallpaperDim, WALLPAPER_DIM_RANGE.min, WALLPAPER_DIM_RANGE.max),
    wallpaperBlur: num(p.wallpaperBlur, DEFAULT_PREFS.wallpaperBlur, WALLPAPER_BLUR_RANGE.min, WALLPAPER_BLUR_RANGE.max),
    lyricsDepthBlur: typeof p.lyricsDepthBlur === 'boolean' ? p.lyricsDepthBlur : DEFAULT_PREFS.lyricsDepthBlur,
    lyricsSearchConsent: p.lyricsSearchConsent === true,
    lyricsAnimation: oneOf(p.lyricsAnimation, ['apple', 'karaoke'], DEFAULT_PREFS.lyricsAnimation),
    sungLines: oneOf(p.sungLines, ['dim', 'fade', 'hide'], DEFAULT_PREFS.sungLines),
    lyricsAlign: oneOf(p.lyricsAlign, ['left', 'center'], DEFAULT_PREFS.lyricsAlign),
    lyricsCase: oneOf(p.lyricsCase, ['normal', 'upper', 'lower', 'small-caps', 'capitalize'], DEFAULT_PREFS.lyricsCase),
    lyricsFont: oneOf(p.lyricsFont, ['default', 'serif', 'rounded', 'mono'], DEFAULT_PREFS.lyricsFont),
    // A saved v0.18 "Still" backdrop becomes particles off.
    lyricsParticles: typeof p.lyricsParticles === 'boolean' ? p.lyricsParticles : p.lyricsBackdrop !== 'plain',
    lyricsParticleIntensity: oneOf(p.lyricsParticleIntensity, ['low', 'medium', 'high'], DEFAULT_PREFS.lyricsParticleIntensity),
    lyricsBeatStrength: num(p.lyricsBeatStrength, DEFAULT_PREFS.lyricsBeatStrength, 0, 100),
    lyricsParticleDensity: oneOf(p.lyricsParticleDensity, ['low', 'medium', 'high'], DEFAULT_PREFS.lyricsParticleDensity),
    lyricsGlowStrength: num(p.lyricsGlowStrength, DEFAULT_PREFS.lyricsGlowStrength, 0, 100),
    beatOffsetMs: num(p.beatOffsetMs, 0, BEAT_OFFSET_RANGE.min, BEAT_OFFSET_RANGE.max),
    trackFadeSec: typeof p.trackFadeSec === 'number' && (TRACK_FADE_SECONDS as readonly number[]).includes(p.trackFadeSec) ? p.trackFadeSec : 0,
    sleepFade: typeof p.sleepFade === 'boolean' ? p.sleepFade : DEFAULT_PREFS.sleepFade,
    autoUpdateCheck: typeof p.autoUpdateCheck === 'boolean' ? p.autoUpdateCheck : DEFAULT_PREFS.autoUpdateCheck,
    shortcutOverrides: sanitizeOverrides(p.shortcutOverrides),
  };
}

function load(storage: StorageLike | undefined): Prefs {
  try {
    const raw = storage?.getItem(KEY) ?? storage?.getItem(LEGACY_KEY);
    return raw === null || raw === undefined ? DEFAULT_PREFS : sanitize(JSON.parse(raw));
  } catch {
    return DEFAULT_PREFS;
  }
}

export function createPrefsStore(storage: StorageLike | undefined = defaultStorage()): PrefsStoreApi {
  const store = createStore<PrefsState>((set, get) => ({
    ...load(storage),
    setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
    setEqEnabled: (eqEnabled) => set({ eqEnabled }),
    setEqGains: (gains) => set({ eqGains: gains.length === EQ_BANDS.length ? gains.map(clampDb) : get().eqGains }),
    setEqBand: (index, db) => {
      if (index < 0 || index >= EQ_BANDS.length) return;
      const next = [...get().eqGains];
      next[index] = clampDb(db);
      set({ eqGains: next });
    },
    saveEqPreset: (name) => {
      const clean = name.trim().slice(0, 24);
      if (clean === '') return false;
      const existing = get().eqCustom.find((item) => item.name.toLowerCase() === clean.toLowerCase());
      if (existing === undefined && get().eqCustom.length >= EQ_CUSTOM_LIMIT) return false;
      const gains = get().eqGains;
      const id = existing?.id ?? `my-${Date.now().toString(36)}`;
      const entry: EqCustomPreset = { id, name: existing?.name ?? clean, gains };
      set({ eqCustom: existing === undefined ? [...get().eqCustom, entry] : get().eqCustom.map((item) => (item.id === id ? entry : item)) });
      return true;
    },
    deleteEqPreset: (id) => set({ eqCustom: get().eqCustom.filter((item) => item.id !== id) }),
    setSpatial: (change) => set({ spatial: sanitizeSpatial({ ...get().spatial, ...change }) }),
    setSpeed: (speed) => set({ speed: snapSpeed(speed) }),
    setVisualizer: (visualizer) => set({ visualizer }),
    setDockSpectrum: (dockSpectrum) => set({ dockSpectrum }),
    setPerformance: (performance) => set({ performance }),
    setWallpaperEnabled: (wallpaperEnabled) => set({ wallpaperEnabled }),
    setWallpaperDim: (value) => set({ wallpaperDim: clamp(Math.round(value), WALLPAPER_DIM_RANGE.min, WALLPAPER_DIM_RANGE.max) }),
    setWallpaperBlur: (value) => set({ wallpaperBlur: clamp(Math.round(value), WALLPAPER_BLUR_RANGE.min, WALLPAPER_BLUR_RANGE.max) }),
    setLyricsDepthBlur: (lyricsDepthBlur) => set({ lyricsDepthBlur }),
    setLyricsSearchConsent: (lyricsSearchConsent) => set({ lyricsSearchConsent }),
    setLyricsAnimation: (lyricsAnimation) => set({ lyricsAnimation }),
    setSungLines: (sungLines) => set({ sungLines }),
    setLyricsAlign: (lyricsAlign) => set({ lyricsAlign }),
    setLyricsCase: (lyricsCase) => set({ lyricsCase }),
    setLyricsFont: (lyricsFont) => set({ lyricsFont }),
    setLyricsParticles: (lyricsParticles) => set({ lyricsParticles }),
    setLyricsParticleIntensity: (lyricsParticleIntensity) => set({ lyricsParticleIntensity }),
    setLyricsBeatStrength: (value) => set({ lyricsBeatStrength: clamp(Math.round(Number.isFinite(value) ? value : 0), 0, 100) }),
    setLyricsParticleDensity: (lyricsParticleDensity) => set({ lyricsParticleDensity }),
    setLyricsGlowStrength: (value) => set({ lyricsGlowStrength: clamp(Math.round(Number.isFinite(value) ? value : 0), 0, 100) }),
    setBeatOffsetMs: (value) => set({ beatOffsetMs: Math.round(Math.min(BEAT_OFFSET_RANGE.max, Math.max(BEAT_OFFSET_RANGE.min, Number.isFinite(value) ? value : 0))) }),
    setTrackFadeSec: (value) => set({ trackFadeSec: (TRACK_FADE_SECONDS as readonly number[]).includes(value) ? value : 0 }),
    setSleepFade: (sleepFade) => set({ sleepFade }),
    setAutoUpdateCheck: (autoUpdateCheck) => set({ autoUpdateCheck }),
    setShortcut: (action, key) => {
      const next = { ...get().shortcutOverrides };
      if (key === undefined) delete next[action];
      else next[action] = key;
      set({ shortcutOverrides: sanitizeOverrides(next) });
    },
    resetAll: () => set({ ...DEFAULT_PREFS }),
  }));
  store.subscribe((s) => {
    try {
      const value: Prefs = {
        sidebarCollapsed: s.sidebarCollapsed,
        eqEnabled: s.eqEnabled,
        eqGains: s.eqGains,
        eqCustom: s.eqCustom,
        spatial: s.spatial,
        speed: s.speed,
        visualizer: s.visualizer,
        dockSpectrum: s.dockSpectrum,
        performance: s.performance,
        wallpaperEnabled: s.wallpaperEnabled,
        wallpaperDim: s.wallpaperDim,
        wallpaperBlur: s.wallpaperBlur,
        lyricsDepthBlur: s.lyricsDepthBlur,
        lyricsSearchConsent: s.lyricsSearchConsent,
        lyricsAnimation: s.lyricsAnimation,
        sungLines: s.sungLines,
        lyricsAlign: s.lyricsAlign,
        lyricsCase: s.lyricsCase,
        lyricsFont: s.lyricsFont,
        lyricsParticles: s.lyricsParticles,
        lyricsParticleIntensity: s.lyricsParticleIntensity,
        lyricsBeatStrength: s.lyricsBeatStrength,
        lyricsParticleDensity: s.lyricsParticleDensity,
        lyricsGlowStrength: s.lyricsGlowStrength,
        beatOffsetMs: s.beatOffsetMs,
        trackFadeSec: s.trackFadeSec,
        sleepFade: s.sleepFade,
        autoUpdateCheck: s.autoUpdateCheck,
        shortcutOverrides: s.shortcutOverrides,
      };
      storage?.setItem(KEY, JSON.stringify(value));
    } catch {
      /* blocked storage: the choice lasts for this session */
    }
  });
  return store;
}
