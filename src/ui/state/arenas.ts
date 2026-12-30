/** What this browser remembers of arena puzzles: the build I'm working on and my best one, per puzzle. */
import type { ArenaEntry } from '../../engine/arena/league';
import type { Stored } from './layoutOps';

export interface SavedArena {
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

const readAll = (): Record<string, SavedArena> => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, SavedArena>) : {};
  } catch {
    return {};
  }
};

export function readArena(seed: string, check: string): SavedArena | null {
  const s = readAll()[seed];
  if (!s || !Array.isArray(s.now?.placements) || !s.now.gear) return null;
  return s.check === check ? s : { check, now: s.now, ...(s.stored ? { stored: s.stored } : {}) };
}

export function saveArena(seed: string, s: SavedArena): void {
  const { [seed]: _old, ...rest } = readAll();
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...Object.entries(rest), [seed, s]].slice(-KEEP))));
  } catch {
    /* a convenience only */
  }
}
