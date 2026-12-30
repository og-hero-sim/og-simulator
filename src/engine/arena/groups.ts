/**
 * How strong builds are against a whole league, and how much each opponent counts in that.
 *
 * Kinds (the owner, 2026-12-29: "builds that all lose to the same thing get
 * grouped down into a lower weighting when testing against the mass meta builds. This prevents a hard counter to a common
 * build from seeming super god").
 *
 * Two builds are alike as far as the same builds beat them, equally hard: the overlap of what they lose to, 0 to 1. A build
 * counts 1 / (itself + how alike every other opponent is), so ten builds with one weakness count as much as one build.
 * The build being tested is one of the things they can lose to: that's how its own easy prey becomes one group.
 */

/** What a build loses to: by opponent, how badly (0 = wins half or more, 1 = never wins). */
export type Losses = Readonly<Record<string, number>>;
const loss = (won: number) => Math.max(0, 1 - 2 * won);

/** From a build's win shares (0 to 1) against others, by any name for each. */
export const lossesOf = (won: Readonly<Record<string, number>>): Losses =>
  Object.fromEntries(Object.entries(won).flatMap(([k, w]) => (loss(w) > 0 ? [[k, loss(w)]] : [])));

function alike(a: Losses, b: Losses): number {
  let both = 0;
  let all = 0;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    both += Math.min(a[k] ?? 0, b[k] ?? 0);
    all += Math.max(a[k] ?? 0, b[k] ?? 0);
  }
  return all ? both / all : 0;
}

/** How much each opponent counts for a build that wins `won` (0 to 1) against them; `losses` = what else each of them loses to. */
export function groupWeights(won: readonly number[], losses: readonly Losses[]): number[] {
  const full = losses.map((l, i): Losses => ({ ...l, ' me': loss(1 - won[i]!) }));
  return full.map((a, i) => 1 / full.reduce((sum, b, j) => sum + (i === j ? 1 : alike(a, b)), 0));
}

/** Even the worst build is worth a little, so there's always something to beat. */
const LEAST = 0.02;

/** The average win share (0 to 1): each opponent counts by its own rating (`worth`, 1 when left out), and builds with the same weakness share their weight. */
export function fieldAverage(won: readonly number[], losses: readonly Losses[], worth: readonly number[] = []): number {
  const w = groupWeights(won, losses).map((x, i) => x * Math.max(LEAST, worth[i] ?? 1));
  const total = w.reduce((a, b) => a + b, 0);
  return total ? won.reduce((a, x, i) => a + x * w[i]!, 0) / total : 0;
}

/**
 * Every build's rating (0 to 1) from a table of win shares, row against column (the owner, 2026-12-29: "a dynamic elo system like
 * what I think osu has. Like each build you beat gives some score based on how strong it is against the rest of the meta. And then
 * when an old build gets worse because we plug in its counters, the builds that beat it get worse too"). A build's rating is what it
 * wins on average, each opponent counting by its own rating; that goes round until nothing changes. Nothing is remembered from
 * before, so a new build in the table moves everyone it should. `real` (0 to 1, realism.ts): what each rating is multiplied by, so a
 * build nobody can put together is worth little, and so is beating it. (Real Elo wouldn't: when everyone has fought everyone, it only counts wins.)
 */
export function ratingsOf(table: readonly (readonly number[])[], real: readonly number[] = []): number[] {
  const n = table.length;
  const others = table.map((_, i) => table.map((_, j) => j).filter((j) => j !== i));
  const won = others.map((js, i) => js.map((j) => table[i]![j]!));
  const kin = others.map((js, i) => groupWeights(won[i]!, js.map((j) => lossesOf(Object.fromEntries(js.filter((k) => k !== j).map((k) => [k, table[j]![k]!]))))));
  let at: number[] = Array(n).fill(1);
  for (let round = 0; round < 200; round++) {
    const next = others.map((js, i) => {
      const w = js.map((j, k) => kin[i]![k]! * Math.max(LEAST, at[j]!));
      const total = w.reduce((a, b) => a + b, 0);
      return total ? ((real[i] ?? 1) * won[i]!.reduce((a, x, k) => a + x * w[k]!, 0)) / total : 0;
    });
    const moved = Math.max(0, ...next.map((x, i) => Math.abs(x - at[i]!)));
    // Halfway each time: three builds that beat each other in a circle would go round for ever.
    at = next.map((x, i) => (x + at[i]!) / 2);
    if (moved < 1e-6) break;
  }
  return at;
}

/** As it's shown: 0 to 1000. */
export const shownRating = (x: number): number => Math.round(1000 * x);
