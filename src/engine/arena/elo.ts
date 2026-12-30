/**
 * Chess ratings for the build ladder (the owner, 2026-12-30: "implement an elo system like chess where its 10x skill logarithmic about
 * 400 points. Make sure top builds land around 2500 to fit the grandmaster idea"): a build rated 400 above another wins 10 fights for
 * each one it loses, 800 above 100. So builds with little gear are as far apart as they really are, however low they stand.
 *
 * Everyone has fought everyone, so nothing is counted game by game: these are the ratings that explain all results together best
 * (Bradley-Terry, what chess Elo estimates). The order builds were added in doesn't matter, and there's nothing to remember.
 * Matchups against builds with the same weakness share their weight, as in groups.ts.
 */
import { kinWeights } from './groups';

/** Points for odds of 10 to 1. */
const TEN_TIMES = 400;
/** The best TOP builds are rated this on average. */
export const GRANDMASTER = 2500;
const TOP = 5;
/** What a matchup counts as, however soon it was decided. */
const FIGHTS = 100;
/** How far from the middle a build is thought to be before it fights, in points. Only matters where every fight was won: the results alone would put those builds infinitely far apart. */
const SPREAD = 800;

const UNIT = Math.LN10 / TEN_TIMES;
/** The share of fights a build wins against one `ahead` points below it. */
export const winChance = (ahead: number): number => 1 / (1 + Math.exp(-ahead * UNIT));

/** Every build's rating from a table of win shares (0 to 1), row against column. */
export function eloOf(table: readonly (readonly number[])[]): number[] {
  const n = table.length;
  const others = table.map((_, i) => table.map((_, j) => j).filter((j) => j !== i));
  const kin = kinWeights(table, others);
  const weight = (i: number, j: number) => FIGHTS * Math.sqrt(kin[i]![j - Number(j > i)]! * kin[j]![i - Number(i > j)]!);
  const w = table.map((_, i) => table.map((_, j) => (i === j ? 0 : weight(i, j))));
  const pull = 1 / (SPREAD * UNIT) ** 2;
  let at: number[] = Array(n).fill(0);
  // Newton's method; there's exactly one best answer. Half steps if a full one overshoots.
  const score = (x: readonly number[]) => {
    let sum = 0;
    for (let i = 0; i < n; i++) {
      sum -= (pull * x[i]! ** 2) / 2;
      for (let j = i + 1; j < n; j++) sum += w[i]![j]! * (table[i]![j]! * (x[i]! - x[j]!) - softplus(x[i]! - x[j]!));
    }
    return sum;
  };
  let now = score(at);
  for (let round = 0; round < 100; round++) {
    const push = at.map((x) => -pull * x);
    const m = at.map((_, i) => at.map((_, j) => (i === j ? pull : 0)));
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const p = 1 / (1 + Math.exp(at[j]! - at[i]!));
        const more = w[i]![j]! * (table[i]![j]! - p);
        const bend = w[i]![j]! * p * (1 - p);
        push[i]! += more;
        push[j]! -= more;
        m[i]![i]! += bend;
        m[j]![j]! += bend;
        m[i]![j]! -= bend;
        m[j]![i]! -= bend;
      }
    const step = solve(m, push);
    let size = 1;
    let next = at;
    let then = now;
    do {
      next = at.map((x, i) => x + size * step[i]!);
      then = score(next);
      size /= 2;
    } while (then < now && size > 1e-6);
    at = next;
    now = then;
    if (Math.max(0, ...step.map(Math.abs)) < 1e-6) break;
  }
  const points = at.map((x) => x / UNIT);
  const best = [...points].sort((a, b) => b - a).slice(0, Math.min(TOP, Math.ceil(n / 3)));
  const up = GRANDMASTER - best.reduce((a, b) => a + b, 0) / Math.max(1, best.length);
  return points.map((x) => x + up);
}

const softplus = (x: number) => (x > 30 ? x : Math.log1p(Math.exp(x)));

/** m · x = b, for a symmetric positive m (Cholesky). */
function solve(m: number[][], b: number[]): number[] {
  const n = b.length;
  const l = m.map(() => new Float64Array(n));
  for (let i = 0; i < n; i++)
    for (let j = 0; j <= i; j++) {
      let s = m[i]![j]!;
      for (let k = 0; k < j; k++) s -= l[i]![k]! * l[j]![k]!;
      l[i]![j] = i === j ? Math.sqrt(s) : s / l[j]![j]!;
    }
  const x = [...b];
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < i; k++) x[i]! -= l[i]![k]! * x[k]!;
    x[i]! /= l[i]![i]!;
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let k = i + 1; k < n; k++) x[i]! -= l[k]![i]! * x[k]!;
    x[i]! /= l[i]![i]!;
  }
  return x;
}
