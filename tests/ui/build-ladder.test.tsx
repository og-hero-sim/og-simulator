// @vitest-environment jsdom
/** The build ladder on the Puzzle page (the owner, 2026-12-30: "a compact gallery style format showing all the details of each build very briefly"). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { PuzzlePage } from '../../src/ui/components/PuzzlePage';
import { LADDER_EVERY_MS, LADDER_URL, ago } from '../../src/ui/state/ladder';
import { sampleLadder } from '../../tools/ui-check/ladder-sample';

const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
let answer: { status: number; body: unknown };
const get = vi.fn(async () => ({ status: answer.status, ok: answer.status === 200, json: async () => answer.body }));
beforeEach(() => {
  localStorage.clear();
  answer = { status: 200, body: sampleLadder(data) };
  get.mockClear();
  vi.stubGlobal('fetch', get);
});
afterEach(() => (cleanup(), vi.useRealTimers(), vi.unstubAllGlobals()));
const open = () => render(<PuzzlePage data={data} say={() => {}} link="ladder" />);
const cards = () => within(screen.getByRole('list', { name: /^(Master|Diamond|Platinum) builds$/ })).getAllByRole('listitem').filter((x) => x.classList.contains('ladder-card'));

describe('Build ladder', () => {
  it('shows every build of the league best first, with its bag, gear, pets and price', async () => {
    open();
    await waitFor(() => expect(cards()).toHaveLength(data.arena_builds.filter((b) => b.league === 'master').length));
    const ratings = cards().map((c) => Number(c.querySelector('.best-average')!.firstChild!.textContent));
    expect(ratings).toEqual([...ratings].sort((a, b) => b - a));
    const first = cards()[0]!;
    expect(first.querySelector('.bag-preview')).toBeTruthy();
    expect(first.querySelectorAll('.ladder-pics .slot-tile').length).toBeGreaterThan(8);
    expect(within(first).getByText('139')).toBeTruthy();
    expect(screen.getByText(/2 new builds still fighting · 17 matchups left/)).toBeTruthy();
  });

  it('a click shows what that build wins against every other one, a second click hides it', async () => {
    open();
    await waitFor(() => cards());
    const wins = sampleLadder(data).leagues[0]!.builds[1]!.wins;
    fireEvent.click(cards()[1]!.querySelector('.ladder-head')!);
    expect(cards().map((c) => c.querySelector('.ladder-won')?.textContent ?? null)).toEqual(wins.map((w, i) => (i === 1 ? null : `${Math.round(w)}%`)));
    fireEvent.click(cards()[1]!.querySelector('.ladder-head')!);
    expect(document.querySelector('.ladder-won')).toBeNull();
  });

  it('opens a build in its league, to change and test', async () => {
    open();
    fireEvent.click(await screen.findByRole('tab', { name: 'Diamond' }));
    fireEvent.click(within(cards()[0]!).getByRole('button', { name: 'Try it' }));
    expect(screen.getByRole('tab', { name: 'Arena puzzle' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: 'Diamond' }).getAttribute('aria-selected')).toBe('true');
  });

  it('gets new results by itself, and keeps the old ones when the server does not answer', async () => {
    vi.useFakeTimers();
    open();
    await act(async () => void (await vi.advanceTimersByTimeAsync(0)));
    const before = cards().length;
    answer = { status: 500, body: null };
    await act(async () => void (await vi.advanceTimersByTimeAsync(LADDER_EVERY_MS)));
    expect(cards()).toHaveLength(before);
    expect(screen.getByText(/couldn't look for new results/)).toBeTruthy();
    const next = sampleLadder(data, '2030-01-01T00:00:00.000Z');
    next.leagues[0]!.builds = next.leagues[0]!.builds.slice(0, 2).map((b) => ({ ...b, wins: b.wins.slice(0, 2) }));
    answer = { status: 200, body: next };
    await act(async () => void (await vi.advanceTimersByTimeAsync(LADDER_EVERY_MS)));
    expect(cards()).toHaveLength(2);
  });

  it('says so when there is nothing yet or it fails', async () => {
    answer = { status: 404, body: null };
    open();
    expect(await screen.findByText('No builds yet.')).toBeTruthy();
    cleanup();
    answer = { status: 200, body: { v: 9 } };
    open();
    expect(await screen.findByText(/Couldn't load the build ladder/)).toBeTruthy();
  });

  it('reads the file where the bot puts it', () => {
    const { export: e, ladder } = parse(readFileSync(join(__dirname, '../../bot/config.yaml'), 'utf8'));
    expect(LADDER_URL).toBe(`https://raw.githubusercontent.com/${e.repo}/${ladder.branch}/${ladder.path}`);
    const now = Date.parse('2026-12-30T12:00:00Z');
    expect(['2026-12-30T11:59:40Z', '2026-12-30T11:59:00Z', '2026-12-30T09:30:00Z', '2026-12-27T12:00:00Z'].map((t) => ago(t, now))).toEqual(['just now', '1 minute ago', '2 hours ago', '3 days ago']);
  });
});
