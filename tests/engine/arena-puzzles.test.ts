/** Arena puzzles (owner and players, 2026-12-29): the leagues, the score, the codes, the shop estimate and the starting equipment. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeArena, decodeEntry, decodeLeagueBuild, encodeArena, encodeEntry, encodeLeagueBuild } from '../../src/engine/arena/code';
import { type Losses, fieldAverage, groupWeights, ratingsOf } from '../../src/engine/arena/groups';
import { type ArenaEntry, arenaRules, entryIssues, entryOf, fromArenaBuild, gearIds, isSameBuild, leagueList, leagueRatings, limitsOf, linkChoices, loadoutOf, profileOf, sideOf } from '../../src/engine/arena/league';
import { arenaBuildsOn, arenaCheck, arenaDailySeed, arenaFight, arenaPuzzle, arenaScore, arenaSeedParts, isDecided, rivalsOf, scoreOf, winShare } from '../../src/engine/arena/puzzle';
import { arenaFile, standings, withPlayers } from '../../src/engine/arena/standings';
import { extraSaleOf, realismOf, realismText, suppliesOf } from '../../src/engine/arena/realism';
import { shopTrip, shopsOf } from '../../src/engine/arena/shop-run';
import { runBattle } from '../../src/engine/combat/battle';
import { sellPrice } from '../../src/engine/economy';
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

  it('give everyone the same HP and ATK, whatever the build (HP blessings aside)', () => {
    const [a, b] = [profileOf(data, limits('master'), { ...first('master'), blessings: [] }), profileOf(data, limits('platinum'), { ...first('platinum'), blessings: [] })];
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
    expect(says({ mythic: gearIds(e.gear).slice(0, 2) })).toMatch(/Only 1 piece can be Mythic in Platinum, this has 2/);
    expect(entryIssues(data, limits('diamond'), { ...first('diamond'), mythic: gearIds(first('diamond').gear) }).join()).toMatch(/Only 4 pieces can be Mythic/);
    expect(says({ placements: e.placements.map((p) => ({ ...p, supply: !data.gear.has(p.item) })) })).toMatch(/can't be starting equipment/);
    expect(says({ links: ['not_a_skill'] })).toMatch(/link is still locked/);
    const other = [...data.gear.values()].find((g) => g.slot === 'weapon' && g.id !== e.gear.weapon)!.id;
    expect(says({ gear: { ...e.gear, weapon: other } })).toMatch(/in the bag but not equipped/);
    const foreign = [...data.items.values()].find((i) => i.class_restriction.length && !i.class_restriction.includes(data.heroes.get(e.hero)!.class))!;
    expect(says({ placements: [{ id: 'p1', item: foreign.id, x: 0, y: 0, rotation: 0, supply: false }] })).toMatch(/can't buy/);
  });

  it('allow the same ring or glove twice, and count both when they are Mythic', () => {
    const limits = limitsOf(data, 'diamond')!;
    const e = fromArenaBuild(data.arena_builds.find((b) => b.league === 'diamond')!);
    const ring = e.gear.rings[0]!;
    const twice = { ...e, gear: { ...e.gear, rings: [ring, ring] }, placements: e.placements.map((p) => (p.item === e.gear.rings[1] ? { ...p, item: ring } : p)) };
    expect(entryIssues(data, limits, { ...twice, mythic: [ring] })).toEqual([]);
    expect(entryIssues(data, limits, { ...twice, mythic: [ring, e.gear.weapon!, e.gear.shield!, e.gear.gloves[0]!] }).join()).toMatch(/Only 4 pieces can be Mythic in Diamond, this has [56]/);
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
      const lim = limits(b.league);
      expect(entryIssues(data, lim, fromArenaBuild(b)), `${b.league} ${b.hero} ${b.name}`).toEqual([]);
    }
  });

  it("always has Mimic among the pets of the simulator's builds (owner, 2026-12-30)", () => {
    expect(arenaRules(data).simulator_pets).toContain('mimic');
    for (const b of data.arena_builds) if (!b.by) expect(b.pets, `${b.league} ${b.name}`).toEqual(expect.arrayContaining(arenaRules(data).simulator_pets));
  });

  it('has enough builds per league, no two alike, best first', () => {
    for (const l of LEAGUES) {
      const all = data.arena_builds.filter((b) => b.league === l);
      expect(all.length, l).toBeGreaterThanOrEqual(8);
      const entries = all.map(fromArenaBuild);
      entries.forEach((a, i) => entries.slice(i + 1).forEach((b) => expect(isSameBuild(data, a, b)).toBe(false)));
      const at = leagueRatings(all);
      expect(at[0]).toBe(Math.max(...at));
      for (const b of all) expect(b.wins).toHaveLength(all.length);
    }
  });

  it('says how realistic each build is, with starting equipment that fits the Supply Ability', () => {
    for (const b of data.arena_builds.filter((x) => x.start)) {
      const e = fromArenaBuild(b);
      const { ability, cost } = suppliesOf(data, limits(b.league), e);
      expect(b.start!.reduce((a, s) => a + cost.get(s)!, 0), b.name).toBeLessThanOrEqual(ability);
      const r = realismOf(data, limits(b.league), e);
      expect(b.realism, b.name).toBeCloseTo(100 * r.realism, 1);
      expect(b.start).toEqual(r.start);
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
    const less = { ...data, arena: { ...data.arena!, rules: { ...data.arena!.rules, target_fights: 40, other_fights: 10 } } };
    const p = arenaPuzzle(less, arenaDailySeed('platinum', '2026-12-30'))!;
    const few = { ...p, others: p.others.slice(0, 1) };
    // The bot's slow server fights a part of them.
    expect(Number.isInteger(arenaScore(less, few, p.others[1]!.entry, 1, 25).target * 10)).toBe(true);
    expect(arenaScore(less, few, p.others[1]!.entry)).toEqual(arenaScore(less, few, p.others[1]!.entry));
  });

  it('comes from enough fights that luck moves it by about half a point (owner, 2026-12-30: "having a direct improvement in the bag does not cause a decrease")', () => {
    const { target_fights, other_fights } = data.arena!.rules;
    // The worst case: every fight a coin toss, and only a third of 12 opponents counting.
    expect(100 * 0.5 * 0.5 * Math.sqrt(1 / target_fights + 1 / (4 * other_fights))).toBeLessThan(0.8);
    expect(isDecided(0, 100) && isDecided(100, 100)).toBe(true);
    expect(isDecided(1, 100) || isDecided(99, 100) || isDecided(0, 98)).toBe(false);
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
    expect(decodeArena(data, encodeArena(p, { ...e, mythic: gearIds(e.gear).slice(0, 2) }))).toMatchObject({ ok: false, why: 'does_not_fit' });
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
    const t = Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => 0.5));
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
      const builds = data.arena_builds.filter((b) => b.league === l);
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
  it('opens every build there is, and nothing else', () => {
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
    // More Mythic gear than Platinum has.
    expect(decodeLeagueBuild(data, encodeLeagueBuild('platinum', { ...first('platinum'), mythic: gearIds(first('platinum').gear).slice(0, 2) }))).toBeNull();
  });
});

describe('one battle of a score', () => {
  it('can be fought again from my side, whichever side it was fought from (owner, 2026-12-30: "Let me pick any of the battles you run")', () => {
    const p = arenaPuzzle(data, 'arena-diamond-2026-12-30')!;
    const [a, b] = [p.target, p.others[0]!];
    let won = 0;
    for (const turned of [false, true]) for (let i = 0; i < 5; i++) {
      const r = arenaFight(data, a, b, { seed: 1000 + i, turned });
      expect(r.fights[0]!.enemy).toBe(b.name);
      if (r.winner === 'player') won++;
    }
    expect(won / 10).toBeCloseTo(winShare(data, loadoutOf(data, a), a, b, 10, 1000), 9);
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
    expect(later.arena_builds.find((b) => b.by === player.by)).toMatchObject({ by: 'Ana "the best"', league: 'platinum', hero: own.hero });
    const day = (d: typeof data, l: string, s: string) => arenaCheck(arenaPuzzle(d, arenaDailySeed(l, s))!);
    for (const l of [...LEAGUES, 'random']) expect(day(later, l, '2027-01-04')).toBe(day(data, l, '2027-01-04'));
    expect(day(later, 'platinum', '2027-01-05')).not.toBe(day(data, 'platinum', '2027-01-05'));
    expect(day(later, 'master', '2027-01-05')).toBe(day(data, 'master', '2027-01-05'));
    expect(arenaPuzzle(later, 'arena-platinum-2027-01-05')!.others.concat(arenaPuzzle(later, 'arena-platinum-2027-01-05')!.target).some((r) => r.by === 'Ana "the best"')).toBe(true);
  });

  it('a nearly known build, or one that breaks the limits, stays out', { timeout: 60_000 }, () => {
    // Platinum has one Mythic piece at most.
    const mythic = { ...player, entry: { ...player.entry, mythic: gearIds(player.entry.gear).slice(0, 2) } };
    expect(withPlayers(data, 'platinum', [{ by: 'copy', entry: own }], 2).some((b) => b.by === 'copy')).toBe(false);
    expect(standings(data, 'platinum', [mythic], { fights: 2 })).toEqual([]);
    expect(standings(data, 'platinum', [player], { fights: 2 })).toHaveLength(1);
  });

  it("take the simulator's places first when the league is full", { timeout: 120_000 }, () => {
    const tight = { ...data, arena: { ...data.arena!, rules: { ...data.arena!.rules, builds_max: 3, builds_simulator: 1 } } };
    const now = withPlayers(tight, 'platinum', [player], 2);
    expect(now).toHaveLength(3);
    expect(now.some((b) => b.by)).toBe(true);
  });
});

describe('realism (owner, 2026-12-30: "no fixed coin limits. We need a realisticness score")', () => {
  it('a skill that adds items on sale to the shop makes a bag easier to buy, its own or linked (players, 2026-12-31)', { timeout: 120_000 }, () => {
    const items = ['mithril_shield', 'mithril_helmet', 'mithril_gloves', 'greatsword', 'lance', 'steak', 'plate_helmet'];
    const plain = bag(items);
    const linked = { ...plain, links: ['master_negotiator'] };
    expect(extraSaleOf(data, plain)).toBe(0);
    expect(extraSaleOf(data, linked)).toBe(15);
    const owner = data.skills.get('master_negotiator')!.hero;
    expect(extraSaleOf(data, { hero: owner, links: [] })).toBe(15);
    // Its own skill linked as well counts once.
    expect(extraSaleOf(data, { hero: owner, links: ['master_negotiator'] })).toBe(15);
    expect(share(linked)).toBeGreaterThan(share(plain));
  });

  const bag = (items: readonly string[], pets: string[] = [], hero = 'rose'): ArenaEntry => ({ hero, gear: { weapon: null, shield: null, rings: [], gloves: [] }, mythic: [], pets, links: [], placements: items.map((item, i) => ({ id: `p${i}`, item, x: 0, y: 0, rotation: 0, supply: false })) });
  const wear = ['mithril_shield', 'mithril_helmet', 'mithril_helmet', 'mithril_gloves', 'spiked_shield', 'plate_helmet', 'greatsword', 'lance', 'steak'];
  const share = (e: ArenaEntry, league = 'master', start?: string[]) => realismOf(data, limits(league), e, start).share;

  it('merged items sell for half, rounded up; two small ones make a Wooden Shield and a Large HP Potion (owner)', () => {
    expect([sellPrice(data, 'wooden_shield'), sellPrice(data, 'plate_helmet'), sellPrice(data, 'pile_of_gold')]).toEqual([3, 2, 4]);
    for (const [big, small] of [['wooden_shield', 'buckler'], ['large_hp_potion', 'hp_potion']]) expect(data.items.get(big!)!.components).toEqual([small, small]);
  });

  it("shows what the owner said: a fifth of the slots merged and on sale, no Legendary, and about 8% of the others on sale", () => {
    const slots = shopsOf(data, 'rose').regular.flat(2);
    const merged = slots.filter((s) => data.items.get(s.id)!.components.length);
    expect(merged.length / slots.length).toBeCloseTo(0.2, 1);
    expect(merged.every((s) => s.sale)).toBe(true);
    const by = (r: string) => merged.filter((s) => data.items.get(s.id)!.rarity === r).length / merged.length;
    expect([by('uncommon'), by('rare'), by('epic')].every((x) => Math.abs(x - 1 / 3) < 0.03)).toBe(true);
    expect(by('legendary')).toBe(0);
    const plain = slots.filter((s) => !data.items.get(s.id)!.components.length);
    expect(plain.filter((s) => s.sale).length / plain.length).toBeCloseTo(0.08, 1);
  });

  it('is full for a few cheap items and nothing for a bag no shop gives', () => {
    expect(realismOf(data, limits('platinum'), bag(['rock', 'torch', 'leather_helmet', 'whetstone'])).realism).toBe(1);
    expect(realismOf(data, limits('platinum'), bag([])).realism).toBe(1);
    // The cost is the items' values; the maximum is what the shopping trips brought in of them, nothing rounded up to "fully achievable".
    // Owner, 2026-12-30: "there's no way a 180 coin build is realistic": none of these ever came together whole.
    for (const b of data.arena_builds) {
      const r = realismOf(data, limits(b.league), fromArenaBuild(b), b.start);
      expect(r.cost).toBe(b.bag.reduce((a, p) => a + (data.items.get(p.split(' ')[0]!)?.value ?? 0), 0) + r.sacrificed - r.given - r.spare.reduce((a, s) => a + s.coins, 0));
      expect(r.realism, b.name).toBe(r.share);
      expect(r.max, b.name).toBe(Math.round(r.cost * r.share));
      if (!r.done) expect(r.realism, b.name).toBeLessThan(1);
    }
    expect(realismOf(data, limits('platinum'), bag(Array<string>(12).fill('dragon_knight'))).realism).toBeLessThan(0.3);
    // The same item many times is harder than as much of everything.
    expect(share(bag(Array<string>(10).fill('torch')))).toBeLessThan(share(bag(['torch', 'spear', 'dragon', 'club', 'dagger', 'whetstone', 'leather_gloves', 'steel_spike', 'blood_stone', 'warrior_flesh'])));
  });

  it('rises with Mimic and Geezer among the pets, more at more stars', () => {
    const [none, mimic, both] = [share(bag(wear)), share(bag(wear, ['mimic'])), share(bag(wear, ['mimic', 'geezer']))];
    expect(mimic).toBeGreaterThan(none);
    expect(both).toBeGreaterThan(mimic);
    const at = (stars: number, id: string) => shopTrip(data, { hero: 'rose', items: wear, pets: [{ id, stars }], runs: 200 });
    expect(at(5, 'mimic').earned).toBeGreaterThan(1.5 * at(4, 'mimic').earned);
    expect(at(4, 'geezer').share).toBeGreaterThan(at(1, 'geezer').share);
    // The other pets change nothing.
    expect(share(bag(wear, ['white_wolf_captain']))).toBe(none);
  });

  it('counts the starting equipment (owner), the best that fits the Supply Ability', () => {
    const best = realismOf(data, limits('master'), bag(wear));
    expect(best.share).toBeGreaterThan(share(bag(wear), 'master', []) + 0.05);
    const { ability, cost } = suppliesOf(data, limits('master'), bag(wear));
    expect(best.start.reduce((a, s) => a + cost.get(s)!, 0)).toBeLessThanOrEqual(ability);
  });

  it('only tells: names, wins and order of a league stay the same however achievable its builds are (owner, 2026-12-30: "dont give score multiplied by achievability")', { timeout: 60_000 }, () => {
    const found = data.arena_builds.filter((b) => b.league === 'platinum').slice(0, 5).map((b) => ({ entry: fromArenaBuild(b) }));
    // Nearly everything out of reach, and nearly everything fully achievable.
    const [hard, easy] = [1, 500].map((start_coins) => standings({ ...data, config: { ...data.config!, shop: { ...data.config!.shop!, start_coins } } }, 'platinum', found, { fights: 4 }));
    expect(hard!.length).toBeGreaterThan(1);
    expect(hard!.map((b) => b.realism)).not.toEqual(easy!.map((b) => b.realism));
    expect(hard!.map((b) => [b.name, b.bag, b.wins])).toEqual(easy!.map((b) => [b.name, b.bag, b.wins]));
  });

  it('says that a low percentage only takes more tries, and nothing like that at 100%', () => {
    const say = (items: readonly string[]) => {
      const r = realismOf(data, limits('platinum'), bag(items));
      return { r, text: realismText(data, r) };
    };
    const [easy, hard] = [say(['rock', 'torch', 'leather_helmet', 'whetstone']), say(Array<string>(12).fill('dragon_knight'))];
    expect(easy.r.realism).toBe(1);
    expect(easy.text).toMatch(/came together in 100 of them\.$/);
    expect(hard.text).toMatch(/came together in 0 of them\./);
    expect(hard.text).toMatch(/only means it takes more tries to get: the score stays the same\.$/);
    expect(easy.text).not.toMatch(/tries/);
    for (const { text } of [easy, hard]) expect(text).not.toMatch(/multiplied/);
  });

  it('keep Optimize to a rule for all items together', () => {
    const e = first('master');
    const lim = limits('master');
    const me = sideOf(data, lim, e);
    const most = (items: readonly string[]) => items.length <= e.placements.filter((p) => data.items.has(p.item)).length;
    const asked: string[][] = [];
    const g = optimize(data, me.profile, me.layout, [{ name: 'x', enemy: [opponentOf(me.profile, me.layout)] }], {
      mode: 'arena', goal: 'win', seeds: 1, iterations: 12, shieldWeight: 0, allowItemChanges: true, startingEquipment: false, valueBudget: Infinity, temperature: 6, seedBase: 1, searchSeed: 3,
      itemsAllowed: (items) => (asked.push(items), most(items)),
    });
    let r = g.next();
    while (!r.done) r = g.next();
    expect(asked.length).toBeGreaterThan(0);
    for (const c of r.value.candidates) expect(most(c.placements.map((p) => p.item).filter((i) => data.items.has(i)))).toBe(true);
  });
});

describe('the engine', () => {
  it('two Deathrattles that keep their charge end the fight', () => {
    // 4★ artifact against itself: each release used to set the other one off without end.
    const e: ArenaEntry = { hero: 'rose', gear: { weapon: 'deathrattle', shield: null, rings: [], gloves: [] }, mythic: ['deathrattle'], pets: [], links: [], placements: [{ id: 'p1', item: 'deathrattle', x: 0, y: 0, rotation: 0, supply: false }] };
    const s = sideOf(data, limits('master'), e);
    s.profile.basic_stats.hp = '200K'; // one charged scream kills
    for (let seed = 1; seed <= 6; seed++) expect(['player', 'enemy', null, 'draw']).toContain(runBattle(loadoutOf(data, s), [opponentOf(s.profile, s.layout)], { mode: 'arena', seed, trace: false }).winner);
  });

  it('Optimize brings no starting equipment when told not to', () => {
    const lim = limits('platinum');
    const s = sideOf(data, lim, first('platinum'));
    const g = optimize(data, s.profile, s.layout, [{ name: 'x', enemy: [opponentOf(s.profile, s.layout)] }], { mode: 'arena', goal: 'win', seeds: 1, iterations: 25, shieldWeight: 0, temperature: 6, allowItemChanges: true, startingEquipment: false, seedBase: 1, searchSeed: 3 });
    let r = g.next();
    while (!r.done) r = g.next();
    for (const c of r.value.candidates) expect(c.placements.some((p) => p.supply)).toBe(false);
  }, 60_000);
});
