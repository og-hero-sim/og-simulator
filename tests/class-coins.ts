/** What the tests of suggested coins share (tests/engine/arena-class-coins*.test.ts). */
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { type ArenaEntry, type Limits, RANDOM, fromArenaBuild, limitsOf } from '../src/engine/arena/league';
import { realismOf } from '../src/engine/arena/realism';
import { loadGameDataFromDir } from '../src/engine/loader-node';

export const { data } = loadGameDataFromDir(join(__dirname, '../data'));
export const rules = data.arena!.rules;
export const master = limitsOf(data, 'master')!;
export const withMimic = (stars: number): Limits => ({ ...master, pet: (id) => (id === 'mimic' ? stars : master.pet(id)) });
export const without = (e: ArenaEntry): ArenaEntry => ({ ...e, pets: e.pets.filter((p) => p !== 'mimic') });
export const bag = (item: string, n: number, hero = 'mage'): ArenaEntry => ({ hero, gear: { weapon: null, shield: null, rings: [], gloves: [] }, mythic: [], links: [], pets: ['mimic'], placements: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, item, x: 0, y: 0, rotation: 0 as const, supply: false })) });

/** A test for each Mimic level (null: no Mimic). They take seconds each, so the levels are spread over two files. */
export const coinsWithMimic = (levels: (number | null)[]) => it.each(levels)("with a Mimic at %s stars are what a good player brings home with the class's best 1 in 10 builds", (stars) => {
  const got: Record<string, number[]> = {};
  let luckiest = 0;
  const add = (e: ArenaEntry, limits: Limits, counts: boolean) => {
    const r = realismOf(data, { ...limits, pet: (id) => (id === 'mimic' ? (stars ?? 0) : limits.pet(id)) }, stars === null ? without(e) : e);
    luckiest = Math.max(luckiest, r.cost * r.shares[0]!);
    if (counts && r.cost >= 100) (got[data.heroes.get(e.hero)!.class] ??= []).push(r.max);
  };
  // The league builds are made to stay under these numbers, so they say nothing about them.
  for (const b of data.arena_builds) if (!b.gone && b.league !== RANDOM) add(fromArenaBuild(b), limitsOf(data, b.league)!, false);
  for (const b of data.strong_builds) add({ ...bag('torch', 0, b.hero), placements: b.bag.map((p, i) => ({ id: `p${i}`, item: p.split(' ')[0]!, x: 0, y: 0, rotation: 0 as const, supply: false })) }, master, true);
  const at = (t: { without: number; by_stars: number[] }) => (stars === null ? t.without : t.by_stars[stars]!);
  for (const [cls, coins] of Object.entries(rules.class_coins)) {
    const xs = got[cls]!.sort((a, b) => a - b);
    expect(Math.abs(xs[Math.floor(0.9 * (xs.length - 1))]! - at(coins)), `${cls}: ${xs.join(' ')}. Set class_coins in data/arena_leagues.yaml again`).toBeLessThanOrEqual(8);
  }
  // What's refused is more than any trip ever brought home.
  expect(at(rules.coins_most)).toBeGreaterThan(luckiest);
}, 60_000);
