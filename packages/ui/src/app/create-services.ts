import { createIntroStore } from '../brand/intro-store.js';
import { createUpdateStore } from './update-store.js';
import type { NovaBridge } from '@nova/shared';
import { createAudioControls, type AudioElementLike } from '../audio/audio-controls.js';
import { createAudioEngine } from '../audio/audio-engine.js';
import { createCollectionsStore } from '../collections/collections-store.js';
import { createLibraryStore } from '../library/library-store.js';
import { createThumbnailCache } from '../media/thumbnail-cache.js';
import { createWallpaperStore } from '../media/wallpaper-store.js';
import { createStudioStore } from '../lyricstudio/studio-store.js';
import { createNowPlayingStore } from '../nowplaying/now-playing-store.js';
import { createPlaybackStore, type AudioLike } from '../playback/playback-store.js';
import { createPrefsStore } from '../prefs/prefs-store.js';
import { createThemeStore } from '../theme/theme-store.js';
import { createBeatService } from '../audio/beat-service.js';
import { createVisualBus } from '../visuals/visual-bus.js';
import type { AppServices } from './services.js';
import { createUiStore } from './ui-store.js';

/**
 * Builds every store and service the app needs from the bridge and the one audio element. This is the renderer's
 * composition point (called once by the entry point); tests call it with fakes.
 */
/** A frame is shown one display refresh after it is computed. */
const DISPLAY_LEAD_SECONDS = 0.016;

export function createAppServices(bridge: NovaBridge, audio: AudioLike & AudioElementLike): AppServices {
  const library = createLibraryStore(bridge);
  const playback = createPlaybackStore(bridge, audio);
  const nowPlaying = createNowPlayingStore(bridge, playback);
  const studio = createStudioStore(bridge, playback, () => void nowPlaying.getState().refreshLyrics(), () => {
    const lyrics = nowPlaying.getState().lyrics;
    return lyrics.status === 'ready' && lyrics.availability === 'found' ? lyrics.lines : [];
  });
  const prefs = createPrefsStore();
  const engine = createAudioEngine({ element: audio });
  const audioControls = createAudioControls({ audio, engine, prefs, playback });
  const beats = createBeatService({
    // What is being HEARD now: the element's clock minus the time sound takes to reach the speakers, plus one frame (a frame is
    // shown a vsync after it is computed) and the listener's own correction for Bluetooth and the like.
    heardSeconds: () => playback.getState().livePositionMs() / 1000 - engine.outputLatencySeconds + DISPLAY_LEAD_SECONDS + prefs.getState().beatOffsetMs / 1000,
  });
  const ui = createUiStore();
  // The beat map is only for the Lyrics Mode particles, so a song is studied only while that is on screen: Lyrics Mode open,
  // the particles switched on, something playing. Anywhere else (or with the setting off) no analysis runs at all.
  const syncBeats = (): void => {
    const state = playback.getState();
    const id = state.session?.current?.track.id;
    const shown = ui.getState().nowPlayingOpen && ui.getState().nowPlayingLayout === 'lyrics' && prefs.getState().lyricsParticles;
    if (id === undefined || !shown) beats.load(undefined, () => Promise.resolve(undefined));
    else if (state.engine.playing) beats.load(id, () => state.monoSignal());
  };
  playback.subscribe(syncBeats);
  ui.subscribe(syncBeats);
  prefs.subscribe(syncBeats);
  const visuals = createVisualBus({ engine, beats });
  const collections = createCollectionsStore(bridge);
  // "Recently played" follows the music in real time: a song enters the history once it has played ~5 s (HISTORY_MIN_PLAYED_MS in main), so the list is re-read just after that, and again when playback pauses or stops.
  let historyTimer: ReturnType<typeof setTimeout> | undefined;
  const refreshHistorySoon = (delayMs: number): void => {
    if (historyTimer !== undefined) clearTimeout(historyTimer);
    historyTimer = setTimeout(() => void collections.getState().loadHistory(), delayMs);
  };
  let lastTrack: string | undefined;
  let wasPlaying = false;
  playback.subscribe((state) => {
    const track = state.session?.current?.track.id;
    if (track !== undefined && track !== lastTrack) refreshHistorySoon(5_800);
    lastTrack = track;
    if (wasPlaying && !state.engine.playing) refreshHistorySoon(400);
    wasPlaying = state.engine.playing;
  });
  return {
    bridge,
    library,
    playback,
    nowPlaying,
    theme: createThemeStore(),
    prefs,
    collections,
    wallpaper: createWallpaperStore(bridge),
    audioControls,
    engine,
    visuals,
    beats,
    thumbnails: createThumbnailCache(bridge),
    ui,
    studio,
    updates: createUpdateStore(bridge),
    intro: createIntroStore(),
  };
}
