/** What a build should and can cost, by class and Mimic stars (owner, 2026-12-30: "a suggested max coin limit ish for each class"; 2026-12-31: "the coin cost needs to be dependent on the build's mimic level bro"). */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeArena, encodeArena } from '../../src/engine/arena/code';
import { type ArenaEntry, type Limits, RANDOM, entryIssues, fromArenaBuild, leagueList, limitsOf } from '../../src/engine/arena/league';
import { arenaPuzzle } from '../../src/engine/arena/puzzle';
import { askFirst, costOf, playIssues, realismOf, realismText, suggestedCoins, tooDear } from '../../src/engine/arena/realism';
import { standings } from '../../src/engine/arena/standings';
import { loadGameDataFromDir } from '../../src/engine/loader-node';

const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
const rules = data.arena!.rules;
const master = limitsOf(data, 'master')!;
const withMimic = (stars: number): Limits => ({ ...master, pet: (id) => (id === 'mimic' ? stars : master.pet(id)) });
const without = (e: ArenaEntry): ArenaEntry => ({ ...e, pets: e.pets.filter((p) => p !== 'mimic') });
const bag = (item: string, n: number, hero = 'mage'): ArenaEntry => ({ hero, gear: { weapon: null, shield: null, rings: [], gloves: [] }, mythic: [], links: [], pets: ['mimic'], placements: Array.from({ length: n }, (_, i) => ({ id: `p${i}`, item, x: 0, y: 0, rotation: 0 as const, supply: false })) });

describe('suggested coins', () => {
  it.each([null, 0, 1, 2, 3, 4, 5])("with a Mimic at %s stars are what a good player brings home with the class's best 1 in 10 builds", (stars) => {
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

  it("go by the build's own Mimic, and a build above them is still allowed", () => {
    const { ranger, wizard } = rules.class_coins;
    expect(suggestedCoins(data, withMimic(5), { hero: 'mage', pets: ['mimic'] })).toBe(wizard.by_stars[5]);
    expect(suggestedCoins(data, withMimic(4), { hero: 'mage', pets: ['mimic'] })).toBe(wizard.by_stars[4]);
    expect(suggestedCoins(data, withMimic(5), { hero: 'mage', pets: [] })).toBe(wizard.without);
    expect(ranger.by_stars[5]).toBeGreaterThan(ranger.by_stars[4]!);
    const value = data.items.get('dragon_knight')!.value;
    const over = bag('dragon_knight', Math.floor(wizard.by_stars[5]! / value) + 1);
    expect(realismText(data, realismOf(data, master, over))).toContain(`Aim for about ${wizard.by_stars[5]} coins or less with this class and a 5★ Mimic.`);
    expect(realismText(data, realismOf(data, master, without(over)))).toContain(`Aim for about ${wizard.without} coins or less with this class and no Mimic.`);
    expect(tooDear(data, master, over)).toBeNull();
  });

  // The owner, 2026-12-30: "if its below 5% add a confirm before adding and if the coin cost is impossible by your understanding mr claude, block that shit".
  it('refuse a price no run can pay with that Mimic, and ask about a build hardly any run gets', () => {
    const value = data.items.get('dragon_knight')!.value;
    const over = bag('dragon_knight', Math.ceil(211 / value));
    const { by_stars, without: none } = rules.coins_most;
    expect(tooDear(data, master, over)).toBe(`it costs ${costOf(data, master, over)} coins, and a run with a 5★ Mimic can't bring in more than about ${by_stars[5]}`);
    const close = bag('dragon_knight', Math.floor(by_stars[5]! / value));
    expect(costOf(data, master, close)).toBeGreaterThan(by_stars[3]!);
    expect(tooDear(data, master, close)).toBeNull();
    expect(tooDear(data, withMimic(3), close)).toContain(`a 3★ Mimic can't bring in more than about ${by_stars[3]}`);
    expect(tooDear(data, master, without(close))).toContain(`no Mimic can't bring in more than about ${none}`);
    expect(askFirst(data, realismOf(data, master, close))).toBe(true);
    const cheap = bag('torch', 2);
    expect(realismOf(data, master, cheap).chance).toBe(1);
    expect(askFirst(data, realismOf(data, master, cheap))).toBe(false);
  });
});

// The owner, 2026-12-31: "these need to be added for puzzles, enemy bot builds that you made before, and ladder builds".
describe('in the puzzles and leagues', () => {
  it("the simulator's own builds never cost more than what's suggested, players' never more than a run can pay", () => {
    for (const { id } of leagueList(data)) {
      const l = limitsOf(data, id)!;
      for (const b of data.arena_builds.filter((x) => x.league === id && !x.gone)) {
        const e = fromArenaBuild(b);
        if (b.by) expect(tooDear(data, l, e), `${id} ${b.hero} ${b.name}`).toBeNull();
        else expect(costOf(data, l, e), `${id} ${b.hero} ${b.name}`).toBeLessThanOrEqual(suggestedCoins(data, l, e));
      }
    }
  });

  it("a build no run can pay isn't a valid entry, and joins no league", () => {
    const p = arenaPuzzle(data, 'arena-master-2027-01-05')!;
    const e = p.target.entry;
    expect(playIssues(data, p.limits, e)).toEqual([]);
    expect(decodeArena(data, encodeArena(p, e)).ok).toBe(true);
    const cost = costOf(data, p.limits, e);
    const strict = { ...data, arena: { ...data.arena!, rules: { ...rules, coins_most: { without: cost - 1, by_stars: [cost - 1] } } } };
    expect(entryIssues(strict, p.limits, e)).toEqual([]);
    expect(playIssues(strict, p.limits, e)).toEqual([expect.stringMatching(/^This can't be sent in: it costs \d+ coins, and a run with a 5★ Mimic can't bring in more/)]);
    expect(standings(strict, 'master', [{ entry: e, by: 'Someone' }], { fights: 2 })).toEqual([]);
    const cheap = { ...data, arena: { ...data.arena!, rules: { ...rules, class_coins: { warrior: { without: 1, by_stars: [1] }, ranger: { without: 1, by_stars: [1] }, wizard: { without: 1, by_stars: [1] } } } } };
    expect(standings(cheap, 'master', [{ entry: e }], { fights: 2 })).toEqual([]);
    expect(standings(cheap, 'master', [{ entry: e, by: 'Someone' }], { fights: 2 })).toHaveLength(1);
  });
});
