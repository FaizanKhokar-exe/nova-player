import { useEffect, useRef, type RefObject } from 'react';
import { useNowPlaying } from '../nowplaying/NowPlayingStoreProvider.js';
import { accentsFromDataUrl, DEFAULT_ACCENTS, type Accents, type Rgb } from '../theme/palette.js';
import { readAccents } from './canvas-utils.js';
import type { BeatIntensity } from '../prefs/prefs-store.js';

/** How strongly the listener wants the visuals to move: Off / Subtle / Balanced / Punchy. */
export const INTENSITY_GAIN: Record<BeatIntensity, number> = { off: 0, subtle: 0.55, normal: 0.85, strong: 1.2 };

const cache = new Map<string, Accents>();

function parse(value: string): Rgb {
  const [r, g, b] = value.split(',').map((part) => Number(part.trim()));
  return { r: r ?? 91, g: g ?? 140, b: b ?? 255 };
}

/** The accent colours currently set on the document (they follow the cover or the listener's chosen accent). */
export function documentAccents(): Accents {
  const [primary, secondary, highlight] = readAccents();
  return { primary: parse(primary), secondary: parse(secondary), highlight: parse(highlight) };
}

/**
 * The palette of the playing song's artwork, as a ref the drawing loops read every frame (no re-render when it changes).
 * Until the picture has been read - or when a song has no artwork - the document's accent colours are used, so something
 * sensible is always on screen. Results are remembered per picture, so a track played again does not decode its cover again.
 */
export function useArtworkAccents(): RefObject<Accents> {
  const dataUrl = useNowPlaying((s) => s.artwork.dataUrl);
  const ref = useRef<Accents>(DEFAULT_ACCENTS);
  useEffect(() => {
    let cancelled = false;
    if (dataUrl === undefined) {
      ref.current = documentAccents();
      return;
    }
    const known = cache.get(dataUrl);
    if (known !== undefined) {
      ref.current = known;
      return;
    }
    ref.current = documentAccents();
    void accentsFromDataUrl(dataUrl).then((accents) => {
      cache.set(dataUrl, accents);
      if (cache.size > 12) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      if (!cancelled) ref.current = accents;
    });
    return () => {
      cancelled = true;
    };
  }, [dataUrl]);
  return ref;
}

export const rgbCss = (c: Rgb): string => `${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)}`;
