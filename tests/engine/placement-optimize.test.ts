/** What Optimize does with the placement table, and its try-outs of the bag first. Apart from placement.test.ts because these fight for a minute: in two files they run side by side. */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { optimize } from '../../src/engine/optimize';
import { REAL_FROM, makePuzzle } from '../../src/engine/placement/puzzle';
import { puzzleEnemy, puzzleOptimize, puzzleResult } from '../../src/engine/placement/score';
import { TRYOUT, correct } from '../../src/engine/placement/tryouts';
import { Rng } from '../../src/engine/rng';

const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
const run = <T, R>(g: Generator<T, R>) => {
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value;
};
const seeds = ['daily-2026-12-29', 'a', 'b', 'c', 'd'];

describe('Optimize with the table', () => {
  const go = (seed: string, extra = {}) => {
    const p = makePuzzle(data, seed, { goal: 'damage' });
    return { p, r: run(optimize(data, p.profile, p.layout, [{ name: 'e', enemy: puzzleEnemy(data, p) }], { ...puzzleOptimize(p), seeds: 2, iterations: 24, ...extra })) };
  };

  it('fights the best arrangements by the table first, within the builds it was asked to try', () => {
    const { r } = go('a');
    const opening = r.candidates.filter((c) => c.change === 'rearrange the bag');
    expect(opening.map((c) => c.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(r.candidates.filter((c) => c.id > 0).length).toBeLessThanOrEqual(24 + 8); // the clean-up afterwards adds a few
    expect(go('a', { table: false }).r.candidates.some((c) => c.change === 'rearrange the bag')).toBe(false);
  });

  it('keeps every item, and 0 builds to try still only tests mine', () => {
    const { p, r } = go('b');
    const ids = (ps: readonly { item: string }[]) => ps.map((x) => x.item).sort();
    expect(ids(r.best.placements)).toEqual(ids(p.layout.placements));
    expect(go('b', { iterations: 0, cleanup: false }).r.candidates).toHaveLength(1);
  });

  it('beats the search without it on these puzzles', () => {
    const gains = seeds.map((s) => {
      const score = (table: boolean) => {
        const { p, r } = go(s, { table });
        return puzzleResult(data, p, r.best.placements, { fights: 6 });
      };
      return score(true) / score(false);
    });
    expect(gains.reduce((a, b) => a + b, 0) / gains.length).toBeGreaterThan(1.02);
  }, 180_000);
});

describe('trying the bag out first (owner, 2026-12-31: "im worried if the optimizer would try to value weapon damage more even if burn is a majority")', () => {
  it("corrects the table by how this bag's arrangements did, and leaves alone what they say nothing about", () => {
    // The table thinks the sword is the better target; in this bag it's the torch.
    const table = { gives: { glove: 0.01 }, pairs: { 'glove>sword': 0.1, 'glove>rock': 0.05 } };
    const rng = new Rng('tried');
    const tried = Array.from({ length: 40 }, () => {
      const [torch, sword] = [rng.int(2), rng.int(2)];
      return { c: { 'glove>torch': torch, 'glove>sword': sword }, y: 5 + 0.3 * torch + 0.02 * sword + 0.02 * (rng.next() - 0.5) };
    });
    const { gives, pairs } = correct(table, tried);
    expect(gives.glove! + pairs['glove>torch']!).toBeCloseTo(0.3, 1);
    expect(gives.glove! + pairs['glove>sword']!).toBeCloseTo(0.02, 1);
    expect(pairs['glove>rock']).toBe(0.05);
    expect(correct(table, [])).toBe(table);
  });

  // A table that has only ever seen weapon builds: links on weapons are all that counts.
  const weapons = [...data.items.values(), ...data.gear.values()].filter((d) => (d as { stats?: { damage?: unknown } }).stats?.damage).map((d) => d.id);
  const givers = [...data.items.values(), ...data.gear.values()].filter((d) => d.dots?.length).map((d) => d.id);
  const pairs = Object.fromEntries(givers.flatMap((g) => weapons.map((w) => [`${g}>${w}`, 0.2])));
  const biased = { ...data, placement: { ...data.placement!, damage: { gives: {}, pairs } } };

  it('a table that only knows weapon builds no longer spoils a Burn build', () => {
    const gains = ['burn-1', 'burn-2'].map((s) => {
      const burn = { ...data, real_builds: data.real_builds.filter((b) => b.name === 'Burn' || b.name.startsWith('Primal Flame')) };
      const p = makePuzzle(burn, s, { goal: 'damage', size: 'full' });
      const score = (tryouts: boolean) => {
        const r = run(optimize(biased, p.profile, p.layout, [{ name: 'e', enemy: puzzleEnemy(data, p) }], { ...puzzleOptimize(p), seeds: 40, iterations: 16, durationS: 10, cleanup: false, tryouts }));
        return puzzleResult(data, p, r.best.placements, { fights: 40 });
      };
      return score(true) / score(false);
    });
    expect(gains.reduce((a, b) => a + b, 0) / gains.length, gains.join()).toBeGreaterThan(1.05);
  }, 180_000);

  it('takes at most a tenth of the fights, on other luck than the search scores by, and not at all in the daily puzzles that were live before', () => {
    const seen = (seed: string, extra: object) => {
      const p = makePuzzle(data, seed, { goal: 'damage' });
      const jobs: { seed: number }[][] = [];
      const g = optimize(data, p.profile, p.layout, [{ name: 'e', enemy: puzzleEnemy(data, p) }], { ...puzzleOptimize(p), seeds: 20, iterations: 40, ...extra });
      for (let r = g.next(); !r.done; r = g.next()) if (r.value.request) jobs.push(r.value.request.jobs);
      return jobs;
    };
    const jobs = seen('r-9', {});
    const small = jobs.filter((j) => j.length === TRYOUT.fights);
    expect(small.length).toBeGreaterThanOrEqual(TRYOUT.round);
    expect(small.flat().length).toBeLessThanOrEqual(0.1 * 40 * 20);
    expect(small.flat().every((j) => j.seed > 20)).toBe(true);
    // Too short a search to spare the fights.
    expect(seen('r-9', { iterations: 6 }).every((j) => j.length === 20)).toBe(true);
    expect(['daily-2026-12-31', REAL_FROM, 'r-1'].map((s) => puzzleOptimize({ ...makePuzzle(data, 'r-9', { goal: 'damage' }), seed: s }).tryouts)).toEqual([false, true, true]);
  }, 180_000);
});

it("Optimize's search has 100 fights an arrangement (owner, 2026-12-30), except in daily puzzles that were live before", () => {
  const seeds = (seed: string) => puzzleOptimize(makePuzzle(data, seed)).seeds;
  expect(['daily-2026-12-31', 'r-1'].map(seeds)).toEqual([100, 100]);
  expect(['daily-2026-12-29', 'daily-2026-12-30'].map(seeds)).toEqual([8, 8]);
});
