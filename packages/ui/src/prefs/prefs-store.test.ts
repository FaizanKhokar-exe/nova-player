import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFS, createPrefsStore, snapSpeed } from './prefs-store.js';

const memory = (initial?: string) => {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set('raag.prefs.v1', initial);
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
};

describe('prefs store', () => {
  it('starts from sensible defaults', () => {
    const s = createPrefsStore(memory()).getState();
    expect(s.eqEnabled).toBe(false);
    expect(s.speed).toBe(1);
    expect(s.performance).toBe('auto');
    expect(s.wallpaperDim).toBeGreaterThan(0); // text stays readable on a wallpaper by default
    expect(s.lyricsParticles).toBe(true);
    expect(s.lyricsParticleIntensity).toBe('medium');
    expect(s.lyricsParticleDensity).toBe('medium');
    expect(s.lyricsBeatStrength).toBe(60);
    expect(s.lyricsGlowStrength).toBe(60);
  });
  it('lyrics: Apple by default, sung lines dim, and a saved Magnet becomes Apple', () => {
    const fresh = createPrefsStore(memory()).getState();
    expect(fresh.lyricsAnimation).toBe('apple');
    expect(fresh.sungLines).toBe('dim');
    const old = createPrefsStore(memory(JSON.stringify({ lyricsAnimation: 'magnet', sungLines: 'nonsense' }))).getState();
    expect(old.lyricsAnimation).toBe('apple');
    expect(old.sungLines).toBe('dim');
    const storage = memory();
    createPrefsStore(storage).getState().setSungLines('hide');
    expect(createPrefsStore(storage).getState().sungLines).toBe('hide');
  });
  it('Lyrics Mode particle settings: validated, clamped, persisted, and independent of the other visual settings', () => {
    const bad = createPrefsStore(memory(JSON.stringify({ lyricsParticles: 'yes', lyricsParticleIntensity: 'ultra', lyricsBeatStrength: 900, lyricsParticleDensity: 3, lyricsGlowStrength: -4 }))).getState();
    expect(bad.lyricsParticles).toBe(true);
    expect(bad.lyricsParticleIntensity).toBe('medium');
    expect(bad.lyricsBeatStrength).toBe(100);
    expect(bad.lyricsParticleDensity).toBe('medium');
    expect(bad.lyricsGlowStrength).toBe(0);
    const storage = memory();
    const a = createPrefsStore(storage);
    const before = { visualizer: a.getState().visualizer, dockSpectrum: a.getState().dockSpectrum, performance: a.getState().performance, beatOffsetMs: a.getState().beatOffsetMs, speed: a.getState().speed };
    a.getState().setLyricsParticles(false);
    a.getState().setLyricsParticleIntensity('high');
    a.getState().setLyricsBeatStrength(33.4);
    a.getState().setLyricsParticleDensity('low');
    a.getState().setLyricsGlowStrength(Number.NaN);
    const b = createPrefsStore(storage).getState();
    expect([b.lyricsParticles, b.lyricsParticleIntensity, b.lyricsBeatStrength, b.lyricsParticleDensity, b.lyricsGlowStrength]).toEqual([false, 'high', 33, 'low', 0]);
    expect({ visualizer: b.visualizer, dockSpectrum: b.dockSpectrum, performance: b.performance, beatOffsetMs: b.beatOffsetMs, speed: b.speed }).toEqual(before);
  });
  it('a saved v0.18 "Still" Lyrics Mode backdrop becomes particles off; the old beat effect and Now Playing visual settings are ignored', () => {
    expect(createPrefsStore(memory(JSON.stringify({ lyricsBackdrop: 'plain' }))).getState().lyricsParticles).toBe(false);
    expect(createPrefsStore(memory(JSON.stringify({ lyricsBackdrop: 'particles', beatIntensity: 'off', nowPlayingVisual: 'signature' }))).getState().lyricsParticles).toBe(true);
  });
  it('persists and reloads', () => {
    const storage = memory();
    const a = createPrefsStore(storage);
    a.getState().setSpeed(1.25);
    a.getState().setEqBand(0, 20);
    a.getState().setWallpaperBlur(999);
    const b = createPrefsStore(storage).getState();
    expect(b.speed).toBe(1.25);
    expect(b.eqGains[0]).toBe(12);
    expect(b.wallpaperBlur).toBe(40);
  });
  it('sanitises corrupt storage field by field', () => {
    const s = createPrefsStore(memory(JSON.stringify({ speed: 'fast', eqGains: [1, 2], visualizer: 'x', wallpaperDim: 5000, performance: 'low' }))).getState();
    expect(s.speed).toBe(1);
    expect(s.eqGains).toEqual(DEFAULT_PREFS.eqGains);
    expect(s.visualizer).toBe('bars');
    expect(s.wallpaperDim).toBe(90);
    expect(s.performance).toBe('low');
    expect(createPrefsStore(memory('not json')).getState().speed).toBe(1);
  });
  it('survives storage that throws', () => {
    const broken = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
    const store = createPrefsStore(broken);
    expect(() => store.getState().setSpeed(1.5)).not.toThrow();
    expect(store.getState().speed).toBe(1.5);
  });
  it('snaps speed and resets', () => {
    expect(snapSpeed(1.2)).toBe(1.25);
    expect(snapSpeed(Number.NaN)).toBe(1);
    const store = createPrefsStore(memory());
    store.getState().setSpeed(2);
    store.getState().resetAll();
    expect(store.getState().speed).toBe(1);
  });

  it('keeps the beat timing offset inside its range and ignores nonsense', () => {
    const store = createPrefsStore();
    store.getState().setBeatOffsetMs(120);
    expect(store.getState().beatOffsetMs).toBe(120);
    store.getState().setBeatOffsetMs(9_999);
    expect(store.getState().beatOffsetMs).toBe(300);
    store.getState().setBeatOffsetMs(-9_999);
    expect(store.getState().beatOffsetMs).toBe(-150);
    store.getState().setBeatOffsetMs(Number.NaN);
    expect(store.getState().beatOffsetMs).toBe(0);
  });
});

describe('settings saved before v0.25.0 (under the old key) still load', () => {
  it('reads nova.prefs.v1 when raag.prefs.v1 is empty', () => {
    const data = new Map<string, string>([['nova.prefs.v1', JSON.stringify({ visualizer: 'wave' })]]);
    const store = createPrefsStore({ getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) });
    expect(store.getState().visualizer).toBe('wave');
  });
});

describe('saved equaliser presets and 8D settings', () => {
  const memory = () => {
    const data = new Map<string, string>();
    return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
  };
  it('saves the current sliders under a name, replaces a same-named one, deletes, and caps the list', () => {
    const store = createPrefsStore(memory());
    store.getState().setEqBand(0, 5);
    expect(store.getState().saveEqPreset('  ')).toBe(false);
    expect(store.getState().saveEqPreset('Car')).toBe(true);
    store.getState().setEqBand(0, 7);
    expect(store.getState().saveEqPreset('car')).toBe(true);
    expect(store.getState().eqCustom).toHaveLength(1);
    expect(store.getState().eqCustom[0]?.gains[0]).toBe(7);
    store.getState().deleteEqPreset(store.getState().eqCustom[0]?.id ?? '');
    expect(store.getState().eqCustom).toHaveLength(0);
    for (let i = 0; i < 14; i += 1) store.getState().saveEqPreset(`P${i}`);
    expect(store.getState().eqCustom).toHaveLength(12);
  });
  it('saved presets and 8D settings survive a restart, and junk in storage is ignored', () => {
    const storage = memory();
    const first = createPrefsStore(storage);
    first.getState().setEqBand(2, 4);
    first.getState().saveEqPreset('Night');
    first.getState().setSpatial({ enabled: true, secondsPerTurn: 9, direction: 'counter' });
    const second = createPrefsStore(storage);
    expect(second.getState().eqCustom[0]?.name).toBe('Night');
    expect(second.getState().spatial).toMatchObject({ enabled: true, secondsPerTurn: 9, direction: 'counter' });
    storage.setItem('raag.prefs.v1', JSON.stringify({ eqCustom: [{ id: 'x y', name: 'bad', gains: [1] }, 5], spatial: { secondsPerTurn: 'fast', width: 9 } }));
    const third = createPrefsStore(storage);
    expect(third.getState().eqCustom).toEqual([]);
    expect(third.getState().spatial.width).toBe(1);
    expect(third.getState().spatial.secondsPerTurn).toBe(12);
  });
});
