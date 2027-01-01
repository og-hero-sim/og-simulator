/**
 * Puzzle codes: an arrangement of a puzzle as one short line, to copy from the site's Puzzle page into Discord.
 *
 *   OGP1.<seed>.<check>.<3 characters per item: x, y, turns>[.<6 per pet item I put somewhere: which, x, y, turns; or an enhanced slot>]
 *
 * The seed makes the puzzle again and `check` says whether it came out with the same items and bag (game data
 * changes now and then), so a code from an old page is refused instead of read wrong.
 */
import { isSpawnItem, wantedSpawns } from '../combat/spawns';
import { type Slot, slotIssue } from '../enhanced';
import { tryLayout } from '../optimizer/arrange';
import type { GameData } from '../loader';
import { buildLoadout } from '../loadout';
import type { LayoutData } from '../model';
import { Rng } from '../rng';
import { idCode, idOf, readSlot, slotCode } from '../saves/idCode';
import { type Puzzle, makePuzzle } from './puzzle';

type Placement = LayoutData['placements'][number];

const HEAD = 'OGP1';
const SEED = /^[a-z0-9-]{1,40}$/;
export const PUZZLE_CODE = /OGP1\.[a-z0-9-]{1,40}\.[a-z0-9]{1,8}\.[a-z0-9]+(?:\.(?:[a-z0-9]{6})+)?/;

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

export function encodePuzzle(data: GameData, p: Puzzle, placements: readonly Placement[], slots: readonly Slot[] = []): string {
  const at = new Map(placements.map((q) => [q.id, q]));
  const spot = (q: Placement) => q.x.toString(36) + q.y.toString(36) + q.rotation / 90;
  const spots = p.layout.placements.map((q) => spot(at.get(q.id) ?? q));
  const more = [...placements.filter((q) => isSpawnItem(data, q.item)).map((q) => idCode(q.item) + spot(q)), ...slots.map(slotCode)];
  return [HEAD, p.seed, puzzleCheck(data, p), spots.join(''), ...(more.length ? [more.join('')] : [])].join('.');
}

type ReadPuzzle = { ok: true; puzzle: Puzzle; placements: Placement[]; /** Enhanced slots I marked. */ slots: Slot[] } | { ok: false; why: 'unreadable' | 'changed' | 'does_not_fit' };

/** Reads a code: `changed` means the puzzle has other items now (the page or this copy of the data is older). */
export function decodePuzzle(data: GameData, code: string): ReadPuzzle {
  const [head, seed, check, spots, more = ''] = (PUZZLE_CODE.exec(code.trim().toLowerCase().replace(/^.*?ogp1\./s, 'OGP1.'))?.[0] ?? '').split('.');
  if (head !== HEAD || !seed || !check || !spots) return { ok: false, why: 'unreadable' };
  const puzzle = makePuzzle(data, seed);
  if (puzzleCheck(data, puzzle) !== check) return { ok: false, why: 'changed' };
  if (spots.length !== puzzle.layout.placements.length * 3) return { ok: false, why: 'unreadable' };
  const spot = (s: string) => {
    const [x, y, turns] = [...s].map((c) => parseInt(c, 36)) as [number, number, number];
    return turns > 3 ? null : { x, y, rotation: (turns * 90) as Placement['rotation'] };
  };
  const placements: Placement[] = [];
  for (const [i, p] of puzzle.layout.placements.entries()) {
    const at = spot(spots.slice(i * 3, i * 3 + 3));
    if (!at) return { ok: false, why: 'unreadable' };
    placements.push({ ...p, ...at });
  }
  // The pets' items: only ones the puzzle's pets bring, and no more of them.
  const left = wantedSpawns(buildLoadout(data, puzzle.profile, puzzle.layout));
  const slots: Slot[] = [];
  for (const s of more.match(/.{6}/g) ?? []) {
    const slot = readSlot(s);
    if (slot) {
      slots.push(slot);
      continue;
    }
    const [item, at] = [idOf(s.slice(0, 3)), spot(s.slice(3))];
    if (!item || !at || !left.get(item)) return { ok: false, why: 'unreadable' };
    placements.push({ id: `${item}#${left.get(item)}`, item, ...at, supply: false });
    left.set(item, left.get(item)! - 1);
  }
  if (!tryLayout(data, puzzle.profile, puzzle.layout, placements)) return { ok: false, why: 'does_not_fit' };
  if (slotIssue(data, puzzle.profile, { ...puzzle.layout, enhanced_cells: slots })) return { ok: false, why: 'does_not_fit' };
  return { ok: true, puzzle, placements, slots };
}

/** A link to a puzzle: "#puzzle=daily" (today's), "#puzzle=<seed>" or "#puzzle=<code>" (someone's
 * arrangement); "#puzzle=arena", "#puzzle=arena-<league>-<day>" and "#puzzle=OGA1…" for the arena puzzles, "#puzzle=OGL1…" for a build in its league, "#puzzle=best" for the best builds. */
export function puzzleSeedFromHash(hash: string): string | null {
  const text = /^#puzzle=([A-Za-z0-9.-]{1,500})$/.exec(hash)?.[1];
  return text && (isPuzzleSeed(text) || PUZZLE_CODE.test(text) || /^OG[AL]1\.[a-z0-9.-]+$/.test(text)) ? text : null;
}
