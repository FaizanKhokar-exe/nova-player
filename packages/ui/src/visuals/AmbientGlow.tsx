import { useEffect, useRef } from 'react';
import { usePrefs, useServices } from '../app/services.js';
import { blobsOf, createAmbient, createColourEase, stepAmbient } from './ambient.js';
import { INTENSITY_GAIN, useArtworkAccents } from './artwork-colours.js';

/** The canvas is this many times smaller than the screen; the browser scales it up, which blurs it for free. */
const DOWNSCALE = 8;
/** Slow motion needs no more than this many frames a second. */
const MIN_FRAME_MS = 1000 / 30;

/** The ambient background: soft blobs in the artwork's colours, drifting slowly. Decorative (`aria-hidden`). */
export function AmbientGlow({ reduceMotion }: { reduceMotion: boolean }) {
  const { visuals } = useServices();
  const intensity = usePrefs((s) => s.beatIntensity);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const accents = useArtworkAccents();
  const gain = INTENSITY_GAIN[intensity];

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (canvas === null || context === null || context === undefined) return;
    const state = createAmbient();
    const ease = createColourEase(accents.current);
    let lastMs: number | undefined;
    let lastDraw = -Infinity;

    const fit = (): void => {
      canvas.width = Math.max(16, Math.round(canvas.clientWidth / DOWNSCALE));
      canvas.height = Math.max(9, Math.round(canvas.clientHeight / DOWNSCALE));
    };
    fit();
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => { fit(); paint(); });

    function paint(): void {
      const width = canvas?.width ?? 0;
      const height = canvas?.height ?? 0;
      if (context === null || context === undefined || width < 2) return;
      context.clearRect(0, 0, width, height);
      const longer = Math.max(width, height);
      for (const blob of blobsOf(state, ease.shown, gain)) {
        const x = blob.x * width;
        const y = blob.y * height;
        const radius = blob.radius * longer;
        const { r, g, b } = blob.colour;
        const gradient = context.createRadialGradient(x, y, 0, x, y, radius);
        gradient.addColorStop(0, `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${blob.alpha.toFixed(3)})`);
        gradient.addColorStop(1, `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, 0)`);
        context.fillStyle = gradient;
        context.fillRect(0, 0, width, height);
      }
    }

    if (canvas.parentElement !== null) observer?.observe(canvas);
    if (reduceMotion || gain === 0) {
      // Reduce motion / Off: a still wash of the artwork's colours (it still changes with the song).
      ease.step(accents.current, 2000);
      paint();
      const timer = window.setInterval(() => { ease.step(accents.current, 2000); paint(); }, 1000);
      return () => { window.clearInterval(timer); observer?.disconnect(); };
    }
    const off = visuals.subscribe((frame) => {
      const dtMs = lastMs === undefined ? 16 : Math.min(200, frame.nowMs - lastMs);
      lastMs = frame.nowMs;
      stepAmbient(state, { dtMs, bass: frame.levels.bass, level: frame.synthetic ? 0.2 : frame.levels.level });
      ease.step(accents.current, dtMs);
      if (frame.nowMs - lastDraw < MIN_FRAME_MS) return;
      lastDraw = frame.nowMs;
      paint();
    });
    return () => { off(); observer?.disconnect(); };
  }, [visuals, accents, gain, reduceMotion]);

  return <canvas ref={canvasRef} className="nx-ambient" aria-hidden="true" data-testid="ambient-glow" />;
}
