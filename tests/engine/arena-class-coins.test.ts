/** What a build should and can cost, by class and Mimic stars (owner, 2026-12-30: "a suggested max coin limit ish for each class"; 2026-12-31: "the coin cost needs to be dependent on the build's mimic level bro"). */
import { describe, expect, it } from 'vitest';
import { decodeArena, encodeArena } from '../../src/engine/arena/code';
import { entryIssues, fromArenaBuild, leagueList, limitsOf } from '../../src/engine/arena/league';
import { arenaPuzzle } from '../../src/engine/arena/puzzle';
import { askFirst, costOf, playIssues, realismOf, realismText, suggestedCoins, tooDear } from '../../src/engine/arena/realism';
import { standings } from '../../src/engine/arena/standings';
import { bag, coinsWithMimic, data, master, rules, withMimic, without } from '../class-coins';

describe('suggested coins', () => {
  coinsWithMimic([null, 0, 1, 2]); // the others: arena-class-coins-2.test.ts

  const none = { weapon: null, shield: null, rings: [], gloves: [] };
  it("go by the build's own Mimic, and a build above them is still allowed", () => {
    const { ranger, wizard } = rules.class_coins;
    expect(suggestedCoins(data, withMimic(5), { hero: 'mage', pets: ['mimic'], gear: none, placements: [] })).toBe(wizard.by_stars[5]);
    expect(suggestedCoins(data, withMimic(4), { hero: 'mage', pets: ['mimic'], gear: none, placements: [] })).toBe(wizard.by_stars[4]);
    expect(suggestedCoins(data, withMimic(5), { hero: 'mage', pets: [], gear: none, placements: [] })).toBe(wizard.without);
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
