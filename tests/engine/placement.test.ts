/** Placement puzzles, the learned placement table, and what Optimize does with it (Discord idea, 2026-12-28). */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { loadGameData } from '../../src/engine/loader';
import { buildLoadout } from '../../src/engine/loadout';
import { optimize, tryLayout } from '../../src/engine/optimize';
import { PUZZLE_CODE, dailySeed, dayOf, decodePuzzle, encodePuzzle, isPuzzleSeed, puzzleCheck } from '../../src/engine/placement/code';
import { type ScoredLayout, learn } from '../../src/engine/placement/learn';
import { type Puzzle, fromStrongBuild, makePuzzle } from '../../src/engine/placement/puzzle';
import { puzzleEnemy, puzzleOptimize, puzzleResult, puzzleScore } from '../../src/engine/placement/score';
import { connections, layoutWorth, searchByTable } from '../../src/engine/placement/table';
import { Rng } from '../../src/engine/rng';
import { orderScore } from '../../tools/placement/order';

const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
const run = <T, R>(g: Generator<T, R>) => {
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value;
};
const seeds = ['daily-2026-12-29', 'a', 'b', 'c', 'd'];

describe('puzzles', () => {
  it('the same seed deals the same puzzle, another seed another one', () => {
    expect(makePuzzle(data, 'a')).toEqual(makePuzzle(data, 'a'));
    expect(makePuzzle(data, 'a').layout).not.toEqual(makePuzzle(data, 'b').layout);
  });

  it('every item fits the bag, with gear and shop items the hero can have', () => {
    for (const s of seeds) {
      const p = makePuzzle(data, s);
      const lo = tryLayout(data, p.profile, p.layout, p.layout.placements)!;
      expect(lo, s).not.toBeNull();
      expect(lo.issues.filter((i) => i.level === 'error')).toEqual([]);
      expect(p.layout.placements.length).toBeGreaterThanOrEqual(8);
      expect(new Set(p.layout.placements.map((q) => q.id)).size).toBe(p.layout.placements.length);
    }
  });

  it("come with the class's bags of different sizes, except the days before that was so", () => {
    const slots = (p: Puzzle) => p.layout.bag?.mask.filter(Boolean).length ?? 48;
    const all = Array.from({ length: 24 }, (_, i) => makePuzzle(data, `size${i}`, { goal: 'damage' }));
    expect(new Set(all.map(slots))).toEqual(new Set([26, 32, 38, 48]));
    for (const p of all) {
      expect(tryLayout(data, p.profile, p.layout, p.layout.placements)).not.toBeNull();
      // The gear is always there: one weapon, one shield, two rings, two gloves.
      expect(p.layout.placements.filter((q) => data.gear.has(q.item))).toHaveLength(6);
    }
    // Played already when smaller bags came: the same puzzle, so the codes still count.
    expect(puzzleCheck(data, makePuzzle(data, 'daily-2026-12-29'))).toBe('9uuz82');
    expect(puzzleCheck(data, makePuzzle(data, 'daily-2026-12-30'))).toBe('157zgoj');
    const later = ['2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04'].map((d) => slots(makePuzzle(data, dailySeed(d))));
    expect(Math.min(...later)).toBeLessThan(48);
  });

  it('a new item in the data leaves the other draws alone', () => {
    const more = { ...data, items: new Map(data.items) };
    more.items.set('zz_new', { ...data.items.get('rock')!, id: 'zz_new' });
    const same = Array.from({ length: 12 }, (_, i) => `s${i}`).filter((s) => {
      const deal = (d: typeof data) => makePuzzle(d, s, { goal: 'damage', strong: false });
      const [a, b] = [deal(data), deal(more)];
      return JSON.stringify(a.layout.placements) === JSON.stringify(b.layout.placements);
    });
    expect(same.length).toBeGreaterThanOrEqual(9);
  });
});

describe('opponents', () => {
  const wins = Array.from({ length: 30 }, (_, i) => `w${i}`).map((s) => makePuzzle(data, s)).filter((p) => p.goal === 'win').slice(0, 8);

  it('are strong builds of several kinds that fit their bag, Spike included', () => {
    const names = data.strong_builds.map((b) => b.name);
    expect(new Set(names).size).toBeGreaterThanOrEqual(6);
    for (const kind of ['Spike', 'Burn', 'Poison']) expect(names.filter((n) => n === kind).length, kind).toBeGreaterThanOrEqual(2);
    expect(data.strong_builds.some((b) => b.gear.shield === 'celestial_shield')).toBe(true);
    for (const b of data.strong_builds) {
      const { profile, layout } = fromStrongBuild(b);
      expect(tryLayout(data, profile, layout, layout.placements), `${b.hero} ${b.name}`).not.toBeNull();
    }
  });

  it("players' own ideas bring their artifact, pets and Mythic gear, and the command that makes the rest again keeps them", () => {
    const own = data.strong_builds.filter((b) => b.by_hand);
    expect(own.map((b) => b.name)).toEqual(['Thunder Dragon', 'Execute', "Belladonna's Tear"]);
    const { profile, layout } = fromStrongBuild(own[2]!);
    expect(profile.artifacts).toEqual([{ id: 'elderwood_bow', stars: 4 }]);
    expect(profile.gear.rings.map((r) => r.rarity)).toEqual(['mythic', 'legendary']);
    const dummy = (p: typeof profile) => puzzleResult(data, { seed: 'x', goal: 'damage', profile: p, layout }, layout.placements, { fights: 5 });
    // The ring (the dummy goes Berserk at 10 s here), the artifact and the spider's eggs each matter to it.
    const all = dummy(profile);
    expect(all).toBeGreaterThan(1.2 * dummy({ ...profile, artifacts: [] }));
    expect(all).toBeGreaterThan(1.2 * dummy({ ...profile, pets: [] }));
    expect(all).toBeGreaterThan(1.2 * dummy({ ...profile, gear: { ...profile.gear, rings: profile.gear.rings.map((r) => ({ ...r, rarity: 'legendary' as const })) } }));
    expect(puzzleCheck(data, { seed: 'x', goal: 'damage', profile, layout })).not.toBe(puzzleCheck(data, { seed: 'x', goal: 'damage', profile: { ...profile, pets: [] }, layout }));
  });

  it('nearly always beat the bag as dealt, but not by so much that arranging it well is hopeless', () => {
    expect(wins.length).toBe(8);
    const dealt = wins.map((p) => puzzleResult(data, p, p.layout.placements, { fights: 10 }));
    // A few fights only ever end one way or the other, so one of them may be off.
    expect(dealt.filter((r) => r > 25).length, dealt.join()).toBeLessThanOrEqual(1);
    expect(dealt.filter((r) => r < -85).length, dealt.join()).toBeLessThanOrEqual(1);
  });

  it("another opponent changes the puzzle's check", () => {
    const [p, q] = wins as [Puzzle, Puzzle];
    expect(puzzleCheck(data, { ...p, opponent: q.opponent })).not.toBe(puzzleCheck(data, p));
  });

  it("the daily puzzle always deals a strong build's items; without strong builds there are only damage puzzles", () => {
    const itemsOf = (b: (typeof data.strong_builds)[number]) => b.bag.map((x) => x.split(' ')[0]!);
    // A smaller bag has some of them.
    const partOf = (all: string[], some: string[]) => some.every((x) => some.filter((y) => y === x).length <= all.filter((y) => y === x).length);
    for (const d of ['2026-12-29', '2027-01-01', '2027-02-03']) {
      const { hero, placements } = makePuzzle(data, dailySeed(d)).layout;
      expect(data.strong_builds.some((b) => b.hero === hero && partOf(itemsOf(b), placements.map((x) => x.item))), d).toBe(true);
    }
    for (const s of seeds) expect(makePuzzle({ ...data, strong_builds: [] }, s).goal).toBe('damage');
  });
});

describe('puzzle codes', () => {
  const p = makePuzzle(data, 'a');
  const code = encodePuzzle(data, p, p.layout.placements);

  it('read back as the same puzzle and spots, also inside a message', () => {
    expect(code).toMatch(PUZZLE_CODE);
    expect(code.length).toBeLessThan(120);
    for (const text of [code, `my try: ${code} gg`, code.toLowerCase()]) expect(decodePuzzle(data, text)).toEqual({ ok: true, puzzle: p, placements: p.layout.placements });
  });

  it('refuse anything else: nonsense, overlapping items, spots outside, and a puzzle that has changed', () => {
    const [head, seed, check, spots] = code.split('.') as [string, string, string, string];
    const read = (...parts: string[]) => decodePuzzle(data, parts.join('.'));
    expect(decodePuzzle(data, 'hello')).toEqual({ ok: false, why: 'unreadable' });
    expect(read(head, seed, check, spots.slice(3))).toEqual({ ok: false, why: 'unreadable' });
    expect(read(head, seed, check, `${spots.slice(0, 2)}9${spots.slice(3)}`)).toEqual({ ok: false, why: 'unreadable' });
    expect(read(head, seed, 'zzz', spots)).toEqual({ ok: false, why: 'changed' });
    expect(read(head, seed, check, spots.slice(0, 3).repeat(spots.length / 3))).toEqual({ ok: false, why: 'does_not_fit' });
    expect(read(head, seed, check, `zz0${spots.slice(3)}`)).toEqual({ ok: false, why: 'does_not_fit' });
  });

  it("a changed item shape changes the puzzle's check", () => {
    const id = p.layout.placements.at(-1)!.item;
    const other = { ...data, items: new Map(data.items).set(id, { ...data.items.get(id)!, shape: [...data.items.get(id)!.shape!, 'x'] as never }) };
    expect(puzzleCheck(other, p)).not.toBe(puzzleCheck(data, p));
  });

  it("a day's puzzle has the day in its seed", () => {
    expect(dayOf(dailySeed('2026-12-29'))).toBe('2026-12-29');
    expect(dayOf('r-123')).toBeNull();
    expect(isPuzzleSeed(dailySeed('2026-12-29'))).toBe(true);
    expect(isPuzzleSeed('No spaces.')).toBe(false);
  });
});

describe('the placement table', () => {
  it('is in the data, with no problems, for both aims', () => {
    expect(data.placement!.trained.puzzles).toBeGreaterThan(1000);
    for (const goal of ['damage', 'win'] as const) expect(Object.keys(data.placement![goal].pairs).length).toBeGreaterThan(500);
  });

  it('a broken file is reported and left out', () => {
    const r = loadGameData([{ path: 'placement_table.yaml', text: 'trained: { date: x, puzzles: 1, layouts: 1 }\ndamage: { gives: {}, pairs: { a: oops } }\nwin: { gives: {}, pairs: {} }' }] as never);
    expect(r.data.placement).toBeNull();
    expect(r.issues.some((i) => i.file === 'placement_table.yaml')).toBe(true);
  });

  it('learning finds which connections help, and compares a puzzle only with itself', () => {
    const rng = new Rng(1);
    const rows: ScoredLayout[] = [];
    for (let p = 0; p < 40; p++) {
      for (let l = 0; l < 8; l++) {
        const [good, bad] = [rng.int(2), rng.int(2)];
        // Strong puzzles (p) don't make their connections look good.
        rows.push({ p, y: p * 5 + 0.3 * good - 0.2 * bad, c: { ...(good ? { 'a>b': 1 } : {}), ...(bad ? { 'c>d': 1 } : {}) } });
      }
    }
    const w = learn(rows);
    expect(w.gives.a! + w.pairs['a>b']!).toBeCloseTo(0.3, 1);
    expect(w.gives.c! + w.pairs['c>d']!).toBeCloseTo(-0.2, 1);
    expect(orderScore(w, rows)).toBeGreaterThan(0.95);
    expect(orderScore({ gives: {}, pairs: {} }, rows)).toBe(0);
  });

  it('an approved entry (more weight) moves the table more than a random layout', () => {
    const rows = (weight?: number): ScoredLayout[] => [
      { p: 1, y: 0, c: {} },
      { p: 1, y: 1, c: { 'a>b': 1 }, weight },
    ];
    expect(learn(rows(4)).gives.a!).toBeGreaterThan(learn(rows()).gives.a!);
  });

  it('its search finds layouts that fit, are worth more, and leave fixed items alone', () => {
    const p = makePuzzle(data, 'a');
    const w = data.placement!.damage;
    const lo = buildLoadout(data, p.profile, p.layout);
    const fixed = p.layout.placements[0]!;
    const found = searchByTable(data, w, lo, p.layout.placements, new Rng(1), { keep: 5, fixed: new Set([fixed.id!]) });
    expect(found).toHaveLength(5);
    for (const f of found) {
      const there = tryLayout(data, p.profile, p.layout, f.placements)!;
      expect(there).not.toBeNull();
      // The quick count in the search and the real one agree.
      expect(layoutWorth(w, there)).toBeCloseTo(f.worth, 5);
      expect(f.placements.find((x) => x.id === fixed.id)).toEqual(fixed);
    }
    expect(found[0]!.worth).toBeGreaterThan(layoutWorth(w, lo));
    expect(found.map((f) => f.worth)).toEqual(found.map((f) => f.worth).sort((a, b) => b - a));
  });

  it("only counts connections that do something: an item the giver's effects work on", () => {
    const p = makePuzzle(data, 'a');
    const lo = buildLoadout(data, p.profile, p.layout);
    const all = connections(lo);
    for (const id of lo.entries.keys()) for (const c of connections(lo, id)) expect(all).toContainEqual(c);
  });
});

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
  });
});

it("Optimize's search has 100 fights an arrangement (owner, 2026-12-30), except in daily puzzles that were live before", () => {
  const seeds = (seed: string) => puzzleOptimize(makePuzzle(data, seed)).seeds;
  expect(['daily-2026-12-31', 'r-1'].map(seeds)).toEqual([100, 100]);
  expect(['daily-2026-12-29', 'daily-2026-12-30'].map(seeds)).toEqual([8, 8]);
});

it('a score of 100 is as good as Optimize', () => {
  expect(puzzleScore({ goal: 'damage' }, 500, 500)).toBe(100);
  expect(puzzleScore({ goal: 'damage' }, 612.34, 500)).toBe(122.5);
  expect(puzzleScore({ goal: 'damage' }, 5, 0)).toBe(0);
  // Against an opponent: 100 plus how much more HP % is left, so a narrow loss still scores.
  expect(puzzleScore({ goal: 'win' }, 30, 30)).toBe(100);
  expect(puzzleScore({ goal: 'win' }, -20, 30)).toBe(50);
  expect(puzzleScore({ goal: 'win' }, -100, 60)).toBe(0);
});
