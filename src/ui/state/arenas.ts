/** What this browser remembers of arena puzzles: the build I'm working on and my best one, per puzzle. */
import type { ArenaEntry } from '../../engine/arena/league';
import type { Stored } from './layoutOps';
import { readSaved, savePlayed } from './puzzleSaves';

interface SavedArena {
  /** The puzzle's check (engine/arena/puzzle.ts): with other opponents now, the best score is dropped. */
  check: string;
  now: ArenaEntry;
  /** What's in the storage (left out: nothing). */
  stored?: Stored[];
  best?: { score: number; target: number; entry: ArenaEntry };
}

const KEY = 'og-sim/arena-puzzles';
/** Older ones are forgotten. */
const KEEP = 30;

export function readArena(seed: string, check: string): SavedArena | null {
  const s = readSaved<SavedArena>(KEY, seed);
  if (!s || !Array.isArray(s.now?.placements) || !s.now.gear) return null;
  return s.check === check ? s : { check, now: s.now, ...(s.stored ? { stored: s.stored } : {}) };
}

export const saveArena = (seed: string, s: SavedArena): void => savePlayed(KEY, seed, s, KEEP);
