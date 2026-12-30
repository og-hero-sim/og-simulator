/** Chess ratings for the build ladder (the owner, 2026-12-30: "an elo system like chess where its 10x skill logarithmic about 400 points", "top builds land around 2500"). */
import { describe, expect, it } from 'vitest';
import { GRANDMASTER, eloOf, winChance } from '../../src/engine/arena/elo';

/** Every build wins against every other one as often as these ratings say. */
const tableOf = (at: readonly number[]) => at.map((a, i) => at.map((b, j) => (i === j ? 0.5 : winChance(a - b))));
const avg = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

describe('Elo', () => {
  it('is 10 wins for each loss per 400 points', () => {
    expect(winChance(400) / winChance(-400)).toBeCloseTo(10);
    expect(winChance(800) / winChance(-800)).toBeCloseTo(100);
    expect(winChance(0)).toBe(0.5);
  });

  it('finds the ratings behind the results, as exactly at the bottom as at the top, with the top around 2500', () => {
    const real = [2600, 2550, 2500, 2450, 2400, 2100, 1900, 1750, 1600, 1500, 1420, 1340, 1300, 1250, 1200];
    const got = eloOf(tableOf(real));
    expect(avg(got.slice(0, 5))).toBeCloseTo(GRANDMASTER);
    got.forEach((x, i) => expect(Math.abs(x - real[i]!)).toBeLessThan(25));
    // Where the old rating showed all of these as about 10 of 1000.
    expect(got[10]! - got[14]!).toBeGreaterThan(200);
  });

  it('tells low builds apart that lose every fight against the top, and keeps a build that always wins in reach', () => {
    const low = [0.5, 0.7, 0.9];
    // 5 strong builds, 3 weak ones that never win against them.
    const t = Array.from({ length: 8 }, (_, i) => Array.from({ length: 8 }, (_, j) => (i === j ? 0.5 : i < 5 && j < 5 ? 0.5 : i < 5 ? 1 : j < 5 ? 0 : i < j ? low[j - i]! : 1 - low[i - j]!)));
    const got = eloOf(t);
    expect(got.every(Number.isFinite)).toBe(true);
    expect(got[5]! - got[6]!).toBeGreaterThan(80);
    expect(got[6]! - got[7]!).toBeGreaterThan(80);
    expect(got[0]! - got[5]!).toBeGreaterThan(400);
    expect(got[0]! - got[7]!).toBeLessThan(4000);
    const two = eloOf([[0.5, 1], [0, 0.5]]);
    expect(two[0]).toBeCloseTo(GRANDMASTER);
    expect(two[0]! - two[1]!).toBeGreaterThan(400);
  });

  it("doesn't care about the order, or how many copies of an easy win there are", () => {
    const real = [2500, 2300, 2000, 1500, 1400];
    const t = tableOf(real);
    const back = [4, 2, 0, 3, 1];
    const got = eloOf(t);
    eloOf(back.map((i) => back.map((j) => t[i]![j]!))).forEach((x, k) => expect(x).toBeCloseTo(got[back[k]!]!, 3));
    const more = eloOf(tableOf([...real, 1390, 1385, 1380, 1375]));
    // The top is measured on 3 builds here instead of 2, so compare what's between them.
    expect(Math.abs(more[0]! - more[1]! - (got[0]! - got[1]!))).toBeLessThan(25);
  });

  it('works 200 builds out in a moment', () => {
    const from = performance.now();
    eloOf(tableOf(Array.from({ length: 200 }, (_, i) => 2500 - 7 * i)));
    expect(performance.now() - from).toBeLessThan(5000);
  });
});
