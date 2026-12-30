/** Arena puzzles (owner and players, 2026-12-29): the leagues, the score, the codes, the shop estimate and the starting equipment. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeArena, decodeEntry, decodeLeagueBuild, encodeArena, encodeEntry, encodeLeagueBuild } from '../../src/engine/arena/code';
import { type Losses, fieldAverage, groupWeights, ratingsOf } from '../../src/engine/arena/groups';
import { type ArenaEntry, arenaRules, entryIssues, entryOf, fromArenaBuild, gearIds, isSameBuild, leagueList, leagueRatings, limitsOf, linkChoices, loadoutOf, profileOf, shopping, sideOf } from '../../src/engine/arena/league';
import { arenaBuildsOn, arenaCheck, arenaDailySeed, arenaPuzzle, arenaScore, arenaSeedParts, rivalsOf, scoreOf, winShare } from '../../src/engine/arena/puzzle';
import { arenaFile, standings, withPlayers } from '../../src/engine/arena/standings';
import { startPlanner } from '../../src/engine/arena/start';
import { runBattle } from '../../src/engine/combat/battle';
import { coinsPerReroll, longestWait, sellPrice, shopPrice, slotChances } from '../../src/engine/economy';
import { loadGameData } from '../../src/engine/loader';
import { loadGameDataFromDir, readDataDir } from '../../src/engine/loader-node';
import { optimize } from '../../src/engine/optimize';
import { puzzleSeedFromHash } from '../../src/engine/placement/code';
import { opponentOf } from '../../src/engine/placement/score';
import { CODE_TABLE } from '../../src/engine/saves/codeTable';

const { data, issues } = loadGameDataFromDir(join(__dirname, '../../data'));
const LEAGUES = ['master', 'diamond', 'platinum'];
const limits = (l: string) => limitsOf(data, l)!;
const first = (l: string) => fromArenaBuild(data.arena_builds.find((b) => b.league === l)!);

describe('the leagues', () => {
  it("have the owner's stars", () => {
    expect(leagueList(data).map((l) => l.name)).toEqual(['Master', 'Diamond', 'Platinum', 'Random']);
    const heroes = [...data.heroes.values()];
    for (const [l, epic, legendary, pets, artifact, auras] of [['master', 8, 8, 5, 4, 2], ['diamond', 8, 4, 4, 4, 1], ['platinum', 4, 1, 3, 0, 0]] as const) {
      const lim = limits(l);
      for (const h of heroes) if (h.rarity !== 'rare') expect(lim.hero(h.id), `${l} ${h.id}`).toBe(h.rarity === 'epic' ? epic : legendary);
      for (const p of data.pets.keys()) expect(lim.pet(p)).toBe(pets);
      expect(lim.artifact('deathrattle')).toBe(artifact);
      expect(lim.auras.map((a) => a.stars)).toEqual([auras, auras]);
    }
  });

  it('give everyone the same HP and ATK, whatever the build', () => {
    const [a, b] = [profileOf(data, limits('master'), first('master')), profileOf(data, limits('platinum'), first('platinum'))];
    expect(a.basic_stats).toEqual(b.basic_stats);
  });

  it('Random rolls stars and rarities from the day: the same for everyone, others tomorrow', () => {
    const all = (seed: string) => {
      const l = limitsOf(data, 'random', seed)!;
      return JSON.stringify([[...data.heroes.keys()].map(l.hero), [...data.pets.keys()].map(l.pet), [...data.gear.keys()].map(l.rarity)]);
    };
    expect(all('arena-random-2026-12-30')).toBe(all('arena-random-2026-12-30'));
    expect(all('arena-random-2026-12-30')).not.toBe(all('arena-random-2026-12-31'));
  });

  it('refuse what a league does not allow', () => {
    const e = first('platinum');
    const lim = limits('platinum');
    expect(entryIssues(data, lim, e)).toEqual([]);
    const says = (x: Partial<ArenaEntry>) => entryIssues(data, lim, { ...e, ...x }).join(' ');
    expect(says({ mythic: [e.gear.weapon!] })).toMatch(/No Mythic gear in Platinum/);
    expect(entryIssues(data, limits('diamond'), { ...first('diamond'), mythic: gearIds(first('diamond').gear) }).join()).toMatch(/Only 2 pieces can be Mythic/);
    expect(entryIssues(data, { ...lim, coins: 5 }, e).join()).toMatch(/\d+ coins too many: \d+ for items, \d+ rerolls/);
    expect(says({ placements: e.placements.map((p) => ({ ...p, supply: !data.gear.has(p.item) })) })).toMatch(/can't be starting equipment/);
    expect(says({ links: ['not_a_skill'] })).toMatch(/link is still locked/);
    const other = [...data.gear.values()].find((g) => g.slot === 'weapon' && g.id !== e.gear.weapon)!.id;
    expect(says({ gear: { ...e.gear, weapon: other } })).toMatch(/in the bag but not equipped/);
    const foreign = [...data.items.values()].find((i) => i.class_restriction.length && !i.class_restriction.includes(data.heroes.get(e.hero)!.class))!;
    expect(says({ placements: [{ id: 'p1', item: foreign.id, x: 0, y: 0, rotation: 0, supply: false }] })).toMatch(/can't buy/);
  });

  it('allow the same ring or glove twice, and count both when they are Mythic', () => {
    const limits = { ...limitsOf(data, 'diamond')!, coins: Infinity };
    const e = fromArenaBuild(data.arena_builds.find((b) => b.league === 'diamond')!);
    const ring = e.gear.rings[0]!;
    const twice = { ...e, gear: { ...e.gear, rings: [ring, ring] }, placements: e.placements.map((p) => (p.item === e.gear.rings[1] ? { ...p, item: ring } : p)) };
    expect(entryIssues(data, limits, { ...twice, mythic: [ring] })).toEqual([]);
    expect(entryIssues(data, limits, { ...twice, mythic: [ring, e.gear.weapon!] }).join()).toMatch(/Only 2 pieces can be Mythic in Diamond, this has 3/);
  });

  it('only open the links their stars open', () => {
    const [top, low] = [linkChoices(data, limits('master'), 'spark'), linkChoices(data, limits('platinum'), 'spark')];
    expect(top.open).toBeGreaterThanOrEqual(low.open);
    expect(top.skills.length).toBeGreaterThan(low.skills.length);
  });
});

describe('data/arena_builds.yaml', () => {
  it('loads, and every build fits its league', () => {
    expect(issues.filter((i) => /arena/.test(i.file ?? ''))).toEqual([]);
    for (const b of data.arena_builds) {
      const lim = b.any_coins ? { ...limits(b.league), coins: Infinity } : limits(b.league);
      expect(entryIssues(data, lim, fromArenaBuild(b)), `${b.league} ${b.hero} ${b.name}`).toEqual([]);
    }
  });

  it('has enough builds per league, no two alike, best first', () => {
    for (const l of LEAGUES) {
      const all = data.arena_builds.filter((b) => b.league === l && !b.any_coins);
      expect(all.length, l).toBeGreaterThanOrEqual(8);
      const entries = all.map(fromArenaBuild);
      entries.forEach((a, i) => entries.slice(i + 1).forEach((b) => expect(isSameBuild(data, a, b)).toBe(false)));
      const average = all.map((b, i) => b.wins!.filter((_, k) => k !== i).reduce((x, y) => x + y, 0));
      expect(average[0]).toBe(Math.max(...average));
      for (const b of all) expect(b.wins).toHaveLength(all.length);
    }
  });

  it('the starting equipment fits the Supply Ability', () => {
    for (const b of data.arena_builds.filter((x) => x.start)) {
      const p = startPlanner(data, limits(b.league), fromArenaBuild(b)).plan(b.start!);
      expect(p.used, b.name).toBeLessThanOrEqual(p.ability);
    }
  }, 60_000);
});

describe('the puzzle', () => {
  it('is the same for everyone on a day, with a target and the other builds of the league', () => {
    const p = arenaPuzzle(data, arenaDailySeed('master', '2026-12-30'))!;
    expect(arenaCheck(arenaPuzzle(data, p.seed)!)).toBe(arenaCheck(p));
    expect(p.others).toHaveLength(rivalsOf(data, p.limits).length - 1);
    expect(p.others).not.toContain(p.target);
    const targets = new Set(Array.from({ length: 28 }, (_, i) => arenaPuzzle(data, arenaDailySeed('master', `2027-02-${String(i + 1).padStart(2, '0')}`))!.target.name));
    expect(targets.size).toBeGreaterThan(3);
    expect(arenaPuzzle(data, 'arena-bronze-2026-12-30')).toBeNull();
    expect(arenaSeedParts('arena-master-r12')).toEqual({ league: 'master', day: null });
  });

  it('Random plays builds of every league that fit the rolled stars', () => {
    const p = arenaPuzzle(data, 'arena-random-2026-12-30')!;
    expect(p.others.length).toBeGreaterThan(2);
    for (const r of [p.target, ...p.others]) expect(entryIssues(data, p.limits, r.entry), r.name).toEqual([]);
  });
});

describe('the score', () => {
  it('is half the target and half the average of the others', () => {
    expect(arenaRules(data).target_weight).toBe(50);
    const two = { others: arenaPuzzle(data, 'arena-master-2026-12-30')!.others.slice(0, 2).map((o) => ({ ...o, losses: {}, rating: 1 })) };
    expect(scoreOf(data, two, 1, [0.5, 0.7]).score).toBe(80);
    expect(scoreOf(data, two, 0, [1, 1]).score).toBe(50);
  });

  it('a copy wins half of the time: both sides are fought from', () => {
    const lim = limits('platinum');
    const s = sideOf(data, lim, first('platinum'));
    expect(winShare(data, loadoutOf(data, s), s, s, 12, 1)).toBe(0.5);
  });

  it('comes out the same twice', () => {
    const p = arenaPuzzle(data, arenaDailySeed('platinum', '2026-12-30'))!;
    const few = { ...p, others: p.others.slice(0, 1) };
    expect(arenaScore(data, few, p.others[1]!.entry)).toEqual(arenaScore(data, few, p.others[1]!.entry));
  });

  it('knows a build that is only a little different', () => {
    const e = first('master');
    expect(isSameBuild(data, e, { ...e, placements: e.placements.slice(1) })).toBe(true);
    expect(isSameBuild(data, e, { ...e, placements: e.placements.slice(0, Math.floor(e.placements.length * 0.7)) })).toBe(false);
    expect(isSameBuild(data, e, { ...e, hero: 'rose' })).toBe(e.hero === 'rose');
  });
});

describe('codes', () => {
  it('hold a whole build, and go through Discord', () => {
    const p = arenaPuzzle(data, arenaDailySeed('master', '2026-12-30'))!;
    const code = encodeArena(p, p.target.entry);
    expect(code.length).toBeLessThan(500);
    expect(code).toMatch(/^[A-Za-z0-9.-]+$/);
    expect(puzzleSeedFromHash(`#puzzle=${code}`)).toBe(code);
    expect(decodeArena(data, `here: ${code} !`)).toMatchObject({ ok: true, entry: p.target.entry });
    const sorted = (e: ArenaEntry) => ({ ...e, mythic: [...e.mythic].sort() });
    expect(sorted(entryOf(p.target.profile, p.target.entry.placements))).toEqual(sorted(p.target.entry));
    for (const s of ['arena', 'best', 'arena-master-2026-12-30']) expect(puzzleSeedFromHash(`#puzzle=${s}`)).toBe(s);
  });

  it('every id of a build is in the code table', () => {
    const table = new Set(CODE_TABLE);
    const links = [...data.heroes.values()].flatMap((h) => h.skill_links.map((l) => l.skill));
    const shop = [...data.items.values()].filter((i) => i.kind === 'item' && !i.enemy_item).map((i) => i.id);
    for (const id of [...data.heroes.keys(), ...data.gear.keys(), ...data.pets.keys(), ...links, ...shop]) expect(table.has(id), id).toBe(true);
  });

  it('a gear slot may be empty; junk and builds over the limits are refused', () => {
    const p = arenaPuzzle(data, arenaDailySeed('platinum', '2026-12-30'))!;
    const e = p.target.entry;
    const bare = { ...e, gear: { weapon: null, shield: e.gear.shield, rings: [], gloves: [] }, placements: e.placements.filter((q) => !data.gear.has(q.item)) };
    expect(decodeEntry(encodeEntry(bare))).toMatchObject({ gear: bare.gear });
    expect(decodeArena(data, encodeArena(p, { ...e, mythic: [e.gear.weapon!] }))).toMatchObject({ ok: false, why: 'does_not_fit' });
    expect(decodeArena(data, 'OGA1.arena-platinum-2026-12-30.zzz.aaa')).toEqual({ ok: false, why: 'unreadable' });
    expect(decodeArena(data, encodeArena(p, e).replace(/\.[a-z0-9]+\.(?=[^.]+$)/, '.zzz.'))).toEqual({ ok: false, why: 'changed' });
  });
});

describe('builds with the same weakness share their weight (owner)', () => {
  it('so a hard counter to a common build is no super build', () => {
    // Eight builds that all lose to the counter, and three that beat it.
    const won = [...Array(8).fill(1), 0.2, 0.3, 0.4];
    const alone = won.map(() => ({}));
    expect(won.reduce((a, b) => a + b) / won.length).toBeGreaterThan(0.8);
    expect(fieldAverage(won, alone)).toBeLessThan(0.5);
    expect(groupWeights(won, alone).slice(0, 8).reduce((a, b) => a + b)).toBeCloseTo(1);
  });

  it('builds with other weaknesses still count on their own, and a build that beats everyone still gets 100', () => {
    const apart: Losses[] = [{ a: 1 }, { b: 1 }, { c: 1 }];
    expect(groupWeights([0.5, 0.5, 0.5], apart)).toEqual([1, 1, 1]);
    expect(groupWeights([0.5, 0.5, 0.5], [{ a: 1 }, { a: 1 }, { c: 1 }])).toEqual([0.5, 0.5, 1]);
    expect(fieldAverage([1, 1, 1], [{ a: 1 }, { a: 1 }, { c: 1 }])).toBeCloseTo(1);
    expect(fieldAverage([], [])).toBe(0);
  });

  it('ranks a league: the counter of a crowd goes below a build that does well against every kind', () => {
    // 0 beats the crowd 2-6 always and loses to 1 and 7; 1 wins most fights against everything.
    const t = Array.from({ length: 8 }, (_, i) => Array.from({ length: 8 }, (_, j) => 0.5));
    const set = (i: number, j: number, w: number) => ((t[i]![j] = w), (t[j]![i] = 1 - w));
    for (const c of [2, 3, 4, 5, 6]) set(0, c, 1), set(1, c, 0.7);
    set(0, 1, 0.1), set(0, 7, 0.1), set(1, 7, 0.7);
    const plain = (i: number) => t[i]!.reduce((a, x, j) => a + (i === j ? 0 : x), 0) / 7;
    const at = ratingsOf(t);
    expect(plain(0)).toBeCloseTo(plain(1), 0);
    expect(at[1]! - at[0]!).toBeGreaterThan(0.2);
  });

  it("the league's order, the puzzle's score and the page's average all use it", () => {
    for (const l of LEAGUES) {
      const builds = data.arena_builds.filter((b) => b.league === l && !b.any_coins);
      const at = leagueRatings(builds);
      expect(at, l).toEqual([...at].sort((a, b) => b - a));
    }
    const p = arenaPuzzle(data, 'arena-master-2026-12-30')!;
    const won = p.others.map((_, i) => (i % 2 ? 1 : 0.2));
    expect(p.others.some((o) => Object.keys(o.losses).length > 0)).toBe(true);
    expect(scoreOf(data, p, 0, won).field).toBeCloseTo(fieldAverage(won, p.others.map((o) => o.losses), p.others.map((o) => o.rating)));
  });
});

describe('ratings (owner: "a dynamic elo system like what I think osu has")', () => {
  /** Win shares by name; pairs left out are even. */
  const rate = (names: string[], won: Record<string, number>) => {
    const at = ratingsOf(names.map((a) => names.map((b) => (a === b ? 0.5 : (won[`${a} ${b}`] ?? (won[`${b} ${a}`] === undefined ? 0.5 : 1 - won[`${b} ${a}`]!))))));
    return Object.fromEntries(names.map((n, i) => [n, at[i]!]));
  };
  const before = { 'old m1': 0.9, 'old m2': 0.9, 'beater old': 0.9, 'beater m1': 0.4, 'beater m2': 0.4 };

  it('beating a strong build is worth more than beating a weak one', () => {
    const r = rate(['king', 'weak', 'slayer', 'bully', 'x'], { 'king weak': 1, 'king x': 0.9, 'x weak': 0.9, 'slayer king': 0.8, 'slayer weak': 0.3, 'bully weak': 0.8, 'bully king': 0.3 });
    expect(r.slayer).toBeGreaterThan(r.bully! + 0.1);
  });

  it("when an old build gets worse because its counters join, the build that beat it gets worse too", () => {
    const old = rate(['old', 'beater', 'm1', 'm2'], before);
    // Two counters of the old build join; the beater is even with them, and none of its own fights change.
    const now = rate(['old', 'beater', 'm1', 'm2', 'c1', 'c2'], { ...before, 'c1 old': 1, 'c2 old': 0.9 });
    expect(now.old).toBeLessThan(old.old! - 0.1);
    expect(now.beater).toBeLessThan(old.beater! - 0.03);
    // And it's the old build's fall that does it: with counters that don't bother it, the beater stays higher.
    const calm = rate(['old', 'beater', 'm1', 'm2', 'c1', 'c2'], before);
    expect(now.beater).toBeLessThan(calm.beater!);
  });

  it('settles, also when three builds beat each other in a circle', () => {
    const r = rate(['a', 'b', 'c'], { 'a b': 1, 'b c': 1, 'c a': 1 });
    expect(r.a).toBeCloseTo(0.5, 3);
    expect(r.b).toBeCloseTo(r.c!, 3);
    expect(ratingsOf([[0.5]])[0]).toBeCloseTo(0);
  });
});

describe('a link to a build in its league', () => {
  it('opens every build there is, also those over the coin limit, and nothing else', () => {
    for (const b of data.arena_builds) {
      const e = fromArenaBuild(b);
      const code = encodeLeagueBuild(b.league, e);
      expect(puzzleSeedFromHash(`#puzzle=${code}`)).toBe(code);
      expect(decodeLeagueBuild(data, code)).toEqual({ league: b.league, entry: { ...e, mythic: e.mythic } });
    }
    const code = encodeLeagueBuild('platinum', first('platinum'));
    expect(decodeLeagueBuild(data, code.replace('platinum', 'nowhere'))).toBeNull();
    expect(decodeLeagueBuild(data, code.replace('platinum', 'random'))).toBeNull();
    expect(decodeLeagueBuild(data, code.slice(0, -1))).toBeNull();
    // Mythic gear Platinum doesn't have.
    expect(decodeLeagueBuild(data, encodeLeagueBuild('platinum', { ...first('platinum'), mythic: [first('platinum').gear.weapon!] }))).toBeNull();
  });
});

describe("players' builds in a league", () => {
  const read = (text: string) => {
    const files = readDataDir(join(__dirname, '../../data')).map((f) => (f.path === 'arena_builds.yaml' ? { ...f, text } : f));
    return loadGameData(files);
  };
  const file = readFileSync(join(__dirname, '../../data/arena_builds.yaml'), 'utf8');
  const own = first('platinum');
  const player = { by: 'Ana "the best"', entry: { ...own, placements: own.placements.filter((p, i) => data.gear.has(p.item) || i % 2) } };

  it('join as opponents from the next day on; the days before stay as they were', { timeout: 120_000 }, () => {
    const builds = withPlayers(data, 'platinum', [player], 2);
    const all = [...data.arena_builds.filter((b) => b.league !== 'platinum'), ...builds];
    const text = arenaFile(file, all, { from: '2027-01-05', before: arenaBuildsOn(data, '2027-01-04') });
    const { data: later, issues: found } = read(text);
    expect(found.filter((i) => /arena/.test(i.file ?? ''))).toEqual([]);
    expect(later.arena_builds.find((b) => b.by)).toMatchObject({ by: 'Ana "the best"', league: 'platinum', hero: own.hero });
    const day = (d: typeof data, l: string, s: string) => arenaCheck(arenaPuzzle(d, arenaDailySeed(l, s))!);
    for (const l of [...LEAGUES, 'random']) expect(day(later, l, '2027-01-04')).toBe(day(data, l, '2027-01-04'));
    expect(day(later, 'platinum', '2027-01-05')).not.toBe(day(data, 'platinum', '2027-01-05'));
    expect(day(later, 'master', '2027-01-05')).toBe(day(data, 'master', '2027-01-05'));
    expect(arenaPuzzle(later, 'arena-platinum-2027-01-05')!.others.concat(arenaPuzzle(later, 'arena-platinum-2027-01-05')!.target).some((r) => r.by === 'Ana "the best"')).toBe(true);
  });

  it('a nearly known build, or one that breaks the limits, stays out', { timeout: 60_000 }, () => {
    const rules = { ...data, arena: { ...data.arena!, leagues: data.arena!.leagues.map((l) => ({ ...l, coins: 5 })) } };
    expect(withPlayers(data, 'platinum', [{ by: 'copy', entry: own }], 2).some((b) => b.by)).toBe(false);
    expect(standings(rules, 'platinum', [player], { fights: 2 })).toEqual([]);
  });

  it("take the simulator's places first when the league is full", { timeout: 120_000 }, () => {
    const tight = { ...data, arena: { ...data.arena!, rules: { ...data.arena!.rules, builds_max: 3, builds_simulator: 1 } } };
    const now = withPlayers(tight, 'platinum', [player], 2);
    expect(now.filter((b) => !b.any_coins)).toHaveLength(3);
    expect(now.some((b) => b.by)).toBe(true);
  });
});

describe('coins in the shop', () => {
  it('sell merged items at half price, rounded up (owner)', () => {
    expect([shopPrice(data, 'wooden_shield'), shopPrice(data, 'plate_helmet'), shopPrice(data, 'buckler')]).toEqual([3, 2, 3]);
    for (const [big, small] of [['wooden_shield', 'buckler'], ['large_hp_potion', 'hp_potion']]) expect(data.items.get(big!)!.components).toEqual([small, small]);
  });

  it('count the rerolls too: the same item many times costs far more than its price', () => {
    const one = shopping(data, 'rose', ['plate_helmet']);
    const many = shopping(data, 'rose', Array<string>(17).fill('plate_helmet'));
    expect(many.items).toBe(17 * one.items);
    expect(many.rerolls).toBeGreaterThan(10 * one.rerolls);
    expect(many.total).toBeGreaterThan(300);
    const mixed = ['gladius', 'torch', 'whetstone', 'leather_helmet', 'plate_helmet', 'rock', 'dagger'];
    expect(shopping(data, 'rose', mixed).total).toBeLessThan(160);
    expect(shopping(data, 'rose', []).total).toBe(0);
  });

  it('keep Optimize to a rule for all items together', () => {
    const e = first('master');
    const lim = limits('master');
    const me = sideOf(data, lim, e);
    const most = shopping(data, e.hero, e.placements.map((p) => p.item).filter((i) => data.items.has(i))).total;
    const asked: string[][] = [];
    const g = optimize(data, me.profile, me.layout, [{ name: 'x', enemy: [opponentOf(me.profile, me.layout.placements)] }], {
      mode: 'arena', goal: 'win', seeds: 1, iterations: 12, shieldWeight: 0, allowItemChanges: true, startingEquipment: false, valueBudget: Infinity, temperature: 6, seedBase: 1, searchSeed: 3,
      itemsAllowed: (items) => (asked.push(items), shopping(data, e.hero, items).total <= most),
    });
    let r = g.next();
    while (!r.done) r = g.next();
    expect(asked.length).toBeGreaterThan(0);
    for (const c of r.value.candidates) expect(shopping(data, e.hero, c.placements.map((p) => p.item).filter((i) => data.items.has(i))).total).toBeLessThanOrEqual(most);
  });

  it("shows each slot by the owner's odds: 20% per rarity, 20% merged", () => {
    const c = slotChances(data, 'warrior');
    const sum = (f: (id: string) => boolean) => [...c].filter(([id]) => f(id)).reduce((a, [, n]) => a + n, 0);
    const merged = (id: string) => data.items.get(id)!.components.length > 0;
    expect(sum(merged)).toBeCloseTo(0.2);
    for (const r of ['common', 'uncommon', 'rare', 'epic']) expect(sum((id) => !merged(id) && data.items.get(id)!.rarity === r)).toBeCloseTo(0.2);
    expect(sellPrice(data, 'pile_of_gold')).toBe(4);
  });

  it('pays more with Mimic 5★, and with an Anvil and a Hammer on Warriors', () => {
    const per = (petStars: number, start: string[] = []) => coinsPerReroll(data, { heroClass: 'warrior', petStars, start, rerolls: 1500 }).perReroll;
    const [none, four, five, tools] = [per(3), per(4), per(5), per(5, ['anvil', 'combat_hammer'])];
    expect(four).toBeGreaterThan(none);
    expect(five).toBeGreaterThan(four);
    expect(tools).toBeGreaterThan(1.5 * five);
  });
});

describe('starting equipment', () => {
  it('waits longest for the rarest thing', () => {
    expect(longestWait([{ rate: 0.1, n: 1 }])).toBeCloseTo(10, 0);
    expect(longestWait([{ rate: 0.1, n: 2 }])).toBeCloseTo(20, 0);
    expect(longestWait([{ rate: 0.1, n: 1 }, { rate: 0.1, n: 1 }])).toBeCloseTo(15, 0);
    expect(longestWait([])).toBe(0);
  });

  it('is never worse than none, fits, and picks the Anvil for a Warrior in armor; the Hammer helps too', () => {
    const wear = ['mithril_shield', 'mithril_helmet', 'mithril_helmet', 'mithril_gloves', 'spiked_shield', 'plate_helmet'];
    const e: ArenaEntry = { hero: 'rose', gear: { weapon: null, shield: null, rings: [], gloves: [] }, mythic: [], pets: [], links: [], placements: wear.map((item, i) => ({ id: `p${i}`, item, x: 0, y: 0, rotation: 0, supply: false })) };
    const planner = startPlanner(data, limits('master'), e);
    const [none, best] = [planner.plan([]), planner.best()];
    expect(best.total).toBeLessThan(none.total);
    expect(best.used).toBeLessThanOrEqual(best.ability);
    expect(best.items).toContain('anvil');
    expect(planner.plan(['anvil', 'combat_hammer']).total).toBeLessThan(planner.plan(['anvil']).total);
    expect(best.coinsPerReroll).toBeGreaterThan(none.coinsPerReroll);
  });
});

describe('the engine', () => {
  it('two Deathrattles that keep their charge end the fight', () => {
    // 4★ artifact against itself: each release used to set the other one off without end.
    const e: ArenaEntry = { hero: 'rose', gear: { weapon: 'deathrattle', shield: null, rings: [], gloves: [] }, mythic: ['deathrattle'], pets: [], links: [], placements: [{ id: 'p1', item: 'deathrattle', x: 0, y: 0, rotation: 0, supply: false }] };
    const s = sideOf(data, limits('master'), e);
    s.profile.basic_stats.hp = '200K'; // one charged scream kills
    for (let seed = 1; seed <= 6; seed++) expect(['player', 'enemy', null, 'draw']).toContain(runBattle(loadoutOf(data, s), [opponentOf(s.profile, s.layout.placements)], { mode: 'arena', seed, trace: false }).winner);
  });

  it('Optimize brings no starting equipment when told not to', () => {
    const lim = limits('platinum');
    const s = sideOf(data, lim, first('platinum'));
    const g = optimize(data, s.profile, s.layout, [{ name: 'x', enemy: [opponentOf(s.profile, s.layout.placements)] }], { mode: 'arena', goal: 'win', seeds: 1, iterations: 25, shieldWeight: 0, temperature: 6, allowItemChanges: true, startingEquipment: false, seedBase: 1, searchSeed: 3 });
    let r = g.next();
    while (!r.done) r = g.next();
    for (const c of r.value.candidates) expect(c.placements.some((p) => p.supply)).toBe(false);
  }, 60_000);
});
