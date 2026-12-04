import { describe, expect, it } from 'vitest';
import { applyLyricsCase } from './lyrics-case.js';

describe('applyLyricsCase', () => {
  const sources = ['HELLO WORLD, DON’T STOP', 'hello world, don’t stop', 'Hello World, Don’t Stop', 'hELLO wORLD, dON’T sTOP'];
  it('gives the same Title Case whatever case the lyric was written in', () => {
    for (const source of sources) expect(applyLyricsCase(source, 'capitalize')).toBe('Hello World, Don’t Stop');
  });
  it('upper, lower and small caps normalise too', () => {
    for (const source of sources) {
      expect(applyLyricsCase(source, 'upper')).toBe('HELLO WORLD, DON’T STOP');
      expect(applyLyricsCase(source, 'lower')).toBe('hello world, don’t stop');
      expect(applyLyricsCase(source, 'small-caps')).toBe('hello world, don’t stop');
    }
  });
  it('normal leaves the line exactly as written; scripts without case pass through', () => {
    expect(applyLyricsCase('hELLo', 'normal')).toBe('hELLo');
    expect(applyLyricsCase('میں تم سے پیار کرتا ہوں', 'capitalize')).toBe('میں تم سے پیار کرتا ہوں');
    expect(applyLyricsCase('(oh) "yeah" - ok', 'capitalize')).toBe('(Oh) "Yeah" - Ok');
  });
});
