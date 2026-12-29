// @vitest-environment jsdom
/** The arena puzzles and the best builds on the Puzzle page (owner and players, 2026-12-29). */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeArena, encodeArena } from '../../src/engine/arena/code';
import { arenaCheck, arenaPuzzle, arenaScore } from '../../src/engine/arena/puzzle';
import { loadGameDataFromDir, readDataDir } from '../../src/engine/loader-node';
import { PuzzlePage } from '../../src/ui/components/PuzzlePage';
import { readArena, saveArena } from '../../src/ui/state/arenas';
import { enginePool } from '../../src/ui/workers/pool';

const { data: all } = loadGameDataFromDir(join(__dirname, '../../data'));
enginePool().setData(readDataDir(join(__dirname, '../../data')));
/** Three builds per league are enough here: fewer fights. */
const data = { ...all, arena_builds: ['master', 'diamond', 'platinum'].flatMap((l) => all.arena_builds.filter((b) => b.league === l && !b.any_coins).slice(0, 3)) };
const SEED = 'arena-diamond-2026-12-30';
const P = arenaPuzzle(data, SEED)!;

const copied: string[] = [];
const said: string[] = [];
beforeEach(() => {
  localStorage.clear();
  copied.length = said.length = 0;
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(async (t: string) => void copied.push(t)) } });
});
afterEach(cleanup);
const open = (link: string | null) => render(<PuzzlePage data={data} say={(t) => said.push(t)} link={link} />);
const score = () => screen.getByLabelText('My score').textContent!;
const scored = () => waitFor(() => expect(score()).toMatch(/^\d+\.\d$/), { timeout: 25000 });
const copyButton = () => screen.getByRole('button', { name: /Copy my best/ }) as HTMLButtonElement;

describe('Arena puzzle', () => {
  it("starts from the target's own build, scores it the way the bot does, and doesn't call it a discovery", async () => {
    open(SEED);
    expect(screen.getByRole('tab', { name: 'Diamond' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText(P.target.name)).toBeTruthy();
    expect(screen.getByRole('list', { name: "The league's other builds" }).children).toHaveLength(P.others.length);
    await scored();
    expect(score()).toBe(arenaScore(data, P, P.target.entry).score.toFixed(1));
    expect(screen.getByText(`Already in the league: ${P.target.name}`)).toBeTruthy();
    expect(copyButton().disabled).toBe(true);
  }, 40000);

  it('changing it counts: the code for Discord holds the best build so far', async () => {
    const own = { ...P.target.entry, placements: P.target.entry.placements.filter((q, i) => data.gear.has(q.item) || i % 2) };
    saveArena(SEED, { check: arenaCheck(P), now: own });
    open(SEED);
    await scored();
    expect(copyButton().disabled).toBe(false);
    fireEvent.click(copyButton());
    await waitFor(() => expect(copied).toHaveLength(1));
    const read = decodeArena(data, copied[0]!);
    expect(read).toMatchObject({ ok: true, puzzle: { seed: SEED } });
    expect(read.ok && read.entry.placements).toHaveLength(own.placements.length);
    expect(said[0]).toMatch(/\/submit/);
  }, 40000);

  it('another hero loses what they can\'t buy and the links that aren\'t theirs; Undo brings it back', () => {
    open(SEED);
    const before = readArena(SEED, arenaCheck(P))!.now;
    const mine = data.heroes.get(before.hero)!;
    const other = [...data.heroes.values()].find((h) => h.class !== mine.class)!;
    fireEvent.click(within(screen.getByRole('list', { name: 'Hero slot' })).getByRole('listitem'));
    fireEvent.click(screen.getByRole('option', { name: new RegExp(`^${other.name}`) }));
    const now = readArena(SEED, arenaCheck(P))!.now;
    expect(now.hero).toBe(other.id);
    expect(now.links).toEqual([]);
    for (const p of now.placements) expect(data.items.get(p.item)?.class_restriction.filter((c) => c !== other.class) ?? []).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(readArena(SEED, arenaCheck(P))!.now).toEqual(before);
  });

  it('new gear takes the old piece\'s place, and Mythic pieces stay within the limit', () => {
    open(SEED);
    const before = readArena(SEED, arenaCheck(P))!.now;
    const to = [...data.gear.values()].find((g) => g.slot === 'shield' && g.s_rank && g.id !== before.gear.shield)!;
    fireEvent.click(within(screen.getByRole('list', { name: 'Gear slots' })).getAllByRole('listitem')[1]!);
    fireEvent.click(screen.getByRole('option', { name: new RegExp(`^${to.name.replace(/'/g, ".")}`) }));
    const now = readArena(SEED, arenaCheck(P))!.now;
    expect(now.gear.shield).toBe(to.id);
    expect(now.placements.some((p) => p.item === before.gear.shield)).toBe(false);
    expect(now.mythic.length).toBe(before.mythic.length);
  });

  it('says what breaks the league\'s rules instead of a score', () => {
    const items = P.target.entry.placements;
    saveArena(SEED, { check: arenaCheck(P), now: { ...P.target.entry, placements: [items[0]!, { ...items[1]!, x: items[0]!.x, y: items[0]!.y }] } });
    open(SEED);
    expect(score()).toBe('-');
    expect(document.querySelector('.arena-problem.bad')!.textContent).not.toBe('');
  });

  it('opens a build somebody sent, and says so when the data changed since', () => {
    const e = { ...P.target.entry, placements: P.target.entry.placements.slice(0, 6) };
    open(encodeArena(P, e));
    expect(readArena(SEED, arenaCheck(P))!.now.placements).toHaveLength(6);
    cleanup();
    open(`OGA1.${SEED}.zzz.${encodeArena(P, e).split('.').at(-1)}`);
    expect(said[0]).toMatch(/another version of the game data/);
  });
});

describe('Best builds', () => {
  it('shows the best of each league with its starting equipment, and opens it in its league', async () => {
    open('best');
    for (const l of ['Master', 'Diamond', 'Platinum']) {
      const b = data.arena_builds.find((x) => x.league === l.toLowerCase())!;
      const box = within(screen.getByRole('region', { name: l }));
      expect(box.getByText(data.heroes.get(b.hero)!.name)).toBeTruthy();
      for (const id of b.start!) expect(box.getAllByAltText(data.items.get(id)!.name).length).toBeGreaterThan(0);
      expect(box.getByText(/rerolls$/)).toBeTruthy();
    }
    const platinum = within(screen.getByRole('region', { name: 'Platinum' }));
    fireEvent.click(within(platinum.getByRole('list', { name: 'Platinum builds' })).getAllByRole('listitem')[1]!);
    fireEvent.click(platinum.getByRole('button', { name: 'Try it' }));
    expect(screen.getByRole('tab', { name: 'Platinum' }).getAttribute('aria-selected')).toBe('true');
    const second = data.arena_builds.filter((b) => b.league === 'platinum')[1]!;
    expect(screen.getByRole('listitem', { name: new RegExp(`^Hero: ${data.heroes.get(second.hero)!.name}`) })).toBeTruthy();
  }, 40000);

  it('remembers which puzzles were open', () => {
    open(null);
    expect(screen.getByRole('tab', { name: 'Arena' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: 'Placement' }));
    cleanup();
    open(null);
    expect(screen.getByRole('tab', { name: 'Placement' }).getAttribute('aria-selected')).toBe('true');
  });
});
