import { useEffect } from 'react';
import { useStore } from 'zustand';
import { PRODUCT_NAME, TAGLINE } from './brand.js';
import { EMBLEM } from './raag-paths.js';
import type { IntroStoreApi } from './intro-store.js';

/** How long the whole piece takes before it fades out by itself (milliseconds). Any key or click ends it sooner. */
export const INTRO_MS = 4200;
const FADE_MS = 500;

/**
 * The RAAG intro: gold lines draw the note-R, the shape fills with gold, then the name and the line "Feel every shade of sound."
 * arrive. Silent, about four seconds, skippable. Pure CSS motion (see `.raag-intro` in theme.css); with "Reduce motion" on, the
 * finished picture is shown for a moment instead. It plays once per app version (see intro-store.ts).
 */
export function BrandIntro({ store }: { store: IntroStoreApi }) {
  const visible = useStore(store, (s) => s.visible);
  useEffect(() => {
    if (!visible) return undefined;
    const done = (): void => store.getState().dismiss();
    const timer = setTimeout(done, INTRO_MS);
    const onKey = (event: KeyboardEvent): void => {
      event.preventDefault();
      event.stopPropagation(); // the key that skips the intro is not also a player shortcut
      done();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [visible, store]);
  if (!visible) return null;
  const parts = EMBLEM;
  const letters = ['R', 'A', 'A', 'G'];
  return (
    <div className="raag-intro" role="dialog" aria-modal="true" aria-label={`${PRODUCT_NAME}. ${TAGLINE}`} data-testid="raag-intro" style={{ ['--intro-fade' as string]: `${FADE_MS}ms`, ['--intro-total' as string]: `${INTRO_MS}ms` }} onClick={() => store.getState().dismiss()}>
      <svg className="raag-intro-waves" viewBox="0 0 800 400" preserveAspectRatio="none" aria-hidden="true">
        <path pathLength="1" d="M-20 300 C 120 230, 240 360, 400 290 S 680 230, 820 300" />
        <path pathLength="1" d="M-20 318 C 130 250, 250 372, 410 306 S 690 252, 820 320" />
        <path pathLength="1" d="M-20 100 C 140 150, 260 40, 420 100 S 690 160, 820 96" />
      </svg>
      <div className="raag-intro-stage">
        <svg className="raag-intro-emblem" viewBox="0 0 100 100" aria-hidden="true" focusable="false">
          <defs>
            <linearGradient id="raag-intro-gold" gradientUnits="userSpaceOnUse" x1="12" y1="6" x2="92" y2="94">
              <stop offset="0" stopColor="#F2D8AE" />
              <stop offset=".5" stopColor="#DDB27D" />
              <stop offset="1" stopColor="#B58650" />
            </linearGradient>
          </defs>
          <g className="raag-intro-fill" fill="url(#raag-intro-gold)">
            <circle cx={parts.head.cx} cy={parts.head.cy} r={parts.head.r} />
            <path d={parts.stem} />
            <path d={parts.bowl} />
            <path d={parts.leg} />
          </g>
          <g className="raag-intro-lines" fill="none" stroke="#DDB27D" strokeWidth="0.8" strokeLinecap="round" strokeLinejoin="round">
            <circle pathLength="1" cx={parts.head.cx} cy={parts.head.cy} r={parts.head.r} />
            <path pathLength="1" d={parts.stem} />
            <path pathLength="1" d={parts.bowl} />
            <path pathLength="1" d={parts.leg} />
          </g>
        </svg>
        <div className="raag-intro-word" aria-hidden="true">
          {letters.map((letter, index) => (
            <span key={index} style={{ ['--i' as string]: index }}>{letter}</span>
          ))}
        </div>
        <p className="raag-intro-tagline" aria-hidden="true">{TAGLINE}</p>
        <p className="raag-intro-product" aria-hidden="true">RAAG PLAYER</p>
      </div>
      <p className="raag-intro-skip" aria-hidden="true">Click or press any key to skip</p>
    </div>
  );
}
