/** Puzzles for the tests. */
import type { GameData } from '../src/engine/loader';
import { type Puzzle, makePuzzle } from '../src/engine/placement/puzzle';

/**
 * The first `count` puzzles of seeds `prefix`0, 1, 2 ... that are `wanted`. One at a time: dealing a puzzle fights for up to
 * a second, so dealing many to keep a few made these files load for a minute.
 */
export function dealUntil(data: GameData, prefix: string, wanted: (p: Puzzle) => boolean, count = 1, tries = 300): Puzzle[] {
  const found: Puzzle[] = [];
  for (let i = 0; i < tries && found.length < count; i++) {
    const p = makePuzzle(data, `${prefix}${i}`);
    if (wanted(p)) found.push(p);
  }
  if (found.length < count) throw new Error(`only ${found.length} of ${count} puzzles found in ${tries}`);
  return found;
}
