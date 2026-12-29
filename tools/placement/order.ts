import type { PlacementWorth } from '../../src/engine/model';
import type { ScoredLayout } from '../../src/engine/placement/learn';
import { connectionWorth } from '../../src/engine/placement/table';

/**
 * How well a table puts each puzzle's layouts in order (rank correlation, averaged over the puzzles): 1 = the same
 * order as the fights, 0 = no better than guessing.
 */
export function orderScore(w: PlacementWorth, rows: readonly ScoredLayout[]): number {
  const by = new Map<string | number, { s: number; y: number }[]>();
  for (const r of rows) {
    const s = Object.entries(r.c).reduce((a, [k, n]) => a + n * connectionWorth(w, ...(k.split('>') as [string, string])), 0);
    by.set(r.p, [...(by.get(r.p) ?? []), { s, y: r.y }]);
  }
  /** Ranks, ties sharing the middle one. */
  const ranks = (xs: number[]) => xs.map((x) => xs.filter((y) => y < x).length + (xs.filter((y) => y === x).length - 1) / 2);
  const all: number[] = [];
  for (const list of by.values()) {
    const a = ranks(list.map((r) => r.s));
    const b = ranks(list.map((r) => r.y));
    const mid = (list.length - 1) / 2;
    const cov = a.reduce((s, x, i) => s + (x - mid) * (b[i]! - mid), 0);
    const va = a.reduce((s, x) => s + (x - mid) ** 2, 0);
    const vb = b.reduce((s, x) => s + (x - mid) ** 2, 0);
    if (va && vb) all.push(cov / Math.sqrt(va * vb));
  }
  return all.length ? all.reduce((s, x) => s + x, 0) / all.length : 0;
}
