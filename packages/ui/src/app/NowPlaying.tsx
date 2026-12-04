import { HeartButton } from './parts.js';
import { useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { useNowPlaying } from '../nowplaying/NowPlayingStoreProvider.js';
import { Artwork } from '../nowplaying/Artwork.js';
import { usePlaybackStore } from '../playback/PlaybackStoreProvider.js';
import { Icon, type IconName } from '../theme/Icon.js';
import { LyricsParticles } from '../visuals/LyricsParticles.js';
import { Spectrum } from '../visuals/Spectrum.js';
import { Lyrics } from './Lyrics.js';
import { SeekBar } from './SeekBar.js';
import { usePrefs, useServices, useUi } from './services.js';
import type { NowPlayingLayout } from './ui-store.js';

const MODES: ReadonlyArray<{ id: NowPlayingLayout; label: string; icon: IconName }> = [
  { id: 'full', label: 'Now Playing', icon: 'nowplaying' },
  { id: 'lyrics', label: 'Lyrics Mode', icon: 'sparkles' },
  { id: 'art', label: 'Visualizer', icon: 'bars' },
];

/**
 * The full-screen player. Three layouts:
 *  - Now Playing: cover, controls and a live spectrum on the left, the lyrics beside them.
 *  - Lyrics Mode: a distinct, immersive layout - big lyrics over a backdrop that MOVES WITH THE BEAT
 *    (particles by default; plain in Settings).
 *  - Visualizer: the cover and a large spectrum.
 * The backdrop is the cover art itself, blurred, so every song gets its own colours.
 */
/** How long the closing animation runs before the screen is removed (matches `nx-np-out` in the stylesheet; instant under Reduce motion). */
const EXIT_MS = 260;
/** The top bar (close, views, spectrum style, queue) steps aside after this long without you using it, and comes back when you move to the top edge. */
export const TOP_BAR_IDLE_MS = 4000;
/** How close to the top edge (px) the pointer must be to bring the bar back. */
export const TOP_BAR_HOT_ZONE_PX = 96;

/**
 * Shows the top bar for a moment, hides it after `TOP_BAR_IDLE_MS`, and shows it again whenever the pointer is in the top
 * edge, a key is pressed or focus lands in it. It never hides while the pointer or focus is inside it. Only an opacity change:
 * the controls stay in the page (screen readers and keyboard keep working).
 */
function useAutoHideTopBar(root: React.RefObject<HTMLDivElement | null>, bar: React.RefObject<HTMLDivElement | null>): boolean {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    const element = root.current;
    if (element === null) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = (): void => {
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => {
        const bar_ = bar.current;
        const busy = bar_ !== null && (bar_.matches(':hover') || bar_.contains(document.activeElement));
        if (busy) arm();
        else setShown(false);
      }, TOP_BAR_IDLE_MS);
    };
    const wake = (): void => {
      setShown(true);
      arm();
    };
    const onMove = (event: PointerEvent): void => {
      if (event.clientY <= TOP_BAR_HOT_ZONE_PX) wake();
    };
    const onKey = (): void => wake();
    arm();
    element.addEventListener('pointermove', onMove);
    element.addEventListener('pointerdown', onMove);
    window.addEventListener('keydown', onKey);
    const barElement = bar.current;
    barElement?.addEventListener('focusin', wake);
    return () => {
      if (timer !== undefined) clearTimeout(timer);
      element.removeEventListener('pointermove', onMove);
      element.removeEventListener('pointerdown', onMove);
      window.removeEventListener('keydown', onKey);
      barElement?.removeEventListener('focusin', wake);
    };
  }, [root, bar]);
  return shown;
}

export function NowPlayingScreen() {
  const open = useUi((s) => s.nowPlayingOpen);
  const { theme } = useServices();
  const reduceMotion = useStore(theme, (s) => s.reduceMotion);
  // The screen stays mounted while it animates away, so closing glides down instead of vanishing.
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  useEffect(() => {
    if (open || !mounted) return;
    const timer = setTimeout(() => setMounted(false), reduceMotion ? 0 : EXIT_MS);
    return () => clearTimeout(timer);
  }, [open, mounted, reduceMotion]);
  if (!open && !mounted) return null;
  return <NowPlayingLayer closing={!open} />;
}

function NowPlayingLayer({ closing }: { closing: boolean }) {
  const { ui, playback, collections, theme, audioControls, prefs } = useServices();
  const layout = useUi((s) => s.nowPlayingLayout);
  const root = useRef<HTMLDivElement | null>(null);
  const topBar = useRef<HTMLDivElement | null>(null);
  const topShown = useAutoHideTopBar(root, topBar);
  const track = usePlaybackStore((s) => s.session?.current?.track);
  const repeat = usePlaybackStore((s) => s.session?.repeatMode ?? 'off');
  const shuffle = usePlaybackStore((s) => s.session?.shuffle ?? false);
  const canNext = usePlaybackStore((s) => s.session?.canNext ?? false);
  const playing = usePlaybackStore((s) => s.engine.playing);
  const queueOpen = usePlaybackStore((s) => s.queue.open);
  const artwork = useNowPlaying((s) => s.artwork);
  const favorite = useStore(collections, (s) => (track === undefined ? false : s.favoriteIds.has(track.id)));
  const reduceMotion = useStore(theme, (s) => s.reduceMotion);
  const visualizer = usePrefs((s) => s.visualizer);
  const lyricsParticles = usePrefs((s) => s.lyricsParticles);
  const act = playback.getState();

  // Make sure the audio graph exists while a visual is on screen.
  useEffect(() => audioControls.getState().activateEngine(), [audioControls]);

  const showLyrics = layout !== 'art';
  // The particles belong to Lyrics Mode alone: nowhere else is anything driven by the beat.
  const particles = layout === 'lyrics' && lyricsParticles;

  return (
    <div ref={root} className="nx-np" data-layout={layout} data-closing={closing ? 'true' : undefined} inert={closing || undefined} data-testid="now-playing" role="dialog" aria-modal="true" aria-label="Now Playing">
      <div className="nx-np-bg" aria-hidden="true">
        {artwork.status === 'found' && artwork.dataUrl !== undefined ? (
          <div key={artwork.dataUrl} className="nx-np-art" data-testid="np-backdrop" style={{ backgroundImage: `url("${artwork.dataUrl}")`, animation: 'nx-fade 700ms var(--ease-out)' }} />
        ) : (
          <div className="nx-np-art nx-np-art--fallback" data-testid="np-backdrop" />
        )}
        <div className="nx-np-vignette" />
        {particles && <LyricsParticles reduceMotion={reduceMotion} />}
      </div>

      <div ref={topBar} className="nx-np-top" data-shown={topShown ? 'true' : 'false'} data-testid="np-top">
        <button type="button" className="nx-icon-btn" aria-label="Close Now Playing" data-testid="np-close" onClick={() => ui.getState().closeNowPlaying()}>
          <Icon name="chevronDown" size={26} />
        </button>
        <div className="nx-np-modes" role="group" aria-label="View">
          {MODES.map((mode) => (
            <button key={mode.id} type="button" aria-pressed={layout === mode.id} data-testid={`np-mode-${mode.id}`} onClick={() => ui.getState().setNowPlayingLayout(mode.id)}>
              <Icon name={mode.icon} size={16} /> <span>{mode.label}</span>
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 4 }}>
          {layout !== 'lyrics' && (
            <button type="button" className="nx-icon-btn" aria-label={`Spectrum style: ${visualizer}`} data-testid="np-spectrum-style" onClick={() => prefs.getState().setVisualizer(visualizer === 'bars' ? 'wave' : visualizer === 'wave' ? 'ring' : 'bars')}>
              <Icon name="bars" size={20} />
            </button>
          )}
          <button type="button" className="nx-icon-btn" aria-label="Queue" aria-pressed={queueOpen} onClick={() => { act.setQueueOpen(!queueOpen); ui.getState().closeNowPlaying(); }}>
            <Icon name="queue" size={20} />
          </button>
        </div>
      </div>

      <div className="nx-np-stage">
        <div className="nx-np-left">
          <div className="nx-np-cover" data-testid="np-cover">
            <div className="nx-np-cover-art"><Artwork size="100%" title={track?.title} seed={track?.album ?? track?.title} /></div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, minWidth: 0 }}>
            <div style={{ minWidth: 0, flex: '1 1 auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span className="nx-np-title nx-clamp-2 nx-text" dir="auto" data-testid="np-title">{track?.title ?? 'Nothing playing'}</span>
              <span className="nx-np-artist nx-ellipsis nx-text" dir="auto" data-testid="np-artist">{track?.artist ?? ''}</span>
            </div>
            {track !== undefined && (
              <div className="nx-np-actions">
              <button type="button" className="nx-icon-btn" aria-label="Edit song info" data-testid="np-edit-info" onClick={() => ui.getState().openModal({ kind: 'edit-info', track })}><Icon name="edit" size={20} /></button>
  <HeartButton size={22} favorite={favorite} label={favorite ? 'Remove from Favorites' : 'Add to Favorites'} testId="np-heart" onToggle={() => void collections.getState().toggleFavorite(track.id)} />
              </div>
            )}
          </div>
          <SeekBar stacked />
          <div className="nx-np-controls">
            <button type="button" className="nx-icon-btn" aria-label="Shuffle" aria-pressed={shuffle} disabled={track === undefined} onClick={() => void act.setShuffle(!shuffle)}><Icon name="shuffle" size={21} /></button>
            <button type="button" className="nx-icon-btn" aria-label="Previous" disabled={track === undefined} onClick={() => void act.previous()}><Icon name="prev" size={26} /></button>
            <button type="button" className="nx-play nx-play--big" aria-label={playing ? 'Pause' : 'Play'} data-testid="np-play" disabled={track === undefined} onClick={() => act.togglePlay()}><Icon name={playing ? 'pause' : 'play'} size={28} /></button>
            <button type="button" className="nx-icon-btn" aria-label="Next" disabled={track === undefined || !canNext} onClick={() => void act.next()}><Icon name="next" size={26} /></button>
            <button type="button" className="nx-icon-btn" aria-label={`Repeat: ${repeat}`} aria-pressed={repeat !== 'off'} disabled={track === undefined} onClick={() => void act.cycleRepeatMode()}><Icon name={repeat === 'one' ? 'repeatOne' : 'repeat'} size={21} /></button>
          </div>
          {layout !== 'lyrics' && (
            <div key={layout} className="nx-np-spectrum" data-testid="np-spectrum">
              <Spectrum style={visualizer} bars={layout === 'art' ? 72 : 44} mirror={visualizer === 'bars' && layout === 'art'} />
            </div>
          )}
        </div>
        {showLyrics && <Lyrics />}
      </div>
    </div>
  );
}
