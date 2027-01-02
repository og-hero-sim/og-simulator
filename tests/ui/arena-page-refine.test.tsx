// @vitest-environment jsdom
/** The arena puzzle's score gets surer after it's shown. Apart from arena-page.test.tsx because it fights for half a minute. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { entryIssues, isSameBuild } from '../../src/engine/arena/league';
import { arenaCheck, arenaPuzzle, arenaScore } from '../../src/engine/arena/puzzle';
import { PuzzlePage } from '../../src/ui/components/PuzzlePage';
import { saveArena } from '../../src/ui/state/arenas';
import { SEED, copyButton, data, fewFights, score, scored } from './arena-page-setup';

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 }))); // no build ladder
  localStorage.clear();
});
afterEach(cleanup);

it('refines the score with more fights than it shows, and only then keeps it as the best (owner, 2026-12-30: "increase sample size")', async () => {
  // More than the 100 that are shown at first. The target is done a step before the others, who mustn't be forgotten.
  const more = { ...data, arena: fewFights(150, 220) };
  const p = arenaPuzzle(more, SEED)!;
  // A bag of the league with another hero is another build. One that wins some and loses some, so that it isn't decided after 100.
  const own = [p.target, ...p.others]
    .flatMap((r) => [...more.heroes.keys()].map((hero) => ({ ...r.entry, hero, links: [], blessings: [], skins: [], slots: undefined })))
    .filter((e) => !entryIssues(more, p.limits, e).length && ![p.target, ...p.others].some((o) => isSameBuild(more, o.entry, e)))
    .find((e) => {
      const { target, others } = arenaScore(more, p, e, 1000, 30);
      return [target, ...others].some((w) => w > 0.2 && w < 0.8);
    })!;
  expect(own).toBeTruthy();
  saveArena(SEED, { check: arenaCheck(p), now: own });
  render(<PuzzlePage data={more} say={() => {}} link={SEED} />);
  await scored();
  expect(screen.getByLabelText('My score').className).toContain('part');
  expect(copyButton().disabled).toBe(true);
  await waitFor(() => expect(copyButton().disabled).toBe(false), { timeout: 200_000 });
  expect(screen.getByLabelText('My score').className).not.toContain('part');
  const s = arenaScore(more, p, own);
  expect(score()).toBe(s.score.toFixed(1));
  // The picker has the first 100, whatever comes after.
  fireEvent.click(screen.getByTitle(/^See the target's build/));
  expect(document.querySelectorAll('.battle-chip')).toHaveLength(100);
  if (s.target > 0 && s.target < 1) expect(document.querySelector('.battle-chips-head')!.textContent).toContain(`${Math.round(s.target * 100)}% of 150 wonPick one of the first 100`);
  // The picked one plays like on the Battle page, and stays the same fight (Discord suggestion, 2027-01-02).
  const told = () => document.querySelector('.arena-look .bd')!.textContent;
  const before = told();
  expect(document.querySelector('.replay')).toBeNull();
  fireEvent.click(screen.getByRole('switch', { name: 'Battle animations' }));
  expect(document.querySelector('.arena-look .replay')).toBeTruthy();
  expect(told()).toBe(before);
}, 300_000);
