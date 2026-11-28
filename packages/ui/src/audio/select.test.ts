import { describe, expect, it } from 'vitest';
import { kthSmallest } from './select.js';

describe('kthSmallest', () => {
  it('matches the sorted order for every position, with duplicates', () => {
    const values = [5, 3, 9, 3, 1, 9, 7, 2, 2, 8, 0];
    const expected = [0, 1, 2, 2, 3, 3, 5, 7, 8, 9, 9];
    values.forEach((_, k) => expect(kthSmallest(values, k)).toBe(expected[k]));
    expect(values).toEqual([5, 3, 9, 3, 1, 9, 7, 2, 2, 8, 0]); // input untouched
  });
  it('clamps the position and handles empty and one-element input', () => {
    expect(kthSmallest([], 3)).toBe(0);
    expect(kthSmallest([4], 9)).toBe(4);
    expect(kthSmallest([4, 2], -5)).toBe(2);
  });
});
