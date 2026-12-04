import type { LyricsCase } from '../prefs/prefs-store.js';

/**
 * Applies the chosen letter case to a lyric line whatever case it was written in (ALL CAPS, all small, camelCase, mixed): the
 * line is normalised first and then styled, so "HELLO WORLD" becomes "Hello World" in Title Case and "Hello World" becomes
 * "hello world" in small. Scripts without case (Urdu, Arabic, Hindi, CJK ...) pass through unchanged. Display only: the
 * lyrics file and the line used for seeking are never touched.
 */
export function applyLyricsCase(text: string, mode: LyricsCase): string {
  switch (mode) {
    case 'normal':
      return text;
    case 'upper':
      return text.toUpperCase();
    case 'lower':
    case 'small-caps':
      return text.toLowerCase();
    case 'capitalize':
      return text.toLowerCase().replace(/(^|[\s"“”‘({[\-–—/])(\p{L})/gu, (_all, lead: string, letter: string) => `${lead}${letter.toUpperCase()}`);
  }
}
