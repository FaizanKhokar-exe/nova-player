/**
 * The k-th smallest value (0-based) of `values`, found by quickselect. The renderer does not sort (ordering is not UI work), and a
 * median or a percentile only needs one position, not the whole order. Does not change the input.
 */
export function kthSmallest(values: ArrayLike<number>, k: number): number {
  const a = Array.from(values);
  if (a.length === 0) return 0;
  let low = 0;
  let high = a.length - 1;
  const target = Math.max(0, Math.min(a.length - 1, Math.floor(k)));
  while (low < high) {
    const pivot = a[(low + high) >> 1] as number;
    let i = low;
    let j = high;
    while (i <= j) {
      while ((a[i] as number) < pivot) i += 1;
      while ((a[j] as number) > pivot) j -= 1;
      if (i <= j) {
        const t = a[i] as number;
        a[i] = a[j] as number;
        a[j] = t;
        i += 1;
        j -= 1;
      }
    }
    if (target <= j) high = j;
    else if (target >= i) low = i;
    else return a[target] as number;
  }
  return a[target] as number;
}
