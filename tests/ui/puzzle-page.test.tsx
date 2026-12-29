// @vitest-environment jsdom
/** The Puzzle page (Discord idea, 2026-12-29): play a dealt bag against Optimize, and copy the code for `/submit`. */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadGameDataFromDir, readDataDir } from '../../src/engine/loader-node';
import { decodePuzzle, encodePuzzle, puzzleCheck, puzzleSeedFromHash } from '../../src/engine/placement/code';
import { type Puzzle, makePuzzle, scatter } from '../../src/engine/placement/puzzle';
import { Rng } from '../../src/engine/rng';
import { PuzzlePage } from '../../src/ui/components/PuzzlePage';
import { enginePool } from '../../src/ui/workers/pool';
import { readPuzzle, savePuzzle } from '../../src/ui/state/puzzles';

const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
enginePool().setData(readDataDir(join(__dirname, '../../data')));
const seedOf = (goal: Puzzle['goal']) => Array.from({ length: 60 }, (_, i) => `r-t${i}`).find((s) => makePuzzle(data, s).goal === goal)!;
const DAMAGE = makePuzzle(data, seedOf('damage'));
const WIN = makePuzzle(data, seedOf('win'));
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
  savePuzzle(p.seed, { check: puzzleCheck(data, p), now: p.layout.placements, par: { result: par, wins: 0.5, placements: p.layout.placements.map((q) => ({ ...q, x: q.x + 1 })) } });
  return render(<PuzzlePage data={data} say={(t) => said.push(t)} link={link} />);
};
const score = () => screen.getByLabelText('My score').textContent!;
const tile = (name: string) => within(screen.getByRole('list', { name: 'Scores' })).getByRole('button', { name: new RegExp(`^${name}`) }) as HTMLButtonElement;

describe('Puzzle page', () => {
  it('scores the bag as dealt, with nothing to send yet', async () => {
    open(DAMAGE);
    expect(screen.getByText('Target dummy')).toBeTruthy();
    await waitFor(() => expect(score()).toMatch(/^\d+\.\d$/), { timeout: 20000 });
    expect(tile('Optimize').textContent).toContain('100.0');
    expect(tile('My best').textContent).toContain('-');
    expect((screen.getByRole('button', { name: /Copy my best/ }) as HTMLButtonElement).disabled).toBe(true);
  }, 30000);

  it("somebody's shared arrangement opens but isn't mine to send; the bag as dealt is one click away", async () => {
    open(DAMAGE, encodePuzzle(data, DAMAGE, another(DAMAGE)));
    await waitFor(() => expect(score()).toMatch(/\d/), { timeout: 20000 });
    expect((screen.getByRole('button', { name: /Copy my best/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(tile('As dealt'));
    await waitFor(() => expect(readPuzzle(DAMAGE.seed, puzzleCheck(data, DAMAGE))!.now).toEqual(DAMAGE.layout.placements));
    // Undo goes back to the shared one.
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(readPuzzle(DAMAGE.seed, puzzleCheck(data, DAMAGE))!.now).toEqual(another(DAMAGE)));
  }, 30000);

  it('copies my best as a code the bot reads', async () => {
    const mine = another(DAMAGE);
    savePuzzle(DAMAGE.seed, { check: puzzleCheck(data, DAMAGE), now: mine, best: { result: 2e6, wins: 0, placements: mine }, par: { result: 1e6, wins: 0, placements: DAMAGE.layout.placements } });
    render(<PuzzlePage data={data} say={(t) => said.push(t)} link={DAMAGE.seed} />);
    expect(tile('My best').textContent).toContain('200.0');
    fireEvent.click(screen.getByRole('button', { name: /Copy my best/ }));
    await waitFor(() => expect(copied).toHaveLength(1));
    expect(decodePuzzle(data, copied[0]!)).toMatchObject({ ok: true, placements: mine });
    expect(said.at(-1)).toMatch(/\/submit/);
  });

  it("shows the opponent's build", async () => {
    open(WIN, WIN.seed, 0);
    const foe = screen.getByRole('button', { name: new RegExp(WIN.opponent!.name) });
    fireEvent.click(foe);
    expect(await screen.findByRole('dialog', { name: WIN.opponent!.name })).toBeTruthy();
  });

  it("a code from other game data opens today's puzzle and says why", () => {
    const old = encodePuzzle(data, DAMAGE, DAMAGE.layout.placements).split('.');
    old[2] = 'zzz';
    render(<PuzzlePage data={data} say={(t) => said.push(t)} link={old.join('.')} />);
    expect(said[0]).toMatch(/another version of the game data/);
    expect(screen.getByRole('tab', { name: "Today's" }).getAttribute('aria-selected')).toBe('true');
  });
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
