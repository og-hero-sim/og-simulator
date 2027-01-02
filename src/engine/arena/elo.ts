/**
 * Chess ratings for the build ladder (the owner, 2026-12-30: "implement an elo system like chess where its 10x skill logarithmic about
 * 400 points. Make sure top builds land around 2500 to fit the grandmaster idea"): a build rated 400 above another wins 10 fights for
 * each one it loses, 800 above 100. So builds with little gear are as far apart as they really are, however low they stand.
 *
 * Everyone has fought everyone, so nothing is counted game by game: these are the ratings that explain all results together best
 * (Bradley-Terry, what chess Elo estimates). The order builds were added in doesn't matter, and there's nothing to remember.
 *
 * Builds of a kind count as one opponent (the owner, 2027-01-02: "I don't need 10 trixie builds in the ladder to make it seem like the
 * final boss. Elo needs to be calculated in a way to mitigate that"), by what they win and lose, not by their hero: see `countsOf`.
 */

/** Points for odds of 10 to 1. */
const TEN_TIMES = 400;
/** The best TOP builds are rated this on average. */
export const GRANDMASTER = 2500;
const TOP = 5;
/** What a matchup counts as, however soon it was decided. */
const FIGHTS = 100;
/** How far from the middle a build is thought to be before it fights, in points. Only matters where every fight was won: the results alone would put those builds infinitely far apart. */
const SPREAD = 800;

/** The kinds depend on the ratings and the ratings on the kinds, so they're worked out in turns until no build's count moves more than this. */
const SETTLED = 0.001;
const TURNS = 40;

const UNIT = Math.LN10 / TEN_TIMES;
/** The share of fights won by a build `ahead` natural units above the other: the unit everything here is worked out in. */
const chance = (ahead: number): number => 1 / (1 + Math.exp(-ahead));
/** The same for points. */
export const winChance = (ahead: number): number => chance(ahead * UNIT);

/** Every build's rating from a table of win shares (0 to 1), row against column. */
export function eloOf(table: readonly (readonly number[])[]): number[] {
  const n = table.length;
  let counts: number[] = Array(n).fill(1);
  let at = fit(table, counts, Array(n).fill(0));
  for (let turn = 0; turn < TURNS; turn++) {
    const next = countsOf(table, at, counts);
    const moved = Math.max(0, ...next.map((c, i) => Math.abs(c - counts[i]!)));
    // Halfway each time, so two answers can't take turns for ever.
    counts = next.map((c, i) => (c + counts[i]!) / 2);
    at = fit(table, counts, at);
    if (moved < SETTLED) break;
  }
  const points = at.map((x) => x / UNIT);
  const best = [...points].sort((a, b) => b - a).slice(0, Math.min(TOP, Math.ceil(n / 3)));
  const up = GRANDMASTER - best.reduce((a, b) => a + b, 0) / Math.max(1, best.length);
  return points.map((x) => x + up);
}

/**
 * How much each build counts, as an opponent and for itself: 1 / (itself + how alike every other build is), so ten copies of a build
 * count as about one.
 *
 * Two builds are alike when the same matchups go better or worse than their ratings say: 0 to 1, the share of that pattern they have in
 * common (the square of its correlation). Only that pattern can pull ratings out of place. Losing to the same much stronger builds says
 * nothing, and what's no more than the luck of the fights hardly counts.
 */
function countsOf(table: readonly (readonly number[])[], at: readonly number[], counts: readonly number[]): number[] {
  const n = table.length;
  const size = new Float64Array(n);
  const odd = table.map((row, i) =>
    Float64Array.from(row, (won, k) => {
      if (k === i) return 0;
      const p = chance(at[i]! - at[k]!);
      const off = won - p;
      size[i]! += counts[k]! * (off ** 2 + (p * (1 - p)) / FIGHTS);
      return off * Math.sqrt(counts[k]!);
    }),
  );
  const kin = new Float64Array(n).fill(1);
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const [x, y] = [odd[i]!, odd[j]!];
      let both = 0;
      for (let k = 0; k < n; k++) both += x[k]! * y[k]!;
      if (both <= 0) continue;
      const alike = both ** 2 / (size[i]! * size[j]!);
      kin[i]! += alike;
      kin[j]! += alike;
    }
  return Array.from(kin, (x) => 1 / x);
}

/** The ratings (in natural units) that explain the results best when each build counts this much, looked for from `start`. */
function fit(table: readonly (readonly number[])[], counts: readonly number[], start: readonly number[]): number[] {
  const n = table.length;
  const w = counts.map((a) => counts.map((b) => FIGHTS * a * b));
  // It counts like the matchups do, or ten copies would be pulled ten times as hard as one.
  const pull = counts.map((c) => c / (SPREAD * UNIT) ** 2);
  let at: readonly number[] = start;
  // Newton's method; there's exactly one best answer. Half steps if a full one overshoots.
  const score = (x: readonly number[]) => {
    let sum = 0;
    for (let i = 0; i < n; i++) {
      sum -= (pull[i]! * x[i]! ** 2) / 2;
      for (let j = i + 1; j < n; j++) sum += w[i]![j]! * (table[i]![j]! * (x[i]! - x[j]!) - softplus(x[i]! - x[j]!));
    }
    return sum;
  };
  let now = score(at);
  for (let round = 0; round < 100; round++) {
    const push = at.map((x, i) => -pull[i]! * x);
    const m = at.map((_, i) => at.map((_, j) => (i === j ? pull[i]! : 0)));
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const p = chance(at[i]! - at[j]!);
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
  return [...at];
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
