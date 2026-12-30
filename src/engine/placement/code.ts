/**
 * Puzzle codes: an arrangement of a puzzle as one short line, to copy from the site's Puzzle page into Discord.
 *
 *   OGP1.<seed>.<check>.<3 characters per item: x, y, turns>
 *
 * The seed makes the puzzle again and `check` says whether it came out with the same items and bag (game data
 * changes now and then), so a code from an old page is refused instead of read wrong.
 */
import { tryLayout } from '../optimize';
import type { GameData } from '../loader';
import { buildLoadout } from '../loadout';
import type { LayoutData } from '../model';
import { Rng } from '../rng';
import { type Puzzle, makePuzzle } from './puzzle';

type Placement = LayoutData['placements'][number];

const HEAD = 'OGP1';
const SEED = /^[a-z0-9-]{1,40}$/;
export const PUZZLE_CODE = /OGP1\.[a-z0-9-]{1,40}\.[a-z0-9]{1,8}\.[a-z0-9]+/;

export const isPuzzleSeed = (s: string) => SEED.test(s);
/** Everyone's puzzle of a day ("2026-12-29", UTC). */
export const dailySeed = (day: string) => `daily-${day}`;
export const dayOf = (seed: string) => /^daily-(\d{4}-\d{2}-\d{2})$/.exec(seed)?.[1] ?? null;

/** Changes when the puzzle's hero, gear, pets, items, bag, opponent or the items' shapes do. */
export function puzzleCheck(data: GameData, p: Puzzle): string {
  const shapes = p.layout.placements.map((q) => {
    const def = data.items.get(q.item) ?? data.gear.get(q.item);
    return [q.item, def?.shape ?? '', q.x, q.y, q.rotation].join(',');
  });
  const bag = buildLoadout(data, p.profile, { ...p.layout, placements: [] }).bag;
  const { gear, pets, artifacts } = p.profile;
  const account = JSON.stringify([gear, pets, artifacts]);
  return Math.floor(new Rng([p.goal, account, JSON.stringify(p.opponent ?? ''), p.layout.hero, bag.width, bag.mask.join(''), ...shapes].join('|')).next() * 2 ** 32).toString(36);
}

export function encodePuzzle(data: GameData, p: Puzzle, placements: readonly Placement[]): string {
  const at = new Map(placements.map((q) => [q.id, q]));
  const spots = p.layout.placements.map((q) => {
    const now = at.get(q.id) ?? q;
    return now.x.toString(36) + now.y.toString(36) + now.rotation / 90;
  });
  return [HEAD, p.seed, puzzleCheck(data, p), spots.join('')].join('.');
}

export type ReadPuzzle = { ok: true; puzzle: Puzzle; placements: Placement[] } | { ok: false; why: 'unreadable' | 'changed' | 'does_not_fit' };

/** Reads a code: `changed` means the puzzle has other items now (the page or this copy of the data is older). */
export function decodePuzzle(data: GameData, code: string): ReadPuzzle {
  const [head, seed, check, spots] = (PUZZLE_CODE.exec(code.trim().toLowerCase().replace(/^.*?ogp1\./s, 'OGP1.'))?.[0] ?? '').split('.');
  if (head !== HEAD || !seed || !check || !spots) return { ok: false, why: 'unreadable' };
  const puzzle = makePuzzle(data, seed);
  if (puzzleCheck(data, puzzle) !== check) return { ok: false, why: 'changed' };
  if (spots.length !== puzzle.layout.placements.length * 3) return { ok: false, why: 'unreadable' };
  const placements: Placement[] = [];
  for (const [i, p] of puzzle.layout.placements.entries()) {
    const [x, y, turns] = [...spots.slice(i * 3, i * 3 + 3)].map((c) => parseInt(c, 36)) as [number, number, number];
    if (turns > 3) return { ok: false, why: 'unreadable' };
    placements.push({ ...p, x, y, rotation: (turns * 90) as Placement['rotation'] });
  }
  if (!tryLayout(data, puzzle.profile, puzzle.layout, placements)) return { ok: false, why: 'does_not_fit' };
  return { ok: true, puzzle, placements };
}

/** A link to a puzzle: "#puzzle=daily" (today's), "#puzzle=<seed>" or "#puzzle=<code>" (someone's
 * arrangement); "#puzzle=arena", "#puzzle=arena-<league>-<day>" and "#puzzle=OGA1…" for the arena puzzles, "#puzzle=OGL1…" for a build in its league, "#puzzle=best" for the best builds. */
export function puzzleSeedFromHash(hash: string): string | null {
  const text = /^#puzzle=([A-Za-z0-9.-]{1,500})$/.exec(hash)?.[1];
  return text && (isPuzzleSeed(text) || PUZZLE_CODE.test(text) || /^OG[AL]1\.[a-z0-9.-]+$/.test(text)) ? text : null;
}
