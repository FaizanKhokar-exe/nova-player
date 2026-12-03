import { useId } from 'react';
import { EMBLEM, EMBLEM_SMALL } from './raag-paths.js';

/** `accent` follows the app's theme: the accent colour (or the colours of the song's cover with Dynamic) - like the rest of the interface. */
export type EmblemTone = 'gold' | 'ivory' | 'mono' | 'accent';

const STOPS: Record<Exclude<EmblemTone, 'mono'>, readonly [string, string, string]> = {
  gold: ['#F2D8AE', '#DDB27D', '#B58650'],
  ivory: ['#FFFFFF', '#F1E4D0', '#CDBFA9'],
  accent: ['rgb(var(--accent-highlight-rgb))', 'rgb(var(--accent-primary-rgb))', 'rgb(var(--accent-secondary-rgb))'],
};

/**
 * The RAAG emblem - a musical note whose stem is the stem of an R. `small` is the heavier drawing for 16-24 px; `mono` takes the
 * surrounding text colour. The drawing is a few paths, so it costs nothing to render anywhere in the app.
 */
export function RaagEmblem({ size = 32, tone = 'gold', small = false, title }: { size?: number; tone?: EmblemTone; small?: boolean; title?: string }) {
  const id = useId();
  const parts = small ? EMBLEM_SMALL : EMBLEM;
  const fill = tone === 'mono' ? 'currentColor' : `url(#${id})`;
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role={title === undefined ? undefined : 'img'} aria-label={title} aria-hidden={title === undefined ? true : undefined} focusable="false" className="raag-emblem">
      {tone !== 'mono' && (
        <defs>
          <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="12" y1="6" x2="92" y2="94">
            <stop offset="0" style={{ stopColor: STOPS[tone][0] }} />
            <stop offset=".5" style={{ stopColor: STOPS[tone][1] }} />
            <stop offset="1" style={{ stopColor: STOPS[tone][2] }} />
          </linearGradient>
        </defs>
      )}
      <circle cx={parts.head.cx} cy={parts.head.cy} r={parts.head.r} fill={fill} />
      <path d={parts.stem} fill={fill} />
      <path d={parts.bowl} fill={fill} />
      <path d={parts.leg} fill={fill} />
    </svg>
  );
}
