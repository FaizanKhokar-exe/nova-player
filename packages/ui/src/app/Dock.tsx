import { HeartButton } from './parts.js';
import { useEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { usePlaybackStore } from '../playback/PlaybackStoreProvider.js';
import { Icon } from '../theme/Icon.js';
import { Spectrum } from '../visuals/Spectrum.js';
import { useNowPlaying, useNowPlayingStoreApi } from '../nowplaying/NowPlayingStoreProvider.js';
import { useActions } from './actions.js';
import { LyricsBadge } from './Lyrics.js';
import { Cover } from './Cover.js';
import { SeekBar } from './SeekBar.js';
import { useAudioControls, usePrefs, useServices, useUi } from './services.js';

/** The player bar. Opaque (never see-through over the content), always the same height, every control a real button. */
export function Dock() {
  const { playback, collections, ui, audioControls, thumbnails, visuals, theme } = useServices();
  const actions = useActions();
  const nowPlayingStore = useNowPlayingStoreApi();
  const customCover = useNowPlaying((s) => s.artwork.custom === true);
  const coverButton = useRef<HTMLButtonElement | null>(null);
  const artButton = useRef<HTMLButtonElement | null>(null);
  const glow = useRef<HTMLSpanElement | null>(null);
  const reduceMotion = useStore(theme, (s) => s.reduceMotion);
  const beatStyle = usePrefs((s) => s.beatIntensity);
  const dockPlaying = useStore(playback, (s) => s.engine.playing);

  // A quiet pulse in the player bar: the cover breathes a little and a thin glow runs along the top edge. Only these two elements are
  // touched (transform + opacity), and nothing runs while paused, hidden, or with Beat effect off / reduced motion.
  useEffect(() => {
    const cover = artButton.current;
    const line = glow.current;
    if (reduceMotion || beatStyle === 'off' || !dockPlaying || (cover === null && line === null)) return;
    const gain = { subtle: 0.55, normal: 0.8, strong: 1 }[beatStyle];
    let shown = 0;
    let lastMs = performance.now();
    const off = visuals.subscribe((frame) => {
      const now = performance.now();
      const dt = Math.min(64, now - lastMs);
      lastMs = now;
      const target = Math.min(1, frame.levels.pulse * gain);
      shown += (target - shown) * (1 - Math.exp(-dt / (target > shown ? 40 : 220)));
      const value = shown < 0.004 ? '0' : shown.toFixed(3);
      cover?.style.setProperty('--dock-beat', value);
      line?.style.setProperty('--dock-beat', value);
    });
    return () => {
      off();
      cover?.style.setProperty('--dock-beat', '0');
      line?.style.setProperty('--dock-beat', '0');
    };
  }, [visuals, reduceMotion, beatStyle, dockPlaying, playback]);
  const current = usePlaybackStore((s) => s.session?.current);
  const repeat = usePlaybackStore((s) => s.session?.repeatMode ?? 'off');
  const shuffle = usePlaybackStore((s) => s.session?.shuffle ?? false);
  const canNext = usePlaybackStore((s) => s.session?.canNext ?? false);
  const playing = usePlaybackStore((s) => s.engine.playing);
  const volume = usePlaybackStore((s) => s.engine.volume);
  const muted = usePlaybackStore((s) => s.engine.muted);
  const queueOpen = usePlaybackStore((s) => s.queue.open);
  const error = usePlaybackStore((s) => s.error);
  const favorite = useStore(collections, (s) => (current === undefined ? false : s.favoriteIds.has(current.track.id)));
  const speed = usePrefs((s) => s.speed);
  const dockSpectrum = usePrefs((s) => s.dockSpectrum);
  const visualizer = usePrefs((s) => s.visualizer);
  const sleep = useAudioControls((s) => s.sleep);
  const npOpen = useUi((s) => s.nowPlayingOpen);
  const speedButton = useRef<HTMLButtonElement | null>(null);
  const eqButton = useRef<HTMLButtonElement | null>(null);
  const eqOn = usePrefs((s) => s.eqEnabled);
  const sleepButton = useRef<HTMLButtonElement | null>(null);

  const track = current?.track;
  const act = playback.getState();
  const anchorOf = (button: HTMLButtonElement | null) => {
    const rect = button?.getBoundingClientRect();
    return { left: rect?.left ?? 0, top: rect?.top ?? 0, width: rect?.width ?? 0, height: rect?.height ?? 0 };
  };

  return (
    <footer className="nx-dock" aria-label="Player" data-testid="player-bar" data-state={error !== undefined ? 'error' : track === undefined ? 'empty' : playing ? 'playing' : 'paused'} data-expandable={track !== undefined} onClick={(event) => {
      // Clicking the bar itself (not one of its controls) opens Now Playing.
      if (track === undefined || (event.target as HTMLElement).closest('button, input, a, [role="slider"], .nx-dock-error') !== null) return;
      audioControls.getState().activateEngine();
      ui.getState().openNowPlaying('full');
    }}>
      <span ref={glow} className="nx-dock-glow" aria-hidden="true" />
      {error !== undefined && (
        <div className="nx-dock-error" role="alert" data-testid="player-error">
          <Icon name="close" size={16} />
          <span className="nx-ellipsis nx-text">{error.message}</span>
          {error.retryable && <button type="button" className="nx-btn nx-btn--small" onClick={() => act.togglePlay()}>Try again</button>}
          <button type="button" className="nx-btn nx-btn--small nx-btn--ghost" aria-label="Dismiss error" onClick={() => act.dismissError()}>Dismiss</button>
        </div>
      )}
      <div className="nx-dock-track">
        {track === undefined ? (
          <div className="nx-dock-meta"><span className="nx-dock-title nx-muted" data-testid="player-title">Nothing playing</span><span className="nx-dock-artist nx-faint">Pick a song to start</span></div>
        ) : (
          <>
            <button type="button" ref={artButton} className="nx-icon-btn nx-dock-cover" style={{ width: 58, height: 58, borderRadius: 12, padding: 0 }} aria-label="Open Now Playing" onClick={() => ui.getState().openNowPlaying('full')}>
              <Cover trackId={track.id} seed={track.album ?? track.title} size="sm" label="" className="" />
            </button>
            <div className="nx-dock-meta">
              <span className="nx-dock-title nx-ellipsis nx-text" dir="auto" data-testid="player-title">{track.title}</span>
              <span className="nx-dock-artist nx-ellipsis nx-text" dir="auto" data-testid="player-artist">{track.artist}</span>
            </div>
            <div className="nx-dock-actions">
            <button type="button" className="nx-icon-btn nx-icon-btn--small" aria-label="Edit song info" data-testid="player-edit-info" onClick={() => ui.getState().openModal({ kind: 'edit-info', track })}><Icon name="edit" size={16} /></button>
            <HeartButton className="nx-icon-btn--small" favorite={favorite} label={favorite ? 'Remove from Favorites' : 'Add to Favorites'} testId="player-heart" onToggle={() => void collections.getState().toggleFavorite(track.id)} />
            </div>
          </>
        )}
      </div>

      <div className="nx-dock-center">
        <div className="nx-dock-controls">
          <button type="button" className="nx-icon-btn" aria-label="Shuffle" data-keys="S" aria-pressed={shuffle} data-testid="player-shuffle" onClick={() => void act.setShuffle(!shuffle)}>
            <Icon name="shuffle" size={19} />
          </button>
          <button type="button" className="nx-icon-btn" aria-label="Previous" data-keys="Ctrl+←" data-testid="player-previous" disabled={track === undefined} onClick={() => void act.previous()}>
            <Icon name="prev" size={22} />
          </button>
          <button type="button" className="nx-play" aria-label={playing ? 'Pause' : 'Play'} data-keys="Space" data-testid="player-play" disabled={track === undefined} onClick={() => act.togglePlay()}>
            <Icon name={playing ? 'pause' : 'play'} size={22} />
          </button>
          <button type="button" className="nx-icon-btn" aria-label="Next" data-keys="Ctrl+→" data-testid="player-next" disabled={track === undefined || !canNext} onClick={() => void act.next()}>
            <Icon name="next" size={22} />
          </button>
          <button type="button" className="nx-icon-btn" aria-label={`Repeat: ${repeat}`} data-keys="R" aria-pressed={repeat !== 'off'} data-testid="player-repeat" onClick={() => void act.cycleRepeatMode()}>
            <Icon name={repeat === 'one' ? 'repeatOne' : 'repeat'} size={19} />
          </button>
        </div>
        <SeekBar />
      </div>

      <div className="nx-dock-right">
        {dockSpectrum && !npOpen && (
          <div className="nx-dock-spectrum" data-testid="dock-spectrum">
            <Spectrum style={visualizer === 'ring' ? 'bars' : visualizer} bars={16} />
          </div>
        )}
        <LyricsBadge />
        <button ref={coverButton} type="button" className="nx-icon-btn" aria-label="Cover picture" data-testid="player-cover-menu" disabled={track === undefined} data-active={customCover} onClick={() => {
          const rect = anchorOf(coverButton.current);
          const refresh = (): void => thumbnails.clear();
          actions.showMenuAt(rect.left, rect.top - 8, [
            { kind: 'item', id: 'cover-choose', label: 'Choose a cover picture…', icon: 'image', run: () => void nowPlayingStore?.getState().attachArtwork().then((message) => { refresh(); if (message !== undefined) playback.setState({ notice: message }); }) },
            ...(customCover ? [{ kind: 'item' as const, id: 'cover-remove', label: 'Remove my cover picture', icon: 'trash' as const, run: () => void nowPlayingStore?.getState().detachArtwork().then(refresh) }] : []),
          ]);
        }}>
          <Icon name="image" size={19} />
        </button>
        <button type="button" className="nx-icon-btn" aria-label="Lyrics" data-keys="L" data-testid="player-lyrics" disabled={track === undefined} onClick={() => ui.getState().openNowPlaying('lyrics')}>
          <Icon name="lyrics" size={19} />
        </button>
        <button ref={eqButton} type="button" className="nx-icon-btn" aria-label="Equalizer" data-active={eqOn} data-testid="player-eq" onClick={() => ui.getState().openPopover({ kind: 'eq', anchor: anchorOf(eqButton.current) })}>
          <Icon name="eq" size={19} />
        </button>
        <button ref={speedButton} type="button" className="nx-icon-btn" aria-label={`Playback speed ${speed}×`} data-active={speed !== 1} data-testid="player-speed" onClick={() => ui.getState().openPopover({ kind: 'speed', anchor: anchorOf(speedButton.current) })}>
          <Icon name="speed" size={19} />
        </button>
        <button ref={sleepButton} type="button" className="nx-icon-btn" aria-label="Sleep timer" data-active={sleep.mode !== 'off'} data-testid="player-sleep" onClick={() => ui.getState().openPopover({ kind: 'sleep', anchor: anchorOf(sleepButton.current) })}>
          <Icon name="timer" size={19} />
        </button>
        <button type="button" className="nx-icon-btn" aria-label="Queue" data-keys="Q" aria-pressed={queueOpen} data-testid="player-queue" onClick={() => act.setQueueOpen(!queueOpen)}>
          <Icon name="queue" size={19} />
        </button>
        <button type="button" className="nx-icon-btn" aria-label={muted ? 'Unmute' : 'Mute'} data-keys="M" aria-pressed={muted} data-testid="player-mute" onClick={() => act.toggleMute()}>
          <Icon name={muted || volume === 0 ? 'mute' : 'volume'} size={19} />
        </button>
        <input
          type="range"
          className="nx-range nx-volume"
          aria-label="Volume" data-keys="↑ / ↓"
          data-testid="player-volume"
          min={0}
          max={100}
          value={Math.round((muted ? 0 : volume) * 100)}
          style={{ ['--fill' as string]: `${Math.round((muted ? 0 : volume) * 100)}%` }}
          onChange={(event) => act.setVolume(Number(event.currentTarget.value) / 100)}
        />
        <button type="button" className="nx-icon-btn" aria-label="Open Now Playing" disabled={track === undefined} onClick={() => { audioControls.getState().activateEngine(); ui.getState().openNowPlaying('full'); }}>
          <Icon name="expand" size={18} />
        </button>
      </div>
    </footer>
  );
}
