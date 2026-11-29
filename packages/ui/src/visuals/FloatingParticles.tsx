import { useEffect, useRef } from 'react';
import { usePrefs, useServices } from '../app/services.js';
import { createColourEase } from './ambient.js';
import { INTENSITY_GAIN, useArtworkAccents } from './artwork-colours.js';
import { useCanvasSize, visualRandom } from './canvas-utils.js';
import { createFloaters, floaterLook, stepFloaters } from './floaters.js';

const POOL = 96;
/** Lightens a colour towards white, so the dust reads as light rather than as coloured dots. */
const lighten = (value: number): number => Math.round(value + (255 - value) * 0.55);

/** Cinematic particles: a quiet field of floating light, in depth, behind the lyrics and controls. Decorative (`aria-hidden`). */
export function FloatingParticles({ reduceMotion }: { reduceMotion: boolean }) {
  const { visuals } = useServices();
  const intensity = usePrefs((s) => s.beatIntensity);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const size = useCanvasSize(canvasRef);
  const accents = useArtworkAccents();
  const gain = INTENSITY_GAIN[intensity];

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (canvas === null || context === null || context === undefined || gain === 0) return;
    const field = createFloaters(POOL, visualRandom);
    const ease = createColourEase(accents.current);
    let lastMs: number | undefined;

    const paint = (detail: number): void => {
      const { width, height, dpr } = size.current;
      if (width < 2 || height < 2) return;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);
      const shown = Math.max(24, Math.round(POOL * Math.max(0.3, Math.min(1, detail))));
      const colours = ease.shown.map((c) => `rgb(${lighten(c.r)}, ${lighten(c.g)}, ${lighten(c.b)})`);
      for (let group = 0; group < 3; group += 1) {
        context.fillStyle = colours[group] as string;
        for (let i = group; i < shown; i += 3) {
          const look = floaterLook(field, i);
          if (look.alpha < 0.02) continue;
          context.globalAlpha = look.alpha;
          context.beginPath();
          context.arc((field.x[i] as number) * width, (field.y[i] as number) * height, look.radius, 0, Math.PI * 2);
          context.fill();
        }
      }
      context.globalAlpha = 1;
    };

    if (reduceMotion) {
      // Reduce motion: the field is drawn once, still.
      const still = (): void => {
        stepFloaters(field, { dtMs: 16, energy: 0.2, bass: 0, treble: 0, gain });
        ease.step(accents.current, 2000);
        paint(1);
      };
      const frame = requestAnimationFrame(still);
      window.addEventListener('resize', still);
      return () => {
        cancelAnimationFrame(frame);
        window.removeEventListener('resize', still);
      };
    }

    return visuals.subscribe((frame) => {
      const dtMs = lastMs === undefined ? 16 : Math.min(64, frame.nowMs - lastMs);
      lastMs = frame.nowMs;
      ease.step(accents.current, dtMs);
      stepFloaters(field, { dtMs, energy: frame.synthetic ? 0.15 : frame.levels.intensity * 0.5 + frame.levels.level * 0.7, bass: frame.levels.bass, treble: frame.levels.treble, gain });
      paint(frame.budget.detail);
    });
  }, [visuals, size, accents, gain, reduceMotion]);

  if (gain === 0) return null;
  return <canvas ref={canvasRef} className="nx-floaters" aria-hidden="true" data-testid="floating-particles" />;
}
