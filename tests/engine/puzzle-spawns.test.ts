/** Pets' items in the puzzles: put anywhere, in codes, and free (owner, 2026-12-30: "let me spawn and rearrange my pets in the puzzles"). */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeEntry, encodeEntry } from '../../src/engine/arena/code';
import { type ArenaEntry, bought, entryIssues, fromArenaBuild, isSameBuild, limitsOf, linkInfo, loadoutOf, profileOf, sideOf } from '../../src/engine/arena/league';
import { realismOf } from '../../src/engine/arena/realism';
import { isSpawnItem } from '../../src/engine/combat/spawns';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { tryLayout } from '../../src/engine/optimizer/arrange';
import { PUZZLE_CODE, decodePuzzle, encodePuzzle } from '../../src/engine/placement/code';
import { makePuzzle } from '../../src/engine/placement/puzzle';
import { puzzleResult } from '../../src/engine/placement/score';
import { tidyWork, withSpawns } from '../../src/ui/state/puzzleBag';

const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
const limits = limitsOf(data, 'platinum')!;
const build = fromArenaBuild(data.arena_builds.find((b) => b.league === 'platinum')!);
const cells = (item: string) => [...String(data.items.get(item)?.footprint)].filter((c) => c === '#').length;
/** Its gear and its two smallest items, so there's room whatever the best build is, and the two pets that bring items. */
const base: ArenaEntry = { ...build, pets: ['venomous_spider', 'butterfly'], placements: [...build.placements.filter((p) => data.gear.has(p.item)), ...build.placements.filter((p) => !data.gear.has(p.item)).sort((a, b) => cells(a.item) - cells(b.item)).slice(0, 2)] };
const spawnsOf = (e: ArenaEntry) => e.placements.filter((p) => isSpawnItem(data, p.item));

describe("pets' items in an arena build", () => {
  const { entry } = tidyWork(data, limits, { entry: base, stored: [] });

  it('are in the bag, may be anywhere they fit, and no more of them than the pets bring', () => {
    expect(spawnsOf(entry).length).toBeGreaterThan(1);
    expect(entryIssues(data, limits, entry)).toEqual([]);
    const one = spawnsOf(entry).at(-1)!;
    expect(entryIssues(data, limits, { ...entry, placements: entry.placements.filter((p) => p !== one) })).toEqual([]);
    expect(entryIssues(data, limits, { ...entry, pets: [] }).join()).toMatch(/The pets and skins don't bring that many/);
  });

  it("don't change what the build costs or which build it is", () => {
    expect(bought(data, entry.placements)).toHaveLength(base.placements.length);
    expect(isSameBuild(data, entry, base)).toBe(true);
    expect(realismOf(data, limits, entry).realism).toBe(realismOf(data, limits, base).realism);
  });

  it('keep their spot in a code', () => {
    const back = decodeEntry(encodeEntry(entry))!;
    expect(back.placements.map((p) => [p.item, p.x, p.y])).toEqual(entry.placements.map((p) => [p.item, p.x, p.y]));
  });

  it('go with their pet, and the storage only keeps gear that is worn and not in the bag', () => {
    expect(spawnsOf(tidyWork(data, limits, { entry: { ...entry, pets: [] }, stored: [] }).entry)).toEqual([]);
    const gear = entry.gear.weapon!;
    const stored = (item: string) => ({ id: 's', item, x: 0, y: 0, rotation: 0 as const, supply: false });
    expect(tidyWork(data, limits, { entry, stored: [stored(gear)] }).stored).toEqual([]);
    const without = { ...entry, placements: entry.placements.filter((p) => p.item !== gear) };
    expect(tidyWork(data, limits, { entry: without, stored: [stored(gear)] }).stored).toHaveLength(1);
    expect(loadoutOf(data, sideOf(data, limits, without)).profile).toEqual(profileOf(data, limits, without));
  });
});

describe("pets' items in a random puzzle", () => {
  const seed = Array.from({ length: 4000 }, (_, i) => `r-s${i}`).find((s) => makePuzzle(data, s).profile.pets.some((p) => data.pets.get(p.id)?.spawns.length))!;
  const p = makePuzzle(data, seed);
  const placed = withSpawns(data, p.profile, p.layout).placements;

  it('start where the battle would put them, so nothing changes until I move one', () => {
    expect(placed.length).toBeGreaterThan(p.layout.placements.length);
    expect(puzzleResult(data, p, placed, { fights: 3 })).toBe(puzzleResult(data, p, p.layout.placements, { fights: 3 }));
  });

  it('are in the code when they are placed; without them a code reads as before', () => {
    const code = encodePuzzle(data, p, placed);
    expect(`look: ${code} gg`.match(PUZZLE_CODE)?.[0]).toBe(code);
    const read = decodePuzzle(data, code);
    expect(read.ok && read.placements.map((q) => [q.item, q.x, q.y, q.rotation])).toEqual(placed.map((q) => [q.item, q.x, q.y, q.rotation]));
    expect(decodePuzzle(data, encodePuzzle(data, p, p.layout.placements))).toMatchObject({ ok: true, placements: p.layout.placements });
    expect(tryLayout(data, p.profile, p.layout, placed)).toBeTruthy();
  });

  it('refuses more of them than the pets bring, and items they do not bring', () => {
    const code = encodePuzzle(data, p, placed);
    expect(decodePuzzle(data, code + code.split('.').at(-1)!)).toMatchObject({ ok: false });
    const plain = encodePuzzle(data, p, p.layout.placements);
    expect(decodePuzzle(data, `${plain}.00n000`)).toEqual({ ok: false, why: 'unreadable' });
  });
});

it('a link says which skill it is and at how many stars (owner, 2026-12-30: "This just shows 2 Kai icons with no star")', () => {
  expect(linkInfo(data, 'enhancement_master')).toMatchObject({ name: 'Enhancement Master', hero: { id: 'kai' }, stars: 4 });
  expect(linkInfo(data, 'sword_master')).toMatchObject({ hero: { id: 'kai' }, stars: 8 });
});
