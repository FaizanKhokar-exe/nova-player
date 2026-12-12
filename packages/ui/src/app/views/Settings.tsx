import { ABOUT_TEXT, BRAND_NAME, PRODUCT_NAME, TAGLINE } from '../../brand/brand.js';
import { RaagEmblem } from '../../brand/RaagEmblem.js';
import { CUSTOMIZABLE, SHORTCUT_HELP, conflictFor, isAssignableKey, keyLabel, type CustomizableId } from '../shortcuts.js';
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { useStore } from 'zustand';
import { EqualizerPanel } from '../EqualizerPanel.js';
import { SpatialPanel } from '../SpatialPanel.js';
import { baseName, formatBytes, plural } from '../../library/format.js';
import { useLibraryStore } from '../../library/LibraryStoreProvider.js';
import { BEAT_OFFSET_RANGE, SPEEDS, WALLPAPER_BLUR_RANGE, WALLPAPER_DIM_RANGE, type PerformanceMode, type VisualizerStyle, type LyricsAnimation, type SungLines, type LyricsAlign, type LyricsCase, type LyricsFont, type ParticleLevel } from '../../prefs/prefs-store.js';
import { Icon, type IconName } from '../../theme/Icon.js';
import { LYRICS_SIZE_RANGE, SWATCHES } from '../../theme/theme-store.js';
import type { MoodMode } from '../../theme/mood.js';
import { useCollections } from '../../collections/CollectionsStoreProvider.js';
import { useActions, addFolderAndScan } from '../actions.js';
import { usePrefs, useServices, useUpdates } from '../services.js';

function Setting({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="nx-setting">
      <div className="nx-setting-text">
        <span className="nx-h3">{title}</span>
        {hint !== undefined && <span className="nx-muted" style={{ fontSize: 13 }}>{hint}</span>}
      </div>
      <div className="nx-setting-control">{children}</div>
    </div>
  );
}

/** Who this is: the emblem, the name, the line and what the app believes in; and a way to watch the intro again. */
function AboutSection() {
  const { updates, intro } = useServices();
  const version = useUpdates((u) => u.status.currentVersion);
  useEffect(() => { void updates.getState().refresh(); }, [updates]);
  return (
    <section className="nx-card raag-about" aria-labelledby="set-about" data-testid="about">
      <div className="raag-about-mark"><RaagEmblem size={84} tone="accent" title={BRAND_NAME} /></div>
      <h2 className="raag-about-name" id="set-about">{PRODUCT_NAME}</h2>
      <p className="raag-about-tagline">{TAGLINE}</p>
      <p className="nx-muted raag-about-text">{ABOUT_TEXT}</p>
      <p className="nx-muted" style={{ fontSize: 13, margin: '14px 0 0' }} data-testid="about-version">{version === '' ? 'Version unknown' : `Version ${version}`} · Your music stays on your computer.</p>
      <div className="raag-about-actions"><button type="button" className="nx-btn" data-testid="replay-intro" onClick={() => intro.getState().replay()}>Watch the intro again</button></div>
      <p className="nx-muted" style={{ fontSize: 12, margin: '18px 0 0' }}>Typeset in Cormorant Garamond (SIL Open Font License), Sora and Inter.</p>
    </section>
  );
}

/** Version, "check for updates" and the switch for the one automatic look after launch. */
function UpdatesSection() {
  const { prefs, updates } = useServices();
  const auto = usePrefs((s) => s.autoUpdateCheck);
  const status = useUpdates((s) => s.status);
  useEffect(() => { void updates.getState().refresh(); }, [updates]);
  useEffect(() => {
    if (status.state !== 'downloading') return undefined;
    const timer = setInterval(() => { void updates.getState().refresh(); }, 700);
    return () => clearInterval(timer);
  }, [status.state, updates]);
  const busy = status.state === 'checking' || status.state === 'downloading' || status.state === 'installing';
  const size = status.sizeKind === 'update' ? formatBytes(status.totalBytes) : '';
  const speed = formatBytes(status.bytesPerSecond);
  const text = ((): string => {
    switch (status.state) {
      case 'unsupported': return 'Updates work in the installed app (not in a development run).';
      case 'checking': return 'Looking for a newer version…';
      case 'none': return 'You have the latest version.';
      case 'available': return `Version ${status.version ?? ''} is available.`;
      case 'downloading': return size === '' ? `Preparing version ${status.version ?? ''}…` : `Downloading version ${status.version ?? ''}… ${Math.round(status.percent ?? 0)}% of ${size} (this update only)${speed === '' ? '' : ` · ${speed}/s`}`;
      case 'ready': return `Version ${status.version ?? ''} is ready${status.sizeKind === 'update' && size !== '' ? ` (${size} downloaded)` : ''}. Restart to finish.`;
      case 'installing': return `Restarting to install version ${status.version ?? ''}…`;
      case 'error': return status.message ?? 'Could not check for updates right now.';
      default: return 'Not checked yet.';
    }
  })();
  const retryable = status.state === 'error' && status.version !== undefined;
  return (
    <section className="nx-card" aria-labelledby="set-updates">
      <h2 className="nx-h2" id="set-updates">Updates</h2>
      <Setting title={`RAAG Player ${status.currentVersion}`} hint={text}>
        <span data-testid="update-status" data-state={status.state} data-size-kind={status.sizeKind} style={{ display: 'inline-flex', gap: 8, flexWrap: 'wrap' }}>
          {status.state === 'available' && <button type="button" className="nx-btn nx-btn--small nx-btn--primary" data-testid="update-download" onClick={() => void updates.getState().download()}>Download</button>}
          {status.state === 'ready' && <button type="button" className="nx-btn nx-btn--small nx-btn--primary" data-testid="update-install" onClick={() => void updates.getState().install()}>Restart &amp; update</button>}
          {retryable && <button type="button" className="nx-btn nx-btn--small nx-btn--primary" data-testid="update-retry" onClick={() => void updates.getState().download()}>Retry download</button>}
          {status.state !== 'available' && status.state !== 'ready' && (
            <button type="button" className="nx-btn nx-btn--small" disabled={busy || status.state === 'unsupported'} data-testid="update-check" onClick={() => void updates.getState().checkAndDownload()}>Check &amp; download update</button>
          )}
        </span>
      </Setting>
      {status.state === 'downloading' && (
        <div className="nx-progress" role="progressbar" aria-label="Downloading the update" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(status.percent ?? 0)} data-testid="update-progress"><i style={{ width: `${status.percent ?? 0}%` }} /></div>
      )}
      {status.notes !== undefined && ['available', 'downloading', 'ready', 'installing'].includes(status.state) && (
        <div data-testid="update-notes" style={{ margin: '4px 0 12px' }}>
          <h3 className="nx-h3" style={{ margin: '0 0 4px' }}>What’s new in {status.version ?? 'this version'}</h3>
          <p className="nx-muted" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{status.notes}</p>
        </div>
      )}
      <Setting title="Check automatically" hint="Once after launch, RAAG Player asks GitHub if a newer version exists. Nothing else is sent. Updates are never installed without your click.">
        <Switch label="Check for updates automatically" checked={auto} onChange={(v) => prefs.getState().setAutoUpdateCheck(v)} />
      </Setting>
    </section>
  );
}

/** Click a key, press the new one. Space and every shortcut work even when a button has focus. */
function ShortcutEditor() {
  const { prefs } = useServices();
  const overrides = usePrefs((s) => s.shortcutOverrides);
  const [editing, setEditing] = useState<CustomizableId | undefined>(undefined);
  const [message, setMessage] = useState<string | undefined>(undefined);
  const capture = (id: CustomizableId, event: React.KeyboardEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') { setEditing(undefined); setMessage(undefined); return; }
    if (!isAssignableKey(event.key)) { setMessage('Use a single letter, symbol or Space (digits and ? are reserved).'); return; }
    const clash = conflictFor(event.key, id, overrides);
    if (clash !== undefined) { setMessage(`"${keyLabel(event.key)}" is already used by "${CUSTOMIZABLE.find((e) => e.id === clash)?.label ?? clash}".`); return; }
    const builtIn = CUSTOMIZABLE.find((e) => e.id === id)?.key;
    prefs.getState().setShortcut(id, event.key.toLowerCase() === builtIn?.toLowerCase() ? undefined : event.key);
    setEditing(undefined);
    setMessage(undefined);
  };
  return (
    <div data-testid="shortcut-editor" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '10px 28px', marginBottom: 14 }}>
      {CUSTOMIZABLE.map((entry) => (
        <div key={entry.id} className="nx-setting" style={{ minHeight: 34 }}>
          <span className="nx-muted">{entry.label}</span>
          <span style={{ display: 'inline-flex', gap: 6 }}>
            <button type="button" className="nx-kbd nx-kbd-btn" data-testid={`shortcut-${entry.id}`} data-keep-focus aria-label={`Change the key for ${entry.label}`} data-editing={editing === entry.id} onClick={() => { setEditing(entry.id); setMessage(undefined); }} onKeyDown={(e) => editing === entry.id && capture(entry.id, e)} onBlur={() => editing === entry.id && setEditing(undefined)}>
              {editing === entry.id ? 'Press a key…' : keyLabel(overrides[entry.id] ?? entry.key)}
            </button>
            {overrides[entry.id] !== undefined && <button type="button" className="nx-kbd nx-kbd-btn" aria-label={`Reset ${entry.label} to ${keyLabel(entry.key)}`} onClick={() => prefs.getState().setShortcut(entry.id, undefined)}>↺</button>}
          </span>
        </div>
      ))}
      {message !== undefined && <p className="nx-muted" role="status" style={{ gridColumn: '1 / -1', margin: 0, color: 'var(--warn)' }}>{message}</p>}
    </div>
  );
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} className="nx-switch" onClick={() => onChange(!checked)} />;
}

function Chips<T extends string>({ value, options, onChange, label }: { value: T; options: ReadonlyArray<{ id: T; label: string }>; onChange: (value: T) => void; label: string }) {
  return (
    <div className="nx-chips" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.id} type="button" className="nx-pill" aria-pressed={value === option.id} onClick={() => onChange(option.id)}>{option.label}</button>
      ))}
    </div>
  );
}

/** One line saying how the beat of the playing song is being followed. */
const LEVELS: ReadonlyArray<{ id: ParticleLevel; label: string }> = [{ id: 'low', label: 'Low' }, { id: 'medium', label: 'Medium' }, { id: 'high', label: 'High' }];

function BeatStatusText() {
  const { beats } = useServices();
  const status = useSyncExternalStore(beats.subscribe, () => JSON.stringify(beats.status()));
  const info = JSON.parse(status) as ReturnType<typeof beats.status>;
  const text = ((): string => {
    switch (info.state) {
      case 'analysing': return 'Studying this song…';
      case 'ready': return info.grid ? `Exact beat map · ${Math.round(info.bpm ?? 0)} BPM` : 'Exact hit map (free tempo)';
      case 'unavailable': return 'Listening live (this song could not be studied)';
      default: return 'Studied while Lyrics Mode shows particles';
    }
  })();
  return <span className="nx-muted" data-testid="beat-status" data-state={info.state}>{text}</span>;
}

function Slider({ value, min, max, step = 1, onChange, label, format }: { value: number; min: number; max: number; step?: number; onChange: (value: number) => void; label: string; format?: (value: number) => string }) {
  return (
    <>
      <input type="range" className="nx-range" style={{ width: 170, ['--fill' as string]: `${((value - min) / (max - min)) * 100}%` }} min={min} max={max} step={step} value={value} aria-label={label} onChange={(event) => onChange(Number(event.currentTarget.value))} />
      <span className="nx-time" style={{ minWidth: 44 }}>{format === undefined ? value : format(value)}</span>
    </>
  );
}

interface SettingsSection { readonly id: SectionId; readonly label: string; readonly icon: IconName; readonly content: ReactNode }
type SectionId = 'appearance' | 'playback' | 'lyrics' | 'performance' | 'library' | 'shortcuts' | 'updates' | 'about';
/** Remembered while the app runs, so coming back to Settings lands on the section you were in. */
const SECTION_IDS: readonly SectionId[] = ['appearance', 'playback', 'lyrics', 'performance', 'library', 'shortcuts', 'updates', 'about'];
/** Remembered while the app runs, so coming back to Settings lands on the section you were in. */
const lastSection = new Map<'current', SectionId>();
const rememberedSection = (): SectionId => SECTION_IDS.find((id) => id === lastSection.get('current')) ?? 'appearance';
const rememberSection = (id: SectionId): void => void lastSection.set('current', id);

export function SettingsView() {
  const [active, setActiveState] = useState<SectionId>(rememberedSection);
  const setActive = (id: SectionId): void => { rememberSection(id); setActiveState(id); };
  const updateReady = useUpdates((u) => u.status.state === 'available' || u.status.state === 'ready');
  const { theme, prefs, wallpaper: wallpaperStore, library, collections } = useServices();
  const actions = useActions();
  const mode = useStore(theme, (s) => s.mode);
  const accent = useStore(theme, (s) => s.accent);
  const customColor = useStore(theme, (s) => s.customColor);
  const reduceMotion = useStore(theme, (s) => s.reduceMotion);
  const lyricsSize = useStore(theme, (s) => s.lyricsSize);
  const mood = useStore(theme, (s) => s.mood);
  const p = usePrefs((s) => s);
  const wallpaper = useStore(wallpaperStore, (s) => s.wallpaper);
  const wallpaperBusy = useStore(wallpaperStore, (s) => s.busy);
  const wallpaperMessage = useStore(wallpaperStore, (s) => s.message);
  const roots = useLibraryStore((s) => s.roots);
  const scanPhase = useLibraryStore((s) => s.scan.phase);
  const lastScan = useLibraryStore((s) => s.scan.last);
  const watching = useLibraryStore((s) => s.watcher.status);
  const historyCount = useCollections((s) => s.history.items.length);
  const hasWallpaper = wallpaper?.status === 'set';

  const sections: readonly SettingsSection[] = [
    { id: 'appearance', label: 'Appearance', icon: 'image', content: (
      <>
      <section className="nx-card" aria-labelledby="set-appearance">
        <h2 className="nx-h2" id="set-appearance">Appearance</h2>
        <Setting title="Theme" hint="Dark is easiest on the eyes at night; Light suits a bright room.">
          <Chips label="Theme" value={mode} options={[{ id: 'dark', label: 'Dark' }, { id: 'light', label: 'Light' }]} onChange={(value) => theme.getState().setMode(value)} />
        </Setting>
        <Setting title="Mood theme" hint="How far the cover's colour reaches into the app. Off: only the accent. Tinted: quiet tint on backgrounds and panels. Immersive: deep colour everywhere. Text stays readable on every cover.">
          <Chips<MoodMode> label="Mood theme" value={mood} options={[{ id: 'off', label: 'Off' }, { id: 'tinted', label: 'Tinted' }, { id: 'immersive', label: 'Immersive' }]} onChange={(value) => theme.getState().setMood(value)} />
        </Setting>
        <Setting title="Accent colour" hint="Dynamic follows the cover art of the song that is playing.">
          <div className="nx-swatches" role="group" aria-label="Accent colour">
            <button type="button" className="nx-swatch nx-swatch--dynamic" aria-label="Dynamic (from cover art)" title="Dynamic (from cover art)" data-testid="accent-dynamic" aria-pressed={accent === 'dynamic'} onClick={() => theme.getState().setAccent('dynamic')} />
            {SWATCHES.map((swatch) => (
              <button key={swatch.id} type="button" className="nx-swatch" style={{ background: swatch.color }} aria-label={swatch.label} title={swatch.label} aria-pressed={accent === swatch.id} onClick={() => theme.getState().setAccent(swatch.id)} />
            ))}
            <label className="nx-swatch" style={{ background: customColor, position: 'relative', overflow: 'hidden', cursor: 'pointer' }} aria-pressed={accent === 'custom'} title="Custom colour">
              <input type="color" aria-label="Custom accent colour" value={customColor} onChange={(event) => theme.getState().setCustomColor(event.currentTarget.value)} style={{ opacity: 0, position: 'absolute', inset: 0, width: '100%', height: '100%', cursor: 'pointer' }} />
            </label>
          </div>
        </Setting>
        <Setting title="Lyrics size" hint="How large the lyrics are in Now Playing.">
          <Slider label="Lyrics size" value={lyricsSize} min={LYRICS_SIZE_RANGE.min} max={LYRICS_SIZE_RANGE.max} onChange={(value) => theme.getState().setLyricsSize(value)} format={(v) => `${v}px`} />
        </Setting>
        <Setting title="Reduce motion" hint="Turns off animations and the beat-reactive effects.">
          <Switch label="Reduce motion" checked={reduceMotion} onChange={(value) => theme.getState().setReduceMotion(value)} />
        </Setting>
      </section>

      <section className="nx-card" aria-labelledby="set-wallpaper" data-testid="wallpaper-settings">
        <h2 className="nx-h2" id="set-wallpaper">Wallpaper</h2>
        <div className="nx-wall-preview" data-testid="wallpaper-preview">
          {hasWallpaper && p.wallpaperEnabled ? (
            <>
              <div className="nx-wall-img" style={{ backgroundImage: `url("${wallpaper.dataUrl}")`, filter: `blur(${p.wallpaperBlur / 2}px)` }} />
              <div className="nx-wall-dim" style={{ opacity: p.wallpaperDim / 100 }} />
              <span style={{ color: '#fff', textShadow: '0 1px 8px rgba(0,0,0,.6)' }}>Preview</span>
            </>
          ) : (
            <span>{hasWallpaper ? 'Wallpaper is switched off' : 'No wallpaper chosen'}</span>
          )}
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="nx-btn nx-btn--primary" disabled={wallpaperBusy} data-testid="wallpaper-choose" onClick={() => void wallpaperStore.getState().choose()}>
            <Icon name="image" size={16} /> {hasWallpaper ? 'Change picture…' : 'Choose a picture…'}
          </button>
          <button type="button" className="nx-btn" disabled={!hasWallpaper} data-testid="wallpaper-remove" onClick={() => void wallpaperStore.getState().clear()}>Remove</button>
        </div>
        {wallpaperMessage !== undefined && (
          <div className={wallpaperMessage.tone === 'error' ? 'nx-banner' : 'nx-tag'} role={wallpaperMessage.tone === 'error' ? 'alert' : 'status'} data-testid="wallpaper-message" style={wallpaperMessage.tone === 'ok' ? { color: 'var(--ok)' } : undefined}>
            <span>{wallpaperMessage.text}</span>
          </div>
        )}
        <Setting title="Show wallpaper"><Switch label="Show wallpaper" checked={p.wallpaperEnabled} onChange={(value) => prefs.getState().setWallpaperEnabled(value)} /></Setting>
        <Setting title="Darken" hint="Keeps text readable on bright pictures.">
          <Slider label="Wallpaper darkening" value={p.wallpaperDim} min={WALLPAPER_DIM_RANGE.min} max={WALLPAPER_DIM_RANGE.max} onChange={(value) => prefs.getState().setWallpaperDim(value)} format={(v) => `${v}%`} />
        </Setting>
        <Setting title="Blur">
          <Slider label="Wallpaper blur" value={p.wallpaperBlur} min={WALLPAPER_BLUR_RANGE.min} max={WALLPAPER_BLUR_RANGE.max} onChange={(value) => prefs.getState().setWallpaperBlur(value)} format={(v) => `${v}px`} />
        </Setting>
        <p className="nx-faint" style={{ margin: 0, fontSize: 12.5 }} data-testid="wallpaper-limits">
          Limits: PNG or JPEG, up to 12 MB, at least 800 × 450 and at most 10,000 pixels on a side. The picture is copied into RAAG Player at a reduced size; your original file is never changed.
        </p>
      </section>
      </>
    ) },
    { id: 'playback', label: 'Playback', icon: 'play', content: (
      <>
      <section className="nx-card" aria-labelledby="set-audio" data-testid="audio-settings">
        <h2 className="nx-h2" id="set-audio">Audio</h2>
        <h3 className="nx-h3" style={{ margin: '4px 0 8px' }}>Equalizer</h3>
        <EqualizerPanel />
        <h3 className="nx-h3" style={{ margin: '18px 0 8px' }}>8D audio</h3>
        <SpatialPanel />
        <Setting title="Playback speed" hint="Pitch stays natural.">
          <Chips label="Playback speed" value={String(p.speed)} options={SPEEDS.map((s) => ({ id: String(s), label: s === 1 ? 'Normal' : `${s}×` }))} onChange={(value) => prefs.getState().setSpeed(Number(value))} />
        </Setting>

        <Setting title="Fade between songs" hint="Fades out at the end of a song and in at the start of the next (songs under about 20 s are left alone).">
          <Chips<string> label="Fade between songs" value={String(p.trackFadeSec)} onChange={(v) => prefs.getState().setTrackFadeSec(Number(v))} options={[{ id: '0', label: 'Off' }, { id: '2', label: '2 s' }, { id: '4', label: '4 s' }, { id: '6', label: '6 s' }]} />
        </Setting>
        <Setting title="Gentle sleep timer" hint="Lowers the volume over the last 20 seconds before the sleep timer stops the music."><Switch label="Gentle sleep timer" checked={p.sleepFade} onChange={(v) => prefs.getState().setSleepFade(v)} /></Setting>
      </section>
      </>
    ) },
    { id: 'lyrics', label: 'Lyrics', icon: 'lyrics', content: (
      <>
      <section className="nx-card" data-testid="visual-settings" aria-labelledby="set-lyrics">
        <h2 className="nx-h2" id="set-lyrics">Lyrics</h2>
        
        <Setting title="Blur lines not being sung" hint="Soft depth effect on the surrounding lyrics."><Switch label="Blur lines not being sung" checked={p.lyricsDepthBlur} onChange={(value) => prefs.getState().setLyricsDepthBlur(value)} /></Setting>
        <Setting title="Line animation" hint="How the next line arrives. Apple glides; Karaoke lifts and wipes colour.">
          <Chips<LyricsAnimation> label="Line animation" value={p.lyricsAnimation} onChange={(v) => prefs.getState().setLyricsAnimation(v)} options={[{ id: 'apple', label: 'Apple' }, { id: 'karaoke', label: 'Karaoke' }]} />
        </Setting>
        <Setting title="Sung lines" hint="What happens to lines already sung. Dim keeps them faint above; Fade lets them melt away over two lines; Hide removes them at once.">
          <Chips<SungLines> label="Sung lines" value={p.sungLines} onChange={(v) => prefs.getState().setSungLines(v)} options={[{ id: 'dim', label: 'Dim' }, { id: 'fade', label: 'Fade away' }, { id: 'hide', label: 'Hide' }]} />
        </Setting>
        <Setting title="Alignment"><Chips<LyricsAlign> label="Lyrics alignment" value={p.lyricsAlign} onChange={(v) => prefs.getState().setLyricsAlign(v)} options={[{ id: 'left', label: 'Left' }, { id: 'center', label: 'Centre' }]} /></Setting>
        <Setting title="Letter case" hint="Capitals or small text, whatever you like.">
          <Chips<LyricsCase> label="Letter case" value={p.lyricsCase} onChange={(v) => prefs.getState().setLyricsCase(v)} options={[{ id: 'normal', label: 'Normal' }, { id: 'upper', label: 'CAPS' }, { id: 'lower', label: 'small' }, { id: 'small-caps', label: 'Small caps' }, { id: 'capitalize', label: 'Title Case' }]} />
        </Setting>
        <Setting title="Lyrics font"><Chips<LyricsFont> label="Lyrics font" value={p.lyricsFont} onChange={(v) => prefs.getState().setLyricsFont(v)} options={[{ id: 'default', label: 'Default' }, { id: 'serif', label: 'Serif' }, { id: 'rounded', label: 'Rounded' }, { id: 'mono', label: 'Mono' }]} /></Setting>
      </section>
      </>
    ) },
    { id: 'performance', label: 'Performance', icon: 'speed', content: (
      <>
      <section className="nx-card" aria-labelledby="set-perf">
        <h2 className="nx-h2" id="set-perf">Visuals &amp; performance</h2>
        <Setting title="Spectrum style">
          <Chips<VisualizerStyle> label="Spectrum style" value={p.visualizer} options={[{ id: 'bars', label: 'Bars' }, { id: 'wave', label: 'Wave' }]} onChange={(value) => prefs.getState().setVisualizer(value)} />
        </Setting>
        <Setting title="Spectrum in the player bar"><Switch label="Spectrum in the player bar" checked={p.dockSpectrum} onChange={(value) => prefs.getState().setDockSpectrum(value)} /></Setting>
        <Setting title="Beat timing" hint="Wireless speakers and Bluetooth headphones play the sound a little late. If the Lyrics Mode particles seem early, raise this until they land with the sound.">
          <Slider label="Beat timing" value={p.beatOffsetMs} min={BEAT_OFFSET_RANGE.min} max={BEAT_OFFSET_RANGE.max} step={10} onChange={(value) => prefs.getState().setBeatOffsetMs(value)} format={(v) => `${v > 0 ? '+' : ''}${v} ms`} />
        </Setting>
        <Setting title="How the beat is followed" hint="RAAG Player studies each song once, in the background, to know exactly when the hits land. Until then it listens live. Nothing leaves your computer.">
          <BeatStatusText />
        </Setting>
        <Setting title="Lyrics Mode particles" hint="Glowing particles behind the lyrics that drift with the music and burst outward on every beat, with a soft glow that swells behind the lyrics. They always stay on screen. Only in Lyrics Mode: nothing else in the app reacts to the beat. Changes show at once. Off keeps Lyrics Mode plain and stops the music analysis it needed.">
          <Switch label="Lyrics Particle Effects" checked={p.lyricsParticles} onChange={(value) => prefs.getState().setLyricsParticles(value)} />
        </Setting>
        {p.lyricsParticles && (
          <>
            <Setting title="Particle intensity" hint="How lively the particles move.">
              <Chips<ParticleLevel> label="Particle Intensity" value={p.lyricsParticleIntensity} onChange={(v) => prefs.getState().setLyricsParticleIntensity(v)} options={LEVELS} />
            </Setting>
            <Setting title="Beat reaction strength" hint="How strongly the particles shake and glow on beats. 0 keeps them drifting calmly.">
              <Slider label="Beat Reaction Strength" value={p.lyricsBeatStrength} min={0} max={100} step={5} onChange={(v) => prefs.getState().setLyricsBeatStrength(v)} format={(v) => `${v}%`} />
            </Setting>
            <Setting title="Particle density" hint="How many particles there are. Low is lightest.">
              <Chips<ParticleLevel> label="Particle Density" value={p.lyricsParticleDensity} onChange={(v) => prefs.getState().setLyricsParticleDensity(v)} options={LEVELS} />
            </Setting>
            <Setting title="Glow strength" hint="The everyday brightness of the particles and the glow that bursts on a beat.">
              <Slider label="Glow Strength" value={p.lyricsGlowStrength} min={0} max={100} step={5} onChange={(v) => prefs.getState().setLyricsGlowStrength(v)} format={(v) => `${v}%`} />
            </Setting>
          </>
        )}
        <Setting title="Performance" hint="Auto lowers effects by itself on slower computers. Low is the lightest.">
          <Chips<PerformanceMode> label="Performance" value={p.performance} options={[{ id: 'auto', label: 'Auto' }, { id: 'high', label: 'High' }, { id: 'balanced', label: 'Balanced' }, { id: 'low', label: 'Low' }]} onChange={(value) => prefs.getState().setPerformance(value)} />
        </Setting>
      </section>
      </>
    ) },
    { id: 'library', label: 'Library', icon: 'folder', content: (
      <>
      <section className="nx-card" aria-labelledby="set-library" data-testid="library-settings">
        <h2 className="nx-h2" id="set-library">Library</h2>
        {roots.length === 0 && <p className="nx-muted" style={{ margin: 0 }}>No music folders yet.</p>}
        {roots.map((root) => (
          <div key={root.id} className="nx-setting" data-testid="root-row">
            <div className="nx-setting-text">
              <span className="nx-h3 nx-ellipsis nx-text" title={root.path}>{baseName(root.path)}</span>
              <span className="nx-muted nx-ellipsis" style={{ fontSize: 12.5 }}>{root.path} · {plural(root.trackCount, 'song')}{root.available ? '' : ' · folder not available'}</span>
            </div>
            <div className="nx-setting-control">
              <button type="button" className="nx-btn nx-btn--small" disabled={scanPhase !== 'idle'} onClick={() => void library.getState().startScan(root.id)}>Scan</button>
              <button type="button" className="nx-btn nx-btn--small nx-btn--danger" aria-label={`Remove ${baseName(root.path)}`} onClick={() => actions.confirmRemoveRoot(root.id, baseName(root.path))}>Remove</button>
            </div>
          </div>
        ))}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" className="nx-btn nx-btn--primary" data-testid="settings-add-folder" onClick={() => void addFolderAndScan(library)}><Icon name="folder" size={16} /> Add folder</button>
          <button type="button" className="nx-btn" disabled={roots.length === 0 || scanPhase !== 'idle'} onClick={() => void library.getState().startScan()}>Scan all</button>
          {scanPhase === 'running' && <button type="button" className="nx-btn nx-btn--danger" onClick={() => void library.getState().cancelScan()}>Cancel scan</button>}
        </div>
        <Setting title="Watch folders for changes" hint="New songs appear automatically while RAAG Player is open.">
          <Switch label="Watch folders for changes" checked={watching?.running === true} onChange={(value) => void (value ? library.getState().startWatching() : library.getState().stopWatching())} />
        </Setting>
        {lastScan !== undefined && <span className="nx-faint" style={{ fontSize: 12.5 }}>Last scan: {lastScan.status}.</span>}
      </section>

      <section className="nx-card" aria-labelledby="set-data">
        <h2 className="nx-h2" id="set-data">Data</h2>
        <Setting title="Recently played" hint={`${plural(historyCount, 'song')} remembered on this computer.`}>
          <button type="button" className="nx-btn nx-btn--small" onClick={() => actions.askClear()}>Clear history</button>
        </Setting>
        <Setting title="Reset preferences" hint="Restores the default look, audio and visual choices. Your library and playlists are not touched.">
          <button type="button" className="nx-btn nx-btn--small" data-testid="reset-prefs" onClick={() => { prefs.getState().resetAll(); theme.getState().setMode('dark'); theme.getState().setAccent('dynamic'); theme.getState().setReduceMotion(false); theme.getState().setLyricsSize(34); void collections; }}>Reset</button>
        </Setting>
      </section>
      </>
    ) },
    { id: 'shortcuts', label: 'Shortcuts', icon: 'bars', content: (
      <>
      <section className="nx-card" aria-labelledby="set-keys">
        <h2 className="nx-h2" id="set-keys">Keyboard shortcuts</h2>
        <ShortcutEditor />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '10px 28px' }}>
          {SHORTCUT_HELP.map(([name, keys]) => (
            <div key={name} className="nx-setting" style={{ minHeight: 28 }}><span className="nx-muted">{name}</span><kbd className="nx-kbd">{keys}</kbd></div>
          ))}
        </div>
      </section>
      </>
    ) },
    { id: 'updates', label: 'Updates', icon: 'refresh', content: <UpdatesSection /> },
    { id: 'about', label: 'About', icon: 'disc', content: <AboutSection /> },
  ];
  const current = sections.find((section) => section.id === active) ?? sections[0];

  return (
    <div className="nx-page nx-settings" data-testid="view-settings">
      <h1 className="nx-h1">Settings</h1>
      <div className="nx-settings-layout">
        <nav className="nx-settings-nav" aria-label="Settings sections" data-testid="settings-nav">
          {sections.map((section) => (
            <button key={section.id} type="button" className="nx-settings-tab" aria-current={section.id === current?.id ? 'page' : undefined} data-testid={`settings-tab-${section.id}`} onClick={() => setActive(section.id)}>
              <Icon name={section.icon} size={18} />
              <span>{section.label}</span>
              {section.id === 'updates' && updateReady && <span className="nx-nav-dot" aria-label="An update is available" role="img" />}
            </button>
          ))}
        </nav>
        <div className="nx-settings-pane" key={current?.id} data-testid={`settings-pane-${current?.id}`}>
          {current?.content}
        </div>
      </div>
    </div>
  );
}
