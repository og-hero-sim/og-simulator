/**
 * What the connections are worth in this very bag. The placement table is one number per connection, learned over many bags, so
 * it can't know that a Burn build wants its links on other items than a weapon build (owner, 2026-12-31: "im worried if the
 * optimizer would try to value weapon damage more even if burn is a majority"). So Optimize first tries out many arrangements of the
 * bag with a few fights each, and corrects the table's numbers by them: ridge regression again, from the table instead of from 0.
 */
import type { PlacementWorth } from '../model';
import { connectionWorth } from './table';

export interface Tryout {
  /** How many of each connection ("giver>target") the arrangement has. */
  c: Record<string, number>;
  /** How it did, on the table's scale: 0.01 = 1% more damage, or 1 score point. */
  y: number;
  /** How much it counts (default 1): more for one with more fights behind it. */
  weight?: number;
}

/** Arrangements tried between two corrections, the most in all, and fights each; a build the search scored in full counts as much as `scored` of them. */
export const TRYOUT = { round: 16, most: 64, fights: 4, scored: 4 };
/** How far the numbers are shaken so every round tries something else: about what a good connection is worth. */
export const SHAKE = { damage: 0.1, win: 0.05 };
/** How strongly the table's numbers are held on to. */
const HOLD = 1.5;

/** The table's numbers, corrected by how arrangements of this bag did. */
export function correct(w: PlacementWorth, tried: readonly Tryout[]): PlacementWorth {
  const n = tried.length;
  const keys = [...new Set(tried.flatMap((t) => Object.keys(t.c)))].sort();
  if (n < 2 || !keys.length) return w;
  const worth = keys.map((k) => connectionWorth(w, ...(k.split('>') as [string, string])));
  const weights = tried.map((t) => t.weight ?? 1);
  const total = weights.reduce((a, x) => a + x, 0);
  const centred = (xs: number[]) => {
    const mean = xs.reduce((a, x, i) => a + x * weights[i]!, 0) / total;
    return xs.map((x) => x - mean);
  };
  /** By connection, then by arrangement. */
  const x = keys.map((k) => centred(tried.map((t) => t.c[k] ?? 0)));
  // What the table doesn't explain.
  const left = centred(tried.map((t, i) => t.y - keys.reduce((a, _, k) => a + x[k]![i]! * worth[k]!, 0)));
  // (XXᵀ + HOLD / weight) a = left: as many equations as arrangements, which are fewer than connections.
  const a = solve(tried.map((_, i) => tried.map((__, j) => x.reduce((s, col) => s + col[i]! * col[j]!, i === j ? HOLD / weights[i]! : 0))), left);
  const pairs = { ...w.pairs };
  keys.forEach((k, i) => (pairs[k] = (pairs[k] ?? 0) + x[i]!.reduce((s, v, j) => s + v * a[j]!, 0)));
  return { gives: w.gives, pairs };
}

/** Solves m · x = b by elimination (m is symmetric and positive, so no rows need to change places). */
function solve(m: number[][], b: readonly number[]): number[] {
  const n = b.length;
  const x = [...b];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const f = m[j]![i]! / m[i]![i]!;
      if (!f) continue;
      for (let k = i; k < n; k++) m[j]![k]! -= f * m[i]![k]!;
      x[j]! -= f * x[i]!;
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let j = i + 1; j < n; j++) x[i]! -= m[i]![j]! * x[j]!;
    x[i]! /= m[i]![i]!;
  }
  return x;
}
