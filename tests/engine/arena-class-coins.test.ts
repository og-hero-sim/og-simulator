/** The suggested most a build should cost, by class (owner, 2026-12-30: "a suggested max coin limit ish for each class", "not a hard limit tho"). */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type ArenaEntry, RANDOM, entryIssues, fromArenaBuild, limitsOf } from '../../src/engine/arena/league';
import { askFirst, costOf, realismOf, realismText, suggestedCoins, tooDear } from '../../src/engine/arena/realism';
import { loadGameDataFromDir } from '../../src/engine/loader-node';

const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
const master = limitsOf(data, 'master')!;

describe('suggested coins', () => {
  it("are what a good player brings home with the class's best 1 in 10 builds", () => {
    const got: Record<string, number[]> = {};
    const luckiest: Record<string, number> = {};
    const add = (league: string, e: ArenaEntry) => {
      const r = realismOf(data, limitsOf(data, league)!, e);
      const cls = data.heroes.get(e.hero)!.class;
      luckiest[cls] = Math.max(luckiest[cls] ?? 0, r.cost * r.shares[0]!);
      if (r.cost >= 100) (got[data.heroes.get(e.hero)!.class] ??= []).push(r.max);
    };
    for (const b of data.arena_builds) if (!b.gone && b.league !== RANDOM) add(b.league, fromArenaBuild(b));
    for (const b of data.strong_builds) {
      const placements = b.bag.map((p, i) => ({ id: `p${i}`, item: p.split(' ')[0]!, x: 0, y: 0, rotation: 0 as const, supply: false }));
      add('master', { hero: b.hero, gear: { weapon: null, shield: null, rings: [], gloves: [] }, mythic: [], links: [], pets: ['mimic'], placements });
    }
    for (const [cls, coins] of Object.entries(data.arena!.rules.class_coins)) {
      const xs = got[cls]!.sort((a, b) => a - b);
      expect(Math.abs(xs[Math.floor(0.9 * (xs.length - 1))]! - coins), `${cls}: ${xs.join(' ')}. Set class_coins in data/arena_leagues.yaml again`).toBeLessThanOrEqual(8);
    }
    // What the ladder refuses is more than any trip ever brought home.
    expect(data.arena!.rules.coins_most).toBeGreaterThan(Math.max(...Object.values(luckiest)));
  }, 60_000);

  it('are said with the cost, and a build above them is still allowed', () => {
    const b = data.arena_builds.find((x) => x.league === 'master' && realismOf(data, master, fromArenaBuild(x)).cost > suggestedCoins(data, x.hero))!;
    const e = fromArenaBuild(b);
    expect(realismText(data, realismOf(data, master, e))).toContain(`Aim for about ${suggestedCoins(data, e.hero)} coins or less with this class.`);
    expect(entryIssues(data, master, e)).toEqual([]);
  });

  // The owner, 2026-12-30: "if its below 5% add a confirm before adding and if the coin cost is impossible by your understanding mr claude, block that shit".
  it('refuse a price no run can pay, and ask about a build hardly any run gets', () => {
    const bag = (item: string, n: number): ArenaEntry => ({ hero: 'mage', gear: { weapon: null, shield: null, rings: [], gloves: [] }, mythic: [], links: [], pets: ['mimic'], placements: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, item, x: 0, y: 0, rotation: 0 as const, supply: false })) });
    const value = data.items.get('dragon_knight')!.value;
    const over = bag('dragon_knight', Math.ceil(211 / value));
    expect(costOf(data, master, over)).toBeGreaterThanOrEqual(211);
    expect(tooDear(data, master, over)).toMatch(/^it costs \d+ coins, and a run can't bring in more than about 160$/);
    const close = bag('dragon_knight', Math.floor(160 / value));
    expect(tooDear(data, master, close)).toBeNull();
    expect(askFirst(data, realismOf(data, master, close))).toBe(true);
    const cheap = bag('torch', 2);
    expect(realismOf(data, master, cheap).chance).toBe(1);
    expect(askFirst(data, realismOf(data, master, cheap))).toBe(false);
  });
});
