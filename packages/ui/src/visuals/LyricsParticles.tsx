import { useEffect, useRef } from 'react';
import { useServices } from '../app/services.js';
import type { ParticleLevel } from '../prefs/prefs-store.js';
import type { Rgb } from '../theme/palette.js';
import { useArtworkAccents } from './artwork-colours.js';
import { useCanvasSize } from './canvas-utils.js';
import { createColourEase } from './colour-ease.js';
import { burstOf, createParticles, edgeFade, glowPulseOf, stepParticles, type ParticleSystem } from './lyrics-particles.js';

/** Particles at density Low / Medium / High (Medium is the original look). */
export const DENSITY_COUNT: Record<ParticleLevel, number> = { low: 60, medium: 110, high: 170 };
/** Motion of the particles at intensity Low / Medium / High (Medium is the original look). */
export const INTENSITY_GAIN: Record<ParticleLevel, number> = { low: 0.65, medium: 1, high: 1.4 };
/** The sliders run 0-100 %; 60 % is the original look. */
const SLIDER_DEFAULT = 60;
const sliderScale = (percent: number): number => percent / SLIDER_DEFAULT;
/** Baseline brightness from the Glow Strength slider: 0 % is dim but visible, 60 % the original, 100 % bright. */
const glowScale = (percent: number): number => 0.35 + (percent / SLIDER_DEFAULT) * 0.65;

const lighten = (value: number): number => Math.round(value + (255 - value) * 0.35);

/** A soft round sprite in one colour, drawn once and reused for every particle (no per-frame gradients). */
function makeSprite(colour: Rgb): HTMLCanvasElement {
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 64;
  const context = sprite.getContext('2d');
  if (context !== null) {
    const rgb = `${lighten(colour.r)}, ${lighten(colour.g)}, ${lighten(colour.b)}`;
    const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, `rgba(${rgb}, 1)`);
    gradient.addColorStop(0.35, `rgba(${rgb}, 0.55)`);
    gradient.addColorStop(1, `rgba(${rgb}, 0)`);
    context.fillStyle = gradient;
    context.fillRect(0, 0, 64, 64);
  }
  return sprite;
}

const same = (a: Rgb, b: Rgb): boolean => Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) < 6;

/**
 * Lyrics Mode's moving backdrop (the original look, with the settings): glowing particles that drift with the music and burst
 * outward on every beat, plus a soft glow behind the lyrics that swells with the beat. The particles never leave the screen. It is
 * the ONLY beat-reactive visual in the app and is mounted only while Lyrics Mode is open with the setting on, so nothing
 * subscribes to the analyser otherwise. Every setting is read from the store each frame, so changes show at once. Decorative.
 */
export function LyricsParticles({ reduceMotion }: { reduceMotion: boolean }) {
  const { visuals, prefs } = useServices();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const glowRef = useRef<HTMLDivElement | null>(null);
  const size = useCanvasSize(canvasRef);
  const accents = useArtworkAccents();

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    const aurora = glowRef.current;
    if (canvas === null || context === null || context === undefined) return;
    const ease = createColourEase(accents.current);
    let sprites = ease.shown.map(makeSprite);
    let spriteColours: Rgb[] = ease.shown.map((c) => ({ ...c }));
    let sinceSprites = 0;
    let system: ParticleSystem | undefined;
    let systemCount = 0;
    let envelope = 0;
    let last: number | undefined;
    let counter = 0;

    const ensure = (detail: number, width: number, height: number): ParticleSystem => {
      const wanted = Math.max(24, Math.round(DENSITY_COUNT[prefs.getState().lyricsParticleDensity] * Math.max(0.3, Math.min(1, detail))));
      if (system === undefined || systemCount !== wanted) {
        system = createParticles(wanted, width, height);
        systemCount = wanted;
      }
      return system;
    };

    const paint = (s: ParticleSystem, pulse: number, glowing: boolean, still: boolean): void => {
      const { width, height, dpr } = size.current;
      const settings = prefs.getState();
      const glowK = glowScale(settings.lyricsGlowStrength);
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);
      context.globalCompositeOperation = glowing ? 'lighter' : 'source-over';
      for (let i = 0; i < s.count; i += 1) {
        const depth = s.depth[i] as number;
        const flash = s.glow[i] as number;
        const radius = (s.size[i] as number) * (1 + flash * 1.6 * glowK + pulse * 0.25) * 2.2;
        const y = s.y[i] as number;
        context.globalAlpha = Math.min(1, (0.16 + depth * 0.4 + flash * 0.5) * glowK * (still ? 0.6 : 1)) * edgeFade(y, height);
        const sprite = sprites[s.tint[i] as number];
        if (sprite !== undefined) context.drawImage(sprite, (s.x[i] as number) - radius, y - radius, radius * 2, radius * 2);
      }
      context.globalAlpha = 1;
      context.globalCompositeOperation = 'source-over';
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
      // Reduce motion: a still, dim field (no drift, no kicks, no glow swell); redrawn when the window or a setting changes.
      const still = (): void => {
        const { width, height } = size.current;
        if (width < 2 || height < 2) return;
        ease.step(accents.current, 2000);
        sprites = ease.shown.map(makeSprite);
        paint(ensure(1, width, height), 0, false, true);
      };
      const frame = requestAnimationFrame(still);
      window.addEventListener('resize', still);
      const unsubscribe = prefs.subscribe(() => requestAnimationFrame(still));
      return () => {
        cancelAnimationFrame(frame);
        window.removeEventListener('resize', still);
        unsubscribe();
      };
    }

    const off = visuals.subscribe((frame) => {
      const { width, height } = size.current;
      if (width < 2 || height < 2) return;
      const settings = prefs.getState();
      const dtMs = last === undefined ? 16 : Math.min(64, frame.nowMs - last);
      last = frame.nowMs;
      ease.step(accents.current, dtMs);
      refreshSprites(dtMs);
      const real = !frame.synthetic;
      const s = ensure(frame.budget.detail, width, height);
      stepParticles(s, {
        dt: dtMs / 1000,
        level: real ? frame.levels.level : 0.15,
        onBeat: real && burstOf(frame.levels),
        beat: sliderScale(settings.lyricsBeatStrength),
        intensity: INTENSITY_GAIN[settings.lyricsParticleIntensity],
        width,
        height,
      });
      const pulse = real ? glowPulseOf(frame.levels) : 0;
      paint(s, pulse * sliderScale(settings.lyricsBeatStrength), frame.budget.glow, false);
      if (aurora !== null) {
        // The glow behind the lyrics follows the pulse through a soft envelope (quick up, slower down); only opacity changes.
        const target = Math.min(0.9, pulse * 0.4 * sliderScale(settings.lyricsBeatStrength) * glowScale(settings.lyricsGlowStrength));
        envelope += (target - envelope) * (1 - Math.exp(-dtMs / (target > envelope ? 45 : 170)));
        aurora.style.opacity = envelope.toFixed(3);
      }
      if (counter++ % 30 === 0) canvas.dataset['source'] = real ? frame.levels.source : 'none';
    });
    return () => {
      off();
      if (aurora !== null) aurora.style.opacity = '0';
    };
  }, [visuals, prefs, size, accents, reduceMotion]);

  return (
    <>
      <div ref={glowRef} className="nx-np-pulse" aria-hidden="true" />
      <canvas ref={canvasRef} className="nx-floaters" aria-hidden="true" data-testid="lyrics-particles" />
    </>
  );
}
