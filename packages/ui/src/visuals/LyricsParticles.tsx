import { useEffect, useRef } from 'react';
import { useServices } from '../app/services.js';
import type { ParticleLevel } from '../prefs/prefs-store.js';
import type { Rgb } from '../theme/palette.js';
import { useArtworkAccents } from './artwork-colours.js';
import { useCanvasSize, visualRandom } from './canvas-utils.js';
import { createColourEase } from './colour-ease.js';
import { createFloaters, floaterLook, stepFloaters } from './floaters.js';

/** Particles at density Low / Medium / High (the pool is made once at the largest size, so changing density never reshuffles). */
export const DENSITY_COUNT: Record<ParticleLevel, number> = { low: 40, medium: 72, high: 110 };
/** Motion of the particles at intensity Low / Medium / High. */
export const INTENSITY_GAIN: Record<ParticleLevel, number> = { low: 0.6, medium: 0.9, high: 1.25 };

const SPRITE = 48;
const lighten = (value: number): number => Math.round(value + (255 - value) * 0.5);

/** One soft round light in a colour: bright in the middle, fading to nothing. Drawn once, then stamped for every particle. */
function makeSprite(colour: Rgb): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = SPRITE;
  canvas.height = SPRITE;
  const context = canvas.getContext('2d');
  if (context === null) return canvas;
  const [r, g, b] = [lighten(colour.r), lighten(colour.g), lighten(colour.b)];
  const gradient = context.createRadialGradient(SPRITE / 2, SPRITE / 2, 0, SPRITE / 2, SPRITE / 2, SPRITE / 2);
  gradient.addColorStop(0, `rgba(${r}, ${g}, ${b}, 1)`);
  gradient.addColorStop(0.28, `rgba(${r}, ${g}, ${b}, 0.45)`);
  gradient.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, SPRITE, SPRITE);
  return canvas;
}

const same = (a: Rgb, b: Rgb): boolean => Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) < 6;

/**
 * Lyrics Mode particles: a persistent field of softly glowing light behind the lyrics. It drifts all the time and, on the beat,
 * trembles and flares (how much is the listener's choice). It is the ONLY beat-reactive visual in the app. It is mounted only
 * while Lyrics Mode is open with the setting on, so nothing subscribes to the analyser otherwise. Decorative (`aria-hidden`).
 * Every setting is read from the store each frame, so changes show at once.
 */
export function LyricsParticles({ reduceMotion }: { reduceMotion: boolean }) {
  const { visuals, prefs } = useServices();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const size = useCanvasSize(canvasRef);
  const accents = useArtworkAccents();

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (canvas === null || context === null || context === undefined) return;
    const field = createFloaters(DENSITY_COUNT.high, visualRandom);
    const ease = createColourEase(accents.current);
    let sprites: HTMLCanvasElement[] = ease.shown.map(makeSprite);
    let spriteColours: Rgb[] = ease.shown.map((c) => ({ ...c }));
    let sinceSprites = 0;
    let lastMs: number | undefined;

    const paint = (detail: number, halos: boolean, still: boolean): void => {
      const { width, height, dpr } = size.current;
      if (width < 2 || height < 2) return;
      const settings = prefs.getState();
      const strength = still ? 0 : settings.lyricsBeatStrength / 100;
      const glow = settings.lyricsGlowStrength / 100;
      const shown = Math.max(24, Math.round(DENSITY_COUNT[settings.lyricsParticleDensity] * Math.max(0.3, Math.min(1, detail))));
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);
      for (let i = 0; i < shown; i += 1) {
        const look = floaterLook(field, i, { beatStrength: strength, glow });
        const x = (field.x[i] as number) * width + look.dx;
        const y = (field.y[i] as number) * height + look.dy;
        const sprite = sprites[i % 3] as HTMLCanvasElement;
        if (halos && look.halo > 0 && look.haloAlpha > 0.02) {
          const reach = look.radius * look.halo;
          context.globalAlpha = look.haloAlpha;
          context.drawImage(sprite, x - reach, y - reach, reach * 2, reach * 2);
        }
        if (look.alpha >= 0.02) {
          const core = look.radius * 1.5;
          context.globalAlpha = look.alpha;
          context.drawImage(sprite, x - core, y - core, core * 2, core * 2);
        }
      }
      context.globalAlpha = 1;
    };

    const refreshSprites = (dtMs: number): void => {
      sinceSprites += dtMs;
      if (sinceSprites < 300) return;
      sinceSprites = 0;
      if (ease.shown.every((c, i) => same(c, spriteColours[i] as Rgb))) return;
      spriteColours = ease.shown.map((c) => ({ ...c }));
      sprites = spriteColours.map(makeSprite);
    };

    if (reduceMotion) {
      // Reduce motion: the field is drawn once, still (no shake, no drift), and again when the window or a setting changes.
      const still = (): void => {
        for (let i = 0; i < 20; i += 1) stepFloaters(field, { dtMs: 50, energy: 0.2, bass: 0, treble: 0, gain: 0.9 });
        ease.step(accents.current, 2000);
        sprites = ease.shown.map(makeSprite);
        paint(1, true, true);
      };
      const frame = requestAnimationFrame(still);
      window.addEventListener('resize', still);
      const unsubscribe = prefs.subscribe(() => requestAnimationFrame(() => paint(1, true, true)));
      return () => {
        cancelAnimationFrame(frame);
        window.removeEventListener('resize', still);
        unsubscribe();
      };
    }

    let counter = 0;
    return visuals.subscribe((frame) => {
      const dtMs = lastMs === undefined ? 16 : Math.min(64, frame.nowMs - lastMs);
      lastMs = frame.nowMs;
      const settings = prefs.getState();
      ease.step(accents.current, dtMs);
      refreshSprites(dtMs);
      const levels = frame.levels;
      const real = !frame.synthetic;
      stepFloaters(field, {
        dtMs,
        energy: real ? levels.intensity * 0.5 + levels.level * 0.7 : 0.15,
        bass: real ? levels.bass : 0,
        treble: real ? levels.treble : 0,
        beat: real ? levels.pulse : 0,
        burst: real ? Math.max(levels.impact, levels.kick * 0.8, levels.snare * 0.5) : 0,
        gain: INTENSITY_GAIN[settings.lyricsParticleIntensity],
      });
      if (counter++ % 30 === 0) canvas.dataset['source'] = real ? levels.source : 'none';
      paint(frame.budget.detail, frame.budget.glow, false);
    });
  }, [visuals, prefs, size, accents, reduceMotion]);

  return <canvas ref={canvasRef} className="nx-floaters" aria-hidden="true" data-testid="lyrics-particles" />;
}
