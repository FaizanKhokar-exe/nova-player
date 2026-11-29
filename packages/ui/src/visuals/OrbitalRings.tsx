import { useEffect, useRef } from 'react';
import { logBars } from '../audio/beat-detector.js';
import { usePrefs, useServices } from '../app/services.js';
import { createColourEase } from './ambient.js';
import { INTENSITY_GAIN, rgbCss, useArtworkAccents } from './artwork-colours.js';
import { useCanvasSize } from './canvas-utils.js';
import { createSignature, stepSignature, type SignatureState } from './signature-model.js';
import type { Rgb } from '../theme/palette.js';

/**
 * Orbital Spectrum: three thin rings around the cover. The canvas is 1.8x the cover, centred on it, so `side` (the cover's size)
 * is its width / 1.8. Bass ring = low frequencies (with slow waves leaving it), mid ring = mid frequencies turning the other way,
 * high ring = fine dots that twinkle with the treble. Colours come from the artwork. Decorative (`aria-hidden`).
 */
const RING_BASS = 0.64;
const RING_MID = 0.69;
const RING_HIGH = 0.745;
const AMP_BASS = 0.04;
const AMP_MID = 0.04;
const AMP_HIGH = 0.022;
const REACH = 0.82;

function smoothClosed(context: CanvasRenderingContext2D | Path2D, points: ReadonlyArray<readonly [number, number]>): void {
  const n = points.length;
  const mid = (a: readonly [number, number], b: readonly [number, number]): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const first = mid(points[n - 1] as [number, number], points[0] as [number, number]);
  context.moveTo(first[0], first[1]);
  for (let i = 0; i < n; i += 1) {
    const p = points[i] as [number, number];
    const m = mid(p, points[(i + 1) % n] as [number, number]);
    context.quadraticCurveTo(p[0], p[1], m[0], m[1]);
  }
  context.closePath();
}

export function drawRings(context: CanvasRenderingContext2D, width: number, height: number, s: SignatureState, colours: readonly [Rgb, Rgb, Rgb], glow: boolean, gain: number): void {
  const cx = width / 2;
  const cy = height / 2;
  const side = width / 1.8;
  const [primary, secondary, highlight] = colours;
  const count = s.count;
  const ringPoints = (ring: Float32Array, radius: number, amplitude: number, rotation: number): Array<[number, number]> => {
    const out: Array<[number, number]> = [];
    for (let i = 0; i < count; i += 1) {
      const angle = rotation + (i / count) * Math.PI * 2 - Math.PI / 2;
      const r = (radius + (ring[i] as number) * amplitude * Math.min(1.25, 0.4 + gain)) * side;
      out.push([cx + Math.cos(angle) * r, cy + Math.sin(angle) * r]);
    }
    return out;
  };
  context.lineJoin = 'round';
  context.lineCap = 'round';

  // A faint still guide, so the composition has a calm skeleton even when the music is quiet.
  context.strokeStyle = `rgba(${rgbCss(secondary)}, 0.09)`;
  context.lineWidth = 1;
  context.beginPath();
  context.arc(cx, cy, RING_MID * side, 0, Math.PI * 2);
  context.stroke();

  // Waves leaving the bass ring.
  for (const wave of s.waves) {
    const eased = 1 - (1 - wave.age) ** 2;
    const radius = (RING_BASS + AMP_BASS + (REACH - RING_BASS - AMP_BASS - 0.01) * eased) * side;
    const alpha = wave.strength * (1 - wave.age) ** 1.6 * 0.32;
    if (alpha < 0.01) continue;
    context.strokeStyle = `rgba(${rgbCss(primary)}, ${alpha.toFixed(3)})`;
    context.lineWidth = 1.2;
    context.beginPath();
    context.arc(cx, cy, radius, 0, Math.PI * 2);
    context.stroke();
  }

  const bass = new Path2D();
  smoothClosed(bass, ringPoints(s.bassRing, RING_BASS, AMP_BASS, s.rotationBass));
  const mid = new Path2D();
  smoothClosed(mid, ringPoints(s.midRing, RING_MID, AMP_MID, s.rotationMid));
  if (glow) {
    // The soft light is a second, wider, very transparent stroke (shadowBlur is far more expensive).
    context.lineWidth = 7;
    context.strokeStyle = `rgba(${rgbCss(primary)}, 0.1)`;
    context.stroke(bass);
    context.strokeStyle = `rgba(${rgbCss(secondary)}, 0.09)`;
    context.stroke(mid);
  }
  context.lineWidth = 1.7;
  context.strokeStyle = `rgba(${rgbCss(primary)}, ${(0.55 + s.bass * 0.35).toFixed(3)})`;
  context.stroke(bass);
  context.lineWidth = 1.2;
  context.strokeStyle = `rgba(${rgbCss(secondary)}, ${(0.5 + s.mid * 0.4).toFixed(3)})`;
  context.stroke(mid);

  // Fine dots: radius and light follow the treble, with the finest detail at the top of the spectrum.
  const dots = ringPoints(s.highRing, RING_HIGH, AMP_HIGH, s.rotationHigh);
  context.fillStyle = `rgb(${rgbCss(highlight)})`;
  for (let i = 0; i < dots.length; i += 2) {
    const amount = Math.min(1, (s.highRing[i] as number) * 1.4 + s.treble * 0.4);
    context.globalAlpha = 0.18 + 0.62 * amount;
    context.beginPath();
    context.arc((dots[i] as [number, number])[0], (dots[i] as [number, number])[1], 0.7 + amount * 1.5, 0, Math.PI * 2);
    context.fill();
  }
  context.globalAlpha = 1;
}

export function OrbitalRings({ reduceMotion }: { reduceMotion: boolean }) {
  const { visuals, prefs } = useServices();
  const intensity = usePrefs((s) => s.beatIntensity);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const size = useCanvasSize(canvasRef);
  const accents = useArtworkAccents();
  const gain = INTENSITY_GAIN[intensity];

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (canvas === null || context === null || context === undefined || gain === 0) return;
    const state = createSignature();
    const ease = createColourEase(accents.current);
    const spectrum = new Float32Array(48);
    let lastMs: number | undefined;

    const paint = (glow: boolean): void => {
      const { width, height, dpr } = size.current;
      if (width < 2 || height < 2) return;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);
      drawRings(context, width, height, state, ease.shown, glow, gain);
    };

    if (reduceMotion) {
      // Reduce motion: one calm, still composition (the rings at rest), redrawn only when the window is resized.
      const still = (): void => {
        for (let i = 0; i < 40; i += 1) stepSignature(state, { dtMs: 50, spectrum, bass: 0, mid: 0, treble: 0, level: 0, gain, detail: 1, nowMs: 1000, synthetic: true });
        ease.step(accents.current, 2000);
        paint(false);
      };
      const frame = requestAnimationFrame(still);
      window.addEventListener('resize', still);
      return () => {
        cancelAnimationFrame(frame);
        window.removeEventListener('resize', still);
      };
    }

    let counter = 0;
    const off = visuals.subscribe((frame) => {
      const dtMs = lastMs === undefined ? 16 : Math.min(64, frame.nowMs - lastMs);
      lastMs = frame.nowMs;
      if (frame.synthetic) spectrum.fill(0);
      else logBars(frame.bins, frame.binHz, spectrum);
      ease.step(accents.current, dtMs);
      stepSignature(state, {
        dtMs,
        spectrum,
        bass: frame.levels.bass,
        mid: frame.levels.mid,
        treble: frame.levels.treble,
        level: frame.levels.level,
        kick: frame.levels.kick,
        gain,
        detail: frame.budget.detail,
        nowMs: frame.nowMs,
        synthetic: frame.synthetic,
      });
      if (counter++ % 30 === 0) canvas.dataset['live'] = frame.synthetic ? 'false' : 'true';
      paint(frame.budget.glow);
    });
    return off;
  }, [visuals, prefs, size, accents, gain, reduceMotion]);

  if (gain === 0) return null;
  return <canvas ref={canvasRef} className="nx-orbit" aria-hidden="true" data-testid="orbital-rings" />;
}
