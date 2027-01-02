// @vitest-environment jsdom
/** The Puzzle page (Discord idea, 2026-12-29): play a dealt bag against Optimize, and copy the code for `/submit`. */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadGameDataFromDir, readDataDir } from '../../src/engine/loader-node';
import { decodePuzzle, encodePuzzle, puzzleCheck, puzzleSeedFromHash } from '../../src/engine/placement/code';
import { type Puzzle, makePuzzle, scatter } from '../../src/engine/placement/puzzle';
import { Rng } from '../../src/engine/rng';
import { buildLoadout } from '../../src/engine/loadout';
import { combineMonteCarlo, runMonteCarlo, runMonteCarloPart } from '../../src/engine/combat/montecarlo';
import { PUZZLE_FIGHTS, puzzleEnemy } from '../../src/engine/placement/score';
import { workRows } from '../../src/ui/components/PuzzleBreakdown';
import { PuzzlePage } from '../../src/ui/components/PuzzlePage';
import { enginePool } from '../../src/ui/workers/pool';
import { STORAGE_COLS, allStored, freeSpot } from '../../src/ui/state/puzzleStorage';
import { readPuzzle, savePuzzle } from '../../src/ui/state/puzzles';
import { getSettings } from '../../src/ui/settings';
import { dealUntil } from '../puzzles';

const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
enginePool().setData(readDataDir(join(__dirname, '../../data')));
/** Pets that bring items of their own have a test for themselves. */
const plain = (p: Puzzle) => !p.profile.pets.some((q) => data.pets.get(q.id)?.spawns.length);
const first = (goal: Puzzle['goal']) => dealUntil(data, 'r-t', (p) => p.goal === goal && plain(p), 1, 60)[0]!;
const DAMAGE = first('damage');
const WIN = first('win');
const another = (p: Puzzle) => scatter(data, p.profile, p.layout, p.layout.placements, new Rng('mine'))!;

const copied: string[] = [];
const said: string[] = [];
beforeEach(() => {
  localStorage.clear();
  copied.length = said.length = 0;
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(async (t: string) => void copied.push(t)) } });
});
afterEach(cleanup);

/** Optimize's result is saved already, so the test doesn't wait for its search. */
const open = (p: Puzzle, link = p.seed, par = 1e6) => {
  savePuzzle(p.seed, { check: puzzleCheck(data, p), now: p.layout.placements, fights: PUZZLE_FIGHTS, par: { result: par, wins: 0.5, placements: p.layout.placements.map((q) => ({ ...q, x: q.x + 1 })) } });
  return render(<PuzzlePage data={data} say={(t) => said.push(t)} link={link} />);
};
const score = () => screen.getByLabelText('My score').textContent!;
const left = () => document.querySelector('.puzzle-left')?.textContent;
const tile = (name: string) => within(screen.getByRole('list', { name: 'Scores' })).getByRole('button', { name: new RegExp(`^${name}`) }) as HTMLButtonElement;

/** The page only fights when asked (owner, 2026-12-30). */
const check = () => fireEvent.click(screen.getByRole('button', { name: 'Check' }));

describe('Puzzle page', () => {
  it('starts with every item in the storage: no score, and nothing to send', async () => {
    savePuzzle(DAMAGE.seed, { check: 'old', now: [] });
    render(<PuzzlePage data={data} say={(t) => said.push(t)} link={DAMAGE.seed} />);
    const n = DAMAGE.layout.placements.length;
    expect(within(screen.getByRole('region', { name: 'Storage' })).getAllByTitle(/in storage/)).toHaveLength(n);
    expect(document.querySelectorAll('.puzzle-bag .item-cell')).toHaveLength(0);
    expect([score(), left()]).toEqual(['-', `${n} left`]);
    expect(screen.getByText(new RegExp(`${DAMAGE.layout.bag?.mask.filter(Boolean).length ?? 48} slots`))).toBeTruthy();
    expect((screen.getByRole('button', { name: /Copy my best/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('scores the bag, also with items missing (owner, 2026-12-30), but only a full one is my best; Delete puts an item in a free spot of the storage', async () => {
    open(DAMAGE);
    expect(screen.getByText('Target dummy')).toBeTruthy();
    await new Promise((r) => setTimeout(r, 1000));
    expect(score()).toBe('-');
    check();
    await waitFor(() => expect(score()).toMatch(/^\d+\.\d$/), { timeout: 20000 });
    expect(tile('Optimize').textContent).toContain('100.0');
    fireEvent.click(document.querySelector('.puzzle-bag .item-cell')!);
    fireEvent.keyDown(document.querySelector('.puzzle-bag .bag')!, { key: 'Delete' });
    expect(left()).toBe('1 left');
    check();
    await waitFor(() => expect(score()).toMatch(/^\d+\.\d$/), { timeout: 20000 });
    expect(screen.getByText(/ in 30 s$/)).toBeTruthy();
    const saved = readPuzzle(DAMAGE.seed, puzzleCheck(data, DAMAGE))!;
    expect([saved.now.length, saved.stored!.length]).toEqual([DAMAGE.layout.placements.length - 1, 1]);
    // The dealt bag was full, so it's my best; the one with an item missing isn't.
    expect(saved.best!.placements).toHaveLength(DAMAGE.layout.placements.length);
    expect(readPuzzle(DAMAGE.seed, puzzleCheck(data, DAMAGE))!.best!.placements).toHaveLength(DAMAGE.layout.placements.length);
  }, 30000);

  it('breaks down what each item did (owner, 2026-12-29), also while items are still missing', async () => {
    open(DAMAGE);
    check();
    const list = await screen.findByRole('list', { name: 'What each item did' }, { timeout: 20000 });
    const lines = within(list).getAllByRole('listitem');
    expect(lines.length).toBeGreaterThanOrEqual(DAMAGE.layout.placements.length);
    expect(lines[0]!.textContent).toMatch(/\d+%$/);
    fireEvent.click(screen.getByRole('button', { name: 'Details' }));
    expect(within(await screen.findByRole('dialog')).getByRole('region', { name: 'Battle breakdown' })).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
    fireEvent.click(document.querySelector('.puzzle-bag .item-cell')!);
    fireEvent.keyDown(document.querySelector('.puzzle-bag .bag')!, { key: 'Delete' });
    expect(left()).toBe('1 left');
    check();
    await waitFor(() => expect(document.querySelector('.puzzle-breakdown:not(.old)')).toBeTruthy(), { timeout: 20000 });
    fireEvent.click(screen.getByRole('button', { name: 'Empty the bag' }));
    expect(screen.queryByRole('list', { name: 'What each item did' })).toBeNull();
  }, 60000);

  it("somebody's shared arrangement opens but isn't mine to send; the bag empties and fills again with a click", async () => {
    open(DAMAGE, encodePuzzle(data, DAMAGE, another(DAMAGE)));
    check();
    await waitFor(() => expect(score()).toMatch(/\d/), { timeout: 20000 });
    expect((screen.getByRole('button', { name: /Copy my best/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Empty the bag' }));
    await waitFor(() => expect(readPuzzle(DAMAGE.seed, puzzleCheck(data, DAMAGE))).toMatchObject({ now: [], stored: { length: DAMAGE.layout.placements.length } }));
    // Undo goes back to the shared one.
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(readPuzzle(DAMAGE.seed, puzzleCheck(data, DAMAGE))!.now).toEqual(another(DAMAGE)));
  }, 30000);

  it('copies my best as a code the bot reads', async () => {
    const mine = another(DAMAGE);
    savePuzzle(DAMAGE.seed, { check: puzzleCheck(data, DAMAGE), now: mine, fights: PUZZLE_FIGHTS, best: { result: 2e6, wins: 0, placements: mine }, par: { result: 1e6, wins: 0, placements: DAMAGE.layout.placements } });
    render(<PuzzlePage data={data} say={(t) => said.push(t)} link={DAMAGE.seed} />);
    expect(tile('My best').textContent).toContain('200.0');
    fireEvent.click(screen.getByRole('button', { name: /Copy my best/ }));
    await waitFor(() => expect(copied).toHaveLength(1));
    expect(decodePuzzle(data, copied[0]!)).toMatchObject({ ok: true, placements: mine });
    expect(said.at(-1)).toMatch(/\/submit/);
  });

  it('fights my best again when it was saved with another number of fights', async () => {
    const mine = another(DAMAGE);
    savePuzzle(DAMAGE.seed, { check: puzzleCheck(data, DAMAGE), now: [], best: { result: 1, wins: 0, placements: mine } });
    const view = render(<PuzzlePage data={data} say={(t) => said.push(t)} link={DAMAGE.seed} />);
    await waitFor(() => expect(readPuzzle(DAMAGE.seed, puzzleCheck(data, DAMAGE))).toMatchObject({ fights: PUZZLE_FIGHTS, best: { placements: mine } }), { timeout: 20000 });
    expect(readPuzzle(DAMAGE.seed, puzzleCheck(data, DAMAGE))!.best!.result).toBeGreaterThan(1000);
    view.unmount();
  }, 30000);

  it("has the pets' items in the bag: they don't have to be placed, and Optimize's arrangement still isn't mine (owner, 2026-12-30)", async () => {
    const seed = Array.from({ length: 4000 }, (_, i) => `r-s${i}`).find((s) => makePuzzle(data, s).profile.pets.some((p) => data.pets.get(p.id)?.spawns.length))!;
    const p = makePuzzle(data, seed);
    savePuzzle(seed, { check: puzzleCheck(data, p), now: p.layout.placements, fights: PUZZLE_FIGHTS, par: { result: 1e6, wins: 0.5, placements: p.layout.placements } });
    render(<PuzzlePage data={data} say={(t) => said.push(t)} link={seed} />);
    expect(document.querySelector('.puzzle-bag-room .spawn-shadow')).toBeTruthy();
    expect(left()).toBeUndefined();
    check();
    await waitFor(() => expect(score()).toMatch(/\d/), { timeout: 25000 });
    expect(tile('My best').disabled).toBe(true);
  }, 40000);

  it("shows the opponent's build as an arena puzzle does, and my fights against it beside it (Discord suggestion, 2027-01-02)", async () => {
    open(WIN, WIN.seed, 0);
    const foe = screen.getByRole('button', { name: new RegExp(WIN.opponent!.name) });
    fireEvent.click(foe);
    const look = within(screen.getByRole('dialog', { name: WIN.opponent!.name }));
    const weapon = data.gear.get(WIN.opponent!.profile.gear.weapon!.id)!.name;
    expect(look.getByTitle(new RegExp(`^${weapon}, `)).className).toContain('slot-tile');
    expect(look.queryByText('none')).toBeNull();
    expect(look.queryByText(/battles|fights/i)).toBeNull();
    expect(look.getByRole('button', { name: 'Export' })).toBeTruthy();
    fireEvent.click(look.getByRole('button', { name: 'Close' }));
    // Not only wins: with a few items in the bag that's always 0%.
    check();
    await waitFor(() => expect(foe.textContent).toMatch(/Wins \d+% · [\d.]+[KMB]? damage/), { timeout: 20000 });
    fireEvent.click(foe);
    expect((await screen.findByRole('dialog', { name: WIN.opponent!.name })).querySelector('.battle-chips')).toBeTruthy();
  });

  it('its boxes can be arranged in a wide window, and Reset puts them back (Discord suggestion, 2027-01-02)', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('min-width: 1481px'), addEventListener: () => {}, removeEventListener: () => {} }));
    try {
      open(DAMAGE);
      fireEvent.click(screen.getByRole('button', { name: 'Arrange the boxes' }));
      expect(document.querySelector('.puzzle-frame.arranged')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Move Breakdown and item' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Move Items' })).toBeNull();
      expect(getSettings().puzzleArrangement).toBeTruthy();
      expect(getSettings().arrangement).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
      expect(getSettings().puzzleArrangement).toBeNull();
      expect(document.querySelector('.puzzle-frame.arranged')).toBeNull();
      fireEvent.click(screen.getByRole('tab', { name: 'Build ladder' }));
      expect(screen.queryByRole('button', { name: 'Arrange the boxes' })).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("a code from other game data opens today's puzzle and says why", () => {
    const old = encodePuzzle(data, DAMAGE, DAMAGE.layout.placements).split('.');
    old[2] = 'zzz';
    render(<PuzzlePage data={data} say={(t) => said.push(t)} link={old.join('.')} />);
    expect(said[0]).toMatch(/another version of the game data/);
    expect(screen.getByRole('tab', { name: "Today's" }).getAttribute('aria-selected')).toBe('true');
  });
});

it("the breakdown adds up to all my damage, however the fights were split, and says which items do nothing", () => {
  const lo = buildLoadout(data, DAMAGE.profile, DAMAGE.layout);
  const enemy = puzzleEnemy(data, DAMAGE);
  const opts = { mode: 'target_dummy' as const, seed: 1000 };
  const all = runMonteCarlo(lo, enemy, 6, opts);
  const split = combineMonteCarlo([runMonteCarloPart(lo, enemy, 4, 2, opts), runMonteCarloPart(lo, enemy, 0, 4, opts)]);
  for (const [id, w] of Object.entries(all.work)) expect(split.work[id]!.damage, id).toBeCloseTo(w.damage, 3);
  const rows = workRows(data, lo, all.work);
  expect(rows.reduce((a, r) => a + r.share, 0)).toBeCloseTo(1, 5);
  expect(rows.reduce((a, r) => a + r.damage, 0) / all.damage.mean).toBeCloseTo(1, 1);
  // A pet's skill goes by its name, not by its id.
  const wolf = buildLoadout(data, { ...DAMAGE.profile, pets: [{ id: 'white_wolf_captain', stars: 3, active: true }] }, DAMAGE.layout);
  const shout = { ...Object.values(all.work)[0]!, damage: 50 };
  expect(workRows(data, wolf, { 'pet:white_wolf_captain': shout }).find((r) => r.damage === 50)!.name).toMatch(/^White Wolf Captain: /);
  // Golden Pig needs a Tool under its dots.
  const pig = buildLoadout(data, DAMAGE.profile, { ...DAMAGE.layout, bag: undefined, placements: [{ id: 'pig', item: 'golden_pig', x: 2, y: 2, rotation: 0, supply: false }] });
  expect(workRows(data, pig, runMonteCarlo(pig, enemy, 2, opts).work).find((r) => r.id === 'pig')).toMatchObject({ idle: true, damage: 0 });
});

it('puzzle links: today, a seed or a code, and nothing else', () => {
  const code = encodePuzzle(data, DAMAGE, DAMAGE.layout.placements);
  for (const t of ['daily', DAMAGE.seed, code]) expect(puzzleSeedFromHash(`#puzzle=${t}`)).toBe(t);
  for (const t of ['#puzzle=', '#puzzle=<b>', '#monster=abc', '#puzzle=No.Code', '']) expect(puzzleSeedFromHash(t)).toBeNull();
});

it('remembers the last 20 puzzles, and drops one whose items changed', () => {
  for (let i = 0; i < 25; i++) savePuzzle(`s${i}`, { check: 'c', now: [] });
  expect(readPuzzle('s4', 'c')).toBeNull();
  expect(readPuzzle('s5', 'c')).not.toBeNull();
  expect(readPuzzle('s24', 'other')).toBeNull();
  localStorage.setItem('og-sim/puzzles', 'broken');
  expect(readPuzzle('s24', 'c')).toBeNull();
});

it('the storage holds every item without one lying on another, and always has room left', () => {
  for (const seed of ['daily-2026-12-29', 'r-3', 'r-11', 'r-241', DAMAGE.seed]) {
    const items = makePuzzle(data, seed).layout.placements;
    const { stored, rows } = allStored(data, items);
    expect(rows).toBeGreaterThanOrEqual(8);
    const cells = stored.flatMap((s) => {
      const shape = (data.items.get(s.item) ?? data.gear.get(s.item))!.shape!;
      const [mx, my] = [Math.min(...shape.map((c) => c.x)), Math.min(...shape.map((c) => c.y))];
      return shape.map((c) => `${Math.round(s.x * STORAGE_COLS) + c.x - mx},${Math.round(s.y * rows) + c.y - my}`);
    });
    expect(new Set(cells).size, seed).toBe(cells.length);
    const spot = freeSpot(data, stored, rows, 'rock', 0);
    expect(cells).not.toContain(`${Math.round(spot.x * STORAGE_COLS)},${Math.round(spot.y * rows)}`);
  }
});
