/** The day's arena puzzles out of the build ladder (owner, 2026-12-31: "choose one of the current top builds and a random subset of like a top chunk of the builds in its weight class"). */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeArena, decodeLeagueBuild, encodeArena } from '../../src/engine/arena/code';
import { type ArenaDraws, type Candidate, candidatesOf, classOf, drawFrom, fitToLeague, readDraws } from '../../src/engine/arena/draw';
import { type LadderFile, readLadder } from '../../src/engine/arena/ladder';
import { type ArenaEntry, arenaRules, entryIssues, fromArenaBuild, gearIds, limitsOf, mythicPieces } from '../../src/engine/arena/league';
import { arenaCheck, arenaPuzzle, arenaScore } from '../../src/engine/arena/puzzle';
import { loadGameDataFromDir } from '../../src/engine/loader-node';

const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
const master = data.arena_builds.filter((b) => b.league === 'master');
const own = master.map((b) => ({ name: b.name, entry: fromArenaBuild(b) }));
const DAY = '2027-01-05';
const SEED = `arena-master-${DAY}`;
/** With room for any price: which builds the data has changes. */
const easy = { ...data, arena: { ...data.arena!, rules: { ...arenaRules(data), coins_most: { without: 999, by_stars: [999] }, same_build_pct: 100 } } };
const from = candidatesOf(easy, 'master', own);
/** Earlier in the list wins 3 of 4. */
const table = from.map((_, i) => from.map((_, j) => (i === j ? 0.5 : i < j ? 0.75 : 0.25)));
const drawn = drawFrom(easy, SEED, from, table);
const draws: ArenaDraws = { [DAY]: { master: drawn } };

describe('weight classes', () => {
  it('go by the number of Mythic pieces: Master 5 to 6, Diamond 2 to 4, Platinum 0 to 1 (owner)', () => {
    const e = { ...own[0]!.entry, gear: { weapon: 'a', shield: 'b', rings: ['c', 'd'], gloves: ['e', 'f'] } };
    const at = (n: number) => classOf(data, { ...e, mythic: gearIds(e.gear).slice(0, n) });
    expect([0, 1, 2, 3, 4, 5, 6].map(at)).toEqual(['platinum', 'platinum', 'diamond', 'diamond', 'diamond', 'master', 'master']);
    // Two copies of a Mythic ring are two pieces.
    expect(classOf(data, { gear: { ...e.gear, rings: ['c', 'c'] }, mythic: ['c'] })).toBe('diamond');
  });
  it("a league lets nobody wear more than its class's most", () => {
    expect(['master', 'diamond', 'platinum'].map((l) => limitsOf(data, l)!.mythic)).toEqual([6, 4, 1]);
  });
});

describe('the draw', () => {
  it("puts a ladder build on the league's account: links and blessings that don't go there are left out, its Mythics stay", () => {
    const strong: ArenaEntry = { ...own[0]!.entry, mythic: gearIds(own[0]!.entry.gear).slice(0, 1) };
    const e = fitToLeague(easy, 'platinum', strong);
    // A bag can depend on what stars open; then the build isn't drawn.
    const any = [e, ...own.map((o) => fitToLeague(easy, 'platinum', { ...o.entry, mythic: [gearIds(o.entry.gear)[0]!] }))].filter((x) => !!x);
    expect(any.length).toBeGreaterThan(0);
    for (const x of any) {
      expect(entryIssues(easy, limitsOf(easy, 'platinum')!, x)).toEqual([]);
      expect(mythicPieces(x)).toBeGreaterThan(0);
    }
  });

  it('only from its own class, nearly the same builds once, too dear ones never, and nobody when there are too few', () => {
    expect(from.length).toBeGreaterThanOrEqual(arenaRules(data).draw.least);
    expect(candidatesOf(easy, 'diamond', own)).toEqual([]);
    expect(candidatesOf(easy, 'master', [...own, ...own])).toEqual(from);
    expect(candidatesOf(easy, 'master', own.slice(0, 3))).toEqual([]);
    const poor = { ...easy, arena: { ...easy.arena, rules: { ...easy.arena.rules, coins_most: { without: 1, by_stars: [1] } } } };
    expect(candidatesOf(poor, 'master', own)).toEqual([]);
  });

  it('takes the best half of a class, but at least 12 and at most 20 builds', () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ ...own[i % own.length]!, name: `b${i}` }));
    const loose = { ...easy, arena: { ...easy.arena, rules: { ...easy.arena.rules, same_build_pct: 101 } } };
    const top = (n: number) => candidatesOf(loose, 'master', many.slice(0, n)).map((c) => c.name);
    expect(top(8)).toHaveLength(8);
    expect(top(20)).toEqual(many.slice(0, 12).map((b) => b.name));
    expect(top(30)).toHaveLength(15);
    expect(top(60)).toHaveLength(20);
  });

  it('one of the best 3 is the target, 8 of the others play, the same draw for the same day and another one for another day', () => {
    const list: Candidate[] = Array.from({ length: 16 }, (_, i) => ({ code: `c${i}`, name: `b${i}` }));
    const wins = list.map((_, i) => list.map((_, j) => (i === j ? 0.5 : i < j ? 0.75 : 0.25)));
    const day = (n: number, last?: string) => drawFrom(data, `arena-master-2027-02-${String(n).padStart(2, '0')}`, list, wins, last);
    const all = Array.from({ length: 28 }, (_, i) => day(i + 1));
    expect(new Set(all.map((d) => d[0]!.code))).toEqual(new Set(['c0', 'c1', 'c2']));
    expect(all.every((d) => d.length === 9 && new Set(d.map((b) => b.code)).size === 9)).toBe(true);
    expect(day(3)).toEqual(all[2]);
    expect(new Set(all.map((d) => d.map((b) => b.code).sort().join())).size).toBeGreaterThan(20);
    // Not yesterday's target again.
    for (let i = 1; i <= 28; i++) expect(['c0', 'c2', 'c3']).toContain(day(i, 'c1')[0]!.code);
    // The wins are those among the drawn builds.
    const d = all[0]!;
    d.forEach((a, i) => d.forEach((b, j) => expect(a.wins[j]).toBe(i === j ? 50 : Number(a.code.slice(1)) < Number(b.code.slice(1)) ? 75 : 25)));
  });
});

describe('a puzzle with a draw', () => {
  const p = arenaPuzzle(easy, SEED, draws)!;
  it('plays the drawn builds with the league account, and other days and leagues stay as they were', () => {
    expect(p.target.entry).toEqual(decodeLeagueBuild(easy, drawn[0]!.code)!.entry);
    expect(p.others).toHaveLength(drawn.length - 1);
    expect(p.limits.stats).toBeUndefined();
    expect(p.target.rating).toBeGreaterThan(Math.min(...p.others.map((o) => o.rating)));
    const plain = arenaPuzzle(easy, SEED)!;
    expect(arenaCheck(p)).not.toBe(arenaCheck(plain));
    for (const s of ['arena-master-2027-01-06', `arena-diamond-${DAY}`, `arena-random-${DAY}`, 'arena-master-rabc']) expect(arenaCheck(arenaPuzzle(easy, s, draws)!)).toBe(arenaCheck(arenaPuzzle(easy, s)!));
  });

  it('is scored from a code with the same draw, and refused without it instead of scored against other builds', () => {
    const code = encodeArena(p, p.others[0]!.entry);
    const read = decodeArena(easy, code, draws);
    expect(read).toMatchObject({ ok: true });
    expect(read.ok && arenaScore(easy, read.puzzle, read.entry, 1000, 1)).toEqual(arenaScore(easy, p, p.others[0]!.entry, 1000, 1));
    expect(decodeArena(easy, code)).toEqual({ ok: false, why: 'changed' });
  });

  it("a draw this version can't read whole isn't played", () => {
    const odd = { [DAY]: { master: [{ ...drawn[0]!, code: 'OGL1.master.zzz' }, ...drawn.slice(1)] } };
    expect(arenaCheck(arenaPuzzle(easy, SEED, odd)!)).toBe(arenaCheck(arenaPuzzle(easy, SEED)!));
  });

  it("the site's reader keeps whole draws and drops the rest", () => {
    const file: LadderFile = { v: 2, updated: 'x', fights: 100, waiting: 0, left: 0, builds: [] };
    expect(readLadder(file)!.days).toEqual({});
    expect(readLadder({ ...file, days: draws })!.days).toEqual(draws);
    expect(readDraws({ a: { master: drawn, diamond: [drawn[0]], platinum: 'x' }, b: 7, c: { master: [{ code: 1 }, {}] } })).toEqual({ a: { master: drawn }, b: {}, c: {} });
  });
});
