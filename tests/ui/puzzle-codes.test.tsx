// @vitest-environment jsdom
/** Regular build codes in the puzzles (owner, 2026-12-30: "let me do regular exports from the puzzles", "imports too"). */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { stringify } from 'yaml';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runBattle } from '../../src/engine/combat/battle';
import { entryIssues, loadoutOf } from '../../src/engine/arena/league';
import { arenaPuzzle } from '../../src/engine/arena/puzzle';
import { applySetup } from '../../src/engine/layoutSetup';
import { loadGameDataFromDir, readDataDir } from '../../src/engine/loader-node';
import { type Loadout, buildLoadout } from '../../src/engine/loadout';
import { makePuzzle } from '../../src/engine/placement/puzzle';
import { opponentOf, puzzleEnemy, puzzleMode } from '../../src/engine/placement/score';
import { readAccount, readBuild } from '../../src/engine/saves';
import { DEFAULT_PARTS, decodeBuildCode } from '../../src/engine/saves/buildCode';
import { PuzzlePage } from '../../src/ui/components/PuzzlePage';
import { arenaFromCode, arrangementFromCode, puzzleBuildCode } from '../../src/ui/state/puzzleCodes';
import { enginePool } from '../../src/ui/workers/pool';

const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
enginePool().setData(readDataDir(join(__dirname, '../../data')));
const master = arenaPuzzle(data, 'arena-master-2026-12-30')!;
const platinum = arenaPuzzle(data, 'arena-platinum-2026-12-30')!;
/** What the Build page makes of a code with its profile. */
const opened = (code: string): Loadout => {
  const d = decodeBuildCode(code);
  const { layout, notes } = readBuild(stringify(d.build), { data });
  expect(notes).toEqual([]);
  return buildLoadout(data, applySetup(readAccount(stringify(d.account)).profile, layout.setup), layout);
};
const fight = (lo: Loadout, foe: Parameters<typeof runBattle>[1], mode: 'arena' | 'sandbox' = 'arena') => {
  const r = runBattle(lo, foe, { mode, seed: 5 });
  return [r.winner, r.duration, r.player, r.enemy];
};
const lines = (ps: readonly { item: string; x: number; y: number; rotation: number }[]) => ps.map((p) => `${p.item} ${p.x} ${p.y} ${p.rotation}`).sort();

describe('A puzzle build as a regular code', () => {
  it('fights in the regular simulator exactly as in the arena puzzle, for every build of the day', () => {
    const [foe, ...rest] = [master.target, ...master.others];
    for (const r of rest) {
      const code = puzzleBuildCode(r.name, r.profile, r.layout, DEFAULT_PARTS, true);
      const enemy = opponentOf(foe!.profile, foe!.layout);
      expect(fight(opened(code), enemy), r.name).toEqual(fight(loadoutOf(data, r), enemy));
    }
  });

  it("so does a random puzzle's", () => {
    for (const seed of ['r-t1', 'r-t2', 'r-t3', 'r-t4', 'r-t5', 'r-t6']) {
      const p = makePuzzle(data, seed);
      const mode = puzzleMode(p) as 'arena' | 'sandbox';
      expect(fight(opened(puzzleBuildCode('Puzzle', p.profile, p.layout, DEFAULT_PARTS, true)), puzzleEnemy(data, p), mode), seed).toEqual(fight(buildLoadout(data, p.profile, p.layout), puzzleEnemy(data, p), mode));
    }
  });

  it('comes back into the arena puzzle as it was', () => {
    for (const r of [master.target, ...master.others]) {
      const back = arenaFromCode(data, master.limits, puzzleBuildCode(r.name, r.profile, r.layout, DEFAULT_PARTS, true), { entry: master.target.entry, stored: [] });
      expect(back.left, r.name).toEqual([]);
      const { placements, ...rest } = back.work.entry;
      const { placements: was, ...before } = r.entry;
      expect(lines(placements)).toEqual(expect.arrayContaining(lines(was)));
      expect({ ...rest, blessings: rest.blessings ?? [], skins: rest.skins ?? [], mythic: [...rest.mythic].sort() }).toEqual({ ...before, blessings: before.blessings ?? [], skins: before.skins ?? [], mythic: [...new Set(before.mythic)].sort() });
    }
  });

  it("gets the league's limits: a Master build in Platinum has no more Mythic gear, links or blessings than allowed", () => {
    for (const r of [master.target, ...master.others]) {
      const { work } = arenaFromCode(data, platinum.limits, puzzleBuildCode(r.name, r.profile, r.layout, DEFAULT_PARTS, true), { entry: platinum.target.entry, stored: [] });
      // Which pets fit depends on the league too: the page says so and the player picks.
      expect(entryIssues(data, platinum.limits, work.entry).filter((i) => !/pets/i.test(i)), r.name).toEqual([]);
    }
  });

  it('without its profile keeps the links and blessings of the same hero only', () => {
    const r = master.target;
    const code = puzzleBuildCode(r.name, r.profile, r.layout, DEFAULT_PARTS, false);
    const same = arenaFromCode(data, master.limits, code, { entry: r.entry, stored: [] });
    expect([same.bare, same.work.entry.links]).toEqual([true, r.entry.links]);
    const other = master.others.find((o) => o.entry.hero !== r.entry.hero)!;
    expect(arenaFromCode(data, master.limits, code, { entry: other.entry, stored: [] }).work.entry.links).toEqual([]);
  });

  it("puts a random puzzle's items where the code has them, and refuses a code with none of them", () => {
    const p = makePuzzle(data, 'r-t1');
    const moved = { ...p.layout, placements: p.layout.placements.slice(1) };
    const got = arrangementFromCode(data, p.layout.placements, p.layout, puzzleBuildCode('Puzzle', p.profile, moved, DEFAULT_PARTS, true));
    expect(lines(got.placements)).toEqual(lines(moved.placements));
    expect(got.others).toBe(0);
    expect(() => arrangementFromCode(data, p.layout.placements, p.layout, puzzleBuildCode('Puzzle', p.profile, { ...p.layout, placements: [] }, DEFAULT_PARTS, true))).toThrow(/none of its items/);
  });
});

describe('Import and Export on the Puzzle page', () => {
  const said: string[] = [];
  beforeEach(() => {
    localStorage.clear();
    said.length = 0;
  });
  afterEach(cleanup);
  const open = (link: string) => render(<PuzzlePage data={data} say={(t) => said.push(t)} link={link} />);
  const press = (name: string, at: HTMLElement = document.body) => fireEvent.click(within(at).getByRole('button', { name }));
  const code = () => (screen.getByLabelText('Build code') as HTMLTextAreaElement).value;

  it("exports the build and the target's, with the puzzle's profile in it; Import opens one and Undo brings the old one back", () => {
    open(platinum.seed);
    press('Export');
    expect(decodeBuildCode(code()).account).not.toBeNull();
    press('Cancel');
    fireEvent.click(document.querySelector('button.puzzle-foe')!);
    press('Export', screen.getByRole('dialog'));
    expect(screen.getByRole('dialog').textContent).toContain(platinum.target.name);
    press('Cancel');
    const other = platinum.others.find((o) => o.entry.hero !== platinum.target.entry.hero)!;
    const heroPicture = () => document.querySelector('.arena-bag img')!.getAttribute('src');
    const was = heroPicture();
    press('Import');
    fireEvent.change(screen.getByLabelText('Paste a build code'), { target: { value: puzzleBuildCode(other.name, other.profile, other.layout, DEFAULT_PARTS, true) } });
    press('Import', screen.getByRole('dialog'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(heroPicture()).not.toBe(was);
    expect(said.at(-1)).toMatch(/^Opened the build at Platinum's stars and rarities\./);
    press('Undo');
    expect(heroPicture()).toBe(was);
  });

  it('puts the items of a random puzzle in the bag from a code', () => {
    const p = makePuzzle(data, 'r-t1');
    open(p.seed);
    expect((screen.getByRole('button', { name: 'Export' }) as HTMLButtonElement).disabled).toBe(true);
    press('Import');
    fireEvent.change(screen.getByLabelText('Paste a build code'), { target: { value: puzzleBuildCode('Puzzle', p.profile, p.layout, DEFAULT_PARTS, true) } });
    press('Import', screen.getByRole('dialog'));
    expect(document.querySelector('.puzzle-left')).toBeNull();
    press('Export');
    expect(decodeBuildCode(code()).build.placements).toHaveLength(p.layout.placements.length);
  });
});
