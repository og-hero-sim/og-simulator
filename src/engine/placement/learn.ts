/**
 * Learns the placement table from scored layouts: ridge regression, no AI. Each puzzle's layouts are only compared
 * with each other, so a puzzle with strong items doesn't make its connections look good.
 */
import type { PlacementWorth } from '../model';

export interface ScoredLayout {
  /** Which puzzle it's from. */
  p: string | number;
  /** Its score. */
  y: number;
  /** How many of each connection ("giver>target") it has. */
  c: Record<string, number>;
  /** How much it counts (default 1). */
  weight?: number;
}

/** How strongly unproven numbers are pulled to 0: a pair needs more proof than a giver. */
const DOUBT = { gives: 2, pairs: 6 };
/** Worth less than this is left out of the table: it orders layouts just as well, at half the size. */
const SMALL = { gives: 0.001, pairs: 0.01 };

export function learn(rows: readonly ScoredLayout[]): PlacementWorth {
  // Columns: every giver ("a") and every pair ("a>b").
  const index = new Map<string, number>();
  const col = (k: string) => index.get(k) ?? (index.set(k, index.size), index.size - 1);
  const byPuzzle = new Map<string | number, { x: Map<number, number>; y: number; w: number }[]>();
  for (const r of rows) {
    const x = new Map<number, number>();
    for (const [pair, n] of Object.entries(r.c)) {
      const giver = col(pair.slice(0, pair.indexOf('>')));
      x.set(giver, (x.get(giver) ?? 0) + n);
      x.set(col(pair), n);
    }
    const list = byPuzzle.get(r.p) ?? [];
    list.push({ x, y: r.y, w: r.weight ?? 1 });
    byPuzzle.set(r.p, list);
  }
  const keys = [...index.keys()];
  const m = keys.length;
  const doubt = Float64Array.from(keys, (k) => (k.includes('>') ? DOUBT.pairs : DOUBT.gives));

  // Every row minus its puzzle's average.
  const groups = [...byPuzzle.values()].map((list) => {
    const total = list.reduce((a, r) => a + r.w, 0);
    const mean = new Map<number, number>();
    for (const r of list) for (const [k, v] of r.x) mean.set(k, (mean.get(k) ?? 0) + (v * r.w) / total);
    return { list, mean, y: list.reduce((a, r) => a + r.y * r.w, 0) / total };
  });
  /** out = XᵀW(Xv − target), the target being the scores (or 0 when there's none). */
  const gradient = (v: Float64Array, withScores: boolean): Float64Array => {
    const out = new Float64Array(m);
    for (const g of groups) {
      let base = 0;
      for (const [k, x] of g.mean) base += x * v[k]!;
      let left = 0;
      for (const r of g.list) {
        let s = -base;
        for (const [k, x] of r.x) s += x * v[k]!;
        const e = r.w * (s - (withScores ? r.y - g.y : 0));
        left += e;
        for (const [k, x] of r.x) out[k]! += e * x;
      }
      for (const [k, x] of g.mean) out[k]! -= left * x;
    }
    return out;
  };

  // Conjugate gradients on (XᵀWX + doubt) v = XᵀWy.
  const v = new Float64Array(m);
  const r = gradient(v, true).map((x) => -x);
  let d = r.slice();
  const dot = (a: Float64Array, b: Float64Array) => a.reduce((s, x, i) => s + x * b[i]!, 0);
  let rr = dot(r, r);
  const goal = rr * 1e-10;
  for (let it = 0; it < 500 && rr > goal; it++) {
    const Ad = gradient(d, false);
    for (let i = 0; i < m; i++) Ad[i]! += doubt[i]! * d[i]!;
    const step = rr / dot(d, Ad);
    for (let i = 0; i < m; i++) {
      v[i]! += step * d[i]!;
      r[i]! -= step * Ad[i]!;
    }
    const next = dot(r, r);
    d = d.map((x, i) => r[i]! + (next / rr) * x);
    rr = next;
  }

  const worth: PlacementWorth = { gives: {}, pairs: {} };
  for (const k of keys.sort()) {
    const n = Math.round(v[index.get(k)!]! * 1000) / 1000;
    const kind = k.includes('>') ? 'pairs' : 'gives';
    if (Math.abs(n) >= SMALL[kind]) worth[kind][k] = n;
  }
  return worth;
}
