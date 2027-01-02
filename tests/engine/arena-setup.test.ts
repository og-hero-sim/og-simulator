/** Blessings and skins in the arena puzzles (owner, 2026-12-30: "can't pick blessings or skins in the arena puzzle"). */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeEntry, encodeEntry } from '../../src/engine/arena/code';
import { type ArenaEntry, blessingChoices, blessingOf, entryIssues, entryOf, fromArenaBuild, keepSetup, limitsOf, loadoutOf, profileOf, sideOf, soldGear, skinChoices } from '../../src/engine/arena/league';
import { costOf, priceOf, realismOf, realismText, sacrificeOf, suggestedCoins, tooDear } from '../../src/engine/arena/realism';
import { describe as describeBuild } from '../../src/engine/arena/standings';
import { runBattle } from '../../src/engine/combat/battle';
import { activeSkins } from '../../src/engine/combat/skillSources';
import { wantedSpawns } from '../../src/engine/combat/spawns';
import { basicStats, computeAccountStats } from '../../src/engine/accountStats';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { opponentOf } from '../../src/engine/placement/score';
import { CODE_TABLE } from '../../src/engine/saves/codeTable';

const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
const limits = (l: string, seed?: string) => limitsOf(data, l, seed)!;
const bare = (hero: string): ArenaEntry => ({ hero, gear: { weapon: null, shield: null, rings: [], gloves: [] }, mythic: [], pets: [], links: [], placements: [] });
const issues = (e: ArenaEntry, l = 'master') => entryIssues(data, limits(l), e);

describe('blessings', () => {
  it("come in the league's best rarity, in the middle of its range; a fixed one has its one value", () => {
    expect(blessingOf(data, limits('master'), 'all_dmg')).toEqual({ id: 'all_dmg', rarity: 'mythic', value: 17.5 });
    expect(blessingOf(data, limits('diamond'), 'all_dmg')).toEqual({ id: 'all_dmg', rarity: 'legendary', value: 12.5 });
    expect(blessingOf(data, limits('platinum'), 'rose_spike_dmg')).toEqual({ id: 'rose_spike_dmg', rarity: 'epic', value: 15 });
    expect(blessingOf(data, limits('platinum'), 'rose_parting_rose')).toBeNull();
  });

  it('count in the fight: a stat, and HP', () => {
    const [lim, e] = [limits('master'), { ...bare('rose'), blessings: ['all_dmg', 'all_dmg', 'hp'] }];
    const stat = (x: ArenaEntry) => computeAccountStats(data, profileOf(data, lim, x), x.hero).detailed.all_dmg_increase ?? 0;
    expect(stat(e) - stat(bare('rose'))).toBeCloseTo(35);
    expect(profileOf(data, lim, e).basic_stats.hp).toBe(1_125_000);
    expect(profileOf(data, lim, bare('rose')).basic_stats.hp).toBe('1M');
  });

  it('come on top of an account with the HP, ATK and Initial Block of real ones, times 20 in the fight', () => {
    // Two real accounts: ATK 16.9% and 16.6% of the HP, Initial Block 24.9% and 30.4%.
    for (const league of ['master', 'diamond', 'platinum']) {
      const p = profileOf(data, limits(league), bare('rose'));
      const { hp, atk, initialBlock } = basicStats(data, p);
      expect(atk / hp, league).toBeGreaterThan(0.165);
      expect(atk / hp, league).toBeLessThan(0.17);
      expect(initialBlock / hp, league).toBeGreaterThan(0.249);
      expect(initialBlock / hp, league).toBeLessThan(0.305);
    }
    // Two empty bags in an arena fight: 1M HP and 277K Block each, times 20.
    const side = sideOf(data, limits('master'), bare('rose'));
    const fight = runBattle(loadoutOf(data, side), [opponentOf(side.profile, side.layout, 'Foe')], { mode: 'arena', seed: 1, durationS: 1 });
    for (const who of [fight.player, fight.enemy]) expect([who.maxHp, who.block]).toEqual([20_000_000, 5_540_000]);
  });

  it("are refused when there are too many, a unique one is there twice, it's another hero's, or it's too rare", () => {
    expect(issues({ ...bare('rose'), blessings: ['all_dmg', 'all_dmg', 'all_dmg', 'all_dmg', 'rose_parting_rose'] })).toEqual([]);
    expect(issues({ ...bare('rose'), blessings: Array(6).fill('all_dmg') as string[] })).toEqual(['Rose has 6 blessings; the maximum is 5.']);
    expect(issues({ ...bare('rose'), blessings: ['rose_parting_rose', 'rose_parting_rose'] })).toEqual(['Rose has Parting Rose more than once (at most one of each unique blessing).']);
    expect(issues({ ...bare('rose'), blessings: ['bow_weapon_dmg'] })[0]).toMatch(/can't have the blessing/);
    expect(issues({ ...bare('rose'), blessings: ['rose_parting_rose'] }, 'platinum')[0]).toMatch(/too rare for Platinum/);
  });
});

describe('skins', () => {
  it("have the league's stars; a quest of the run counts as done, one about the bag needs the bag", () => {
    const on = (e: ArenaEntry, l = 'master') => activeSkins(loadoutOf(data, sideOf(data, limits(l), e))).map((s) => [s.skin.id, s.stars]);
    expect(on({ ...bare('raven'), skins: ['raven_apostle_of_death'] })).toEqual([['raven_apostle_of_death', 5]]);
    expect(on({ ...bare('raven'), skins: ['raven_apostle_of_death'] }, 'platinum')).toEqual([['raven_apostle_of_death', 0]]);
    const rose = { ...bare('rose'), skins: ['rose_eternal_red_moon'] };
    expect(on(rose)).toEqual([]);
    expect(wantedSpawns(loadoutOf(data, sideOf(data, limits('master'), rose))).size).toBe(0);
  });

  it('whose quest takes items cost those too, only for a bag the skin does something for (owner, 2026-12-30: "consider the cost of the armor sacrifice")', () => {
    const at = (items: string[], skins: string[]) => realismOf(data, limits('master'), { ...bare('rose'), skins, placements: items.map((item, i) => ({ id: `p${i}`, item, x: 0, y: 0, rotation: 0 as const, supply: false })) });
    const sword = ['red_rose_rapier', 'mithril_shield', 'greatsword', 'lance'];
    const [without, withSkin] = [at(sword, []), at(sword, ['rebecca_red_sun'])];
    // The 8 slots of the owner's screenshot: three Plate Armors (2x2, 4 coins) and a Plate Helmet (one slot, 3 coins) are the cheapest.
    const taken = sacrificeOf(data, limits('master'), { ...bare('rose'), skins: ['rebecca_red_sun'], placements: [{ id: 'p', item: 'red_rose_rapier', x: 0, y: 0, rotation: 0, supply: false }] })!;
    expect([...taken.cheapest].sort()).toEqual(['plate_armor', 'plate_armor', 'plate_armor', 'plate_helmet']);
    expect(withSkin.sacrificed).toBe(15);
    // Laid one after the other they finish it, and then nothing more is of use.
    const done = taken.cheapest.reduce((at, id) => taken.put(at, id)!, taken.start);
    expect(taken.left(done)).toBe(0);
    expect(taken.put(done, 'plate_helmet')).toBeNull();
    expect(taken.put(taken.start, 'greatsword')).toBeNull();
    expect(withSkin.cost).toBe(without.cost + withSkin.sacrificed);
    expect(withSkin.share).toBeLessThan(without.share);
    expect(realismText(data, withSkin)).toContain(`(items ${without.cost}, +15 for what a skin's quest takes)`);
    // No Legendary Sword: the skin does nothing, so nobody pays for it.
    expect(at(sword.slice(1), ['rebecca_red_sun'])).toEqual(at(sword.slice(1), []));
  });

  it("Dream Eater's creatures can be sold once its quest is done, so the bag doesn't need them and nothing is added (owner, 2026-12-30)", () => {
    const e = { ...bare('trixie'), skins: ['trixie_dream_eater'] };
    expect(activeSkins(loadoutOf(data, sideOf(data, limits('master'), e))).map((s) => s.skin.id)).toEqual(['trixie_dream_eater']);
    expect(realismOf(data, limits('master'), e).sacrificed).toBe(0);
  });

  it("gear that isn't in the bag is sold for 1 coin each, and the build can cost that much more (the owner, 2027-01-01)", () => {
    const l = limits('master');
    const gear = { weapon: 'staff_of_vitality', shield: 'celestial_shield', rings: ['ring_of_chaotic_spikes', 'ring_of_chaotic_spikes'], gloves: ['clerics_gloves', 'forest_keepers_gloves'] };
    const at = (ids: string[]) => ({ ...bare('rose'), pets: ['mimic'], gear, placements: ids.map((item, i) => ({ id: `p${i}`, item, x: i % 8, y: 2 * Math.floor(i / 8), rotation: 0 as const, supply: false })) });
    const all = [gear.weapon, gear.shield, ...gear.rings, ...gear.gloves, 'rock'];
    const [full, one, both] = [at(all), at(all.filter((_, i) => i !== 2)), at(all.filter((id) => !gear.rings.includes(id)))];
    expect([full, one, both].map(soldGear)).toEqual([[], [3], [2, 3]]);
    const price = (e: ArenaEntry) => suggestedCoins(data, l, e);
    expect([price(one), price(both)]).toEqual([price(full) + 1, price(full) + 2]);
    // The cost itself stays: the coins count once.
    expect(costOf(data, l, both)).toBe(costOf(data, l, full));
    const [a, b] = [realismOf(data, l, full), realismOf(data, l, both)];
    expect(b.coins).toBe(a.coins + 2);
    expect(b.earns).toBe('a 5★ Mimic and 2 pieces of gear sold');
    const dear = { ...both, placements: [...both.placements, ...Array.from({ length: 30 }, (_, i) => ({ id: `d${i}`, item: 'dragon_knight', x: 0, y: 0, rotation: 0 as const, supply: false }))] };
    expect(tooDear(data, l, dear)).toMatch(/with a 5★ Mimic and 2 pieces of gear sold can't bring in more than about 192$/);
  });

  it("are refused when the hero can't use them, twice, or more than two", () => {
    expect(issues({ ...bare('rose'), skins: ['raven_apostle_of_death'] })[0]).toMatch(/can't use the skin/);
    expect(issues({ ...bare('rose'), skins: ['darkan_holy_night_wolf', 'darkan_holy_night_wolf'] })).toEqual(['Only 2 different skins.']);
    expect(skinChoices(data, 'rose').some((s) => !s.skill || s.enemy_only)).toBe(false);
  });

  it('that give coins make a build more realistic, and the text says so', () => {
    const placements = ['mithril_shield', 'mithril_helmet', 'greatsword', 'lance', 'steak', 'plate_helmet'].map((item, i) => ({ id: `p${i}`, item, x: 0, y: 0, rotation: 0 as const, supply: false }));
    const [without, withCoins] = [[], ['meow_mage_cool_splash']].map((skins) => realismOf(data, limits('master'), { ...bare('rose'), placements, skins }));
    expect([without!.coins, withCoins!.coins]).toEqual([52, 67]);
    expect(withCoins!.share).toBeGreaterThan(without!.share);
    expect(realismText(data, withCoins!)).toContain('67 coins');
  });

  it('that give coins make a build cheaper by as much (the owner, 2027-01-01: "You aren\'t accounting for skins that give coins in the total coin cost")', () => {
    const e = (skins: string[]) => ({ ...bare('rose'), skins, placements: ['greatsword', 'lance'].map((item, i) => ({ id: `p${i}`, item, x: 2 * i, y: 0, rotation: 0 as const, supply: false })) });
    const plain = costOf(data, limits('master'), e([]));
    const coins = data.skins.get('meow_mage_cool_splash')!.shop_coins!;
    for (const league of ['platinum', 'diamond', 'master']) {
      const l = limits(league);
      expect(priceOf(data, l, e(['meow_mage_cool_splash'])), league).toMatchObject({ items: plain, given: coins[l.skin('meow_mage_cool_splash')], cost: plain - coins[l.skin('meow_mage_cool_splash')]! });
    }
    expect(realismText(data, realismOf(data, limits('master'), e(['meow_mage_cool_splash'])))).toContain(`(items ${plain}, -15 from its skins)`);
    // Never below nothing.
    expect(costOf(data, limits('master'), { ...e(['meow_mage_cool_splash']), placements: [] })).toBe(0);
  });

  it('that put items in the bag: the ones with no room there are sold (the owner, 2027-01-01: "selling blood moon familiar for 1 coin each if they aren\'t useful in the build")', () => {
    const entry = (cells: number) => {
      const room = loadoutOf(data, sideOf(data, limits('master'), bare('rose'))).bag;
      const at = Array.from({ length: room.width * room.height }, (_, i) => ({ x: i % room.width, y: Math.floor(i / room.width) })).slice(0, cells);
      return { ...bare('rose'), skins: ['rose_eternal_red_moon'], placements: at.map((c, i) => ({ id: `p${i}`, item: 'rock', ...c, rotation: 0 as const, supply: false })) };
    };
    const { width, height } = loadoutOf(data, sideOf(data, limits('master'), bare('rose'))).bag;
    const wants = wantedSpawns(loadoutOf(data, sideOf(data, limits('master'), entry(width * height)))).get('blood_moon_familiar')!;
    expect(wants).toBe(9);
    for (const empty of [0, 3]) {
      const e = entry(width * height - empty);
      const p = priceOf(data, limits('master'), e);
      expect(p.spare).toEqual([{ item: 'blood_moon_familiar', count: wants - empty, coins: wants - empty }]);
      expect(p.cost).toBe(p.items - (wants - empty));
      expect(realismOf(data, limits('master'), e).coins).toBe(52 + wants - empty);
    }
    // One placed by hand is free, and isn't there to sell.
    const e = entry(width * height - 3);
    const byHand = { ...e, placements: [...e.placements, { id: 'f', item: 'blood_moon_familiar', x: width - 1, y: height - 1, rotation: 0 as const, supply: false }] };
    expect(priceOf(data, limits('master'), byHand)).toEqual(priceOf(data, limits('master'), e));
    // Its quest isn't done (the bag is too empty): no familiars, no coins.
    expect(priceOf(data, limits('master'), entry(4)).spare).toEqual([]);
  });
});

describe('both', () => {
  const e: ArenaEntry = { ...bare('rose'), placements: [{ id: 'p1', item: 'steak', x: 0, y: 0, rotation: 0, supply: false }], blessings: ['all_dmg', 'all_dmg', 'rose_spike_dmg'], skins: ['darkan_holy_night_wolf'] };

  it('go through a code, a profile and the data file, and codes from before still read', () => {
    expect(decodeEntry(encodeEntry(e))).toEqual(e);
    expect(decodeEntry(encodeEntry({ ...e, skins: undefined }))).toEqual({ ...e, skins: undefined });
    const { blessings: _b, skins: _s, ...old } = e;
    expect(encodeEntry(old).split('-')).toHaveLength(8);
    expect(decodeEntry(encodeEntry(old))).toEqual(old);
    expect(entryOf(profileOf(data, limits('master'), e), e.placements)).toEqual(e);
    expect(fromArenaBuild(describeBuild(data, 'master', limits('master'), { entry: e }, [], []))).toEqual(e);
    for (const id of [...data.blessings.keys(), ...data.skins.keys()]) expect(CODE_TABLE).toContain(id);
  });

  it("keep what fits after another hero or league, and drop the rest", () => {
    expect(keepSetup(data, limits('master'), { ...e, hero: 'raven' })).toEqual({ blessings: ['all_dmg', 'all_dmg'], skins: [] });
    expect(blessingChoices(data, 'raven').some((b) => b.kind === 'class' && b.class !== 'ranger')).toBe(false);
  });

  it("the Random league rolls them for the day, the same for everyone", () => {
    const [a, b] = [limits('random', 'arena-random-2026-12-31'), limits('random', 'arena-random-2026-12-31')];
    const rolled = (l: typeof a) => [...data.blessings.keys()].map((id) => l.blessingRarity(id));
    expect(rolled(a)).toEqual(rolled(b));
    expect(new Set(rolled(a)).size).toBe(3);
    for (const s of data.skins.keys()) expect(a.skin(s)).toBeLessThanOrEqual(5);
  });
});

/** The owner, 2026-12-30, about a build that came as a code: "bro your build uses 6 pet slots". */
describe('pets', () => {
  it('that need more slots than there are, are refused', () => {
    // At 5 stars: 2 + 1 + 3, and 2 + 1 + 1 with Mimic.
    expect(issues({ ...bare('rose'), pets: ['jellyfish_princess', 'ice_reaper', 'hedgehog'] })).toEqual(['The pets need 6 slots; there are 5.']);
    expect(issues({ ...bare('rose'), pets: ['jellyfish_princess', 'ice_reaper', 'mimic'] })).toEqual([]);
    // More stars can make a pet cheaper, so it depends on the league.
    for (const b of data.arena_builds) expect(entryIssues(data, limits(b.league), fromArenaBuild(b)), b.name).toEqual([]);
  });
});
