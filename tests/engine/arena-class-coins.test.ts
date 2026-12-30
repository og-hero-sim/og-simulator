/** The suggested most a build should cost, by class (owner, 2026-12-30: "a suggested max coin limit ish for each class", "not a hard limit tho"). */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type ArenaEntry, RANDOM, entryIssues, fromArenaBuild, limitsOf } from '../../src/engine/arena/league';
import { realismOf, realismText, suggestedCoins } from '../../src/engine/arena/realism';
import { loadGameDataFromDir } from '../../src/engine/loader-node';

const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
const master = limitsOf(data, 'master')!;

describe('suggested coins', () => {
  it("are what a good player brings home with the class's best 1 in 10 builds", () => {
    const got: Record<string, number[]> = {};
    const add = (league: string, e: ArenaEntry) => {
      const r = realismOf(data, limitsOf(data, league)!, e);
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
  }, 60_000);

  it('are said with the cost, and a build above them is still allowed', () => {
    const b = data.arena_builds.find((x) => x.league === 'master' && realismOf(data, master, fromArenaBuild(x)).cost > suggestedCoins(data, x.hero))!;
    const e = fromArenaBuild(b);
    expect(realismText(data, realismOf(data, master, e))).toContain(`Aim for about ${suggestedCoins(data, e.hero)} coins or less with this class.`);
    expect(entryIssues(data, master, e)).toEqual([]);
  });
});
