/** What this browser remembers of placement puzzles: my arrangement and my best one, per puzzle. */
import type { Slot } from '../../engine/enhanced';
import type { LayoutData } from '../../engine/model';
import type { Stored } from './layoutOps';

type Placement = LayoutData['placements'][number];

export interface SavedPuzzle {
  /** The puzzle's check (placement/code.ts): with other items now, what's saved is dropped. */
  check: string;
  now: Placement[];
  /** The enhanced slots I marked. */
  slots?: Slot[];
  /** How many fights are behind the results below. Saved with other ones, they're fought again. */
  fights?: number;
  /** What's in the storage (left out: nothing). */
  stored?: Stored[];
  best?: { result: number; wins: number; placements: Placement[]; slots?: Slot[] };
  /** Optimize's arrangement and its result, so it isn't worked out twice. */
  par?: { result: number; wins: number; placements: Placement[]; slots?: Slot[] };
}

const KEY = 'og-sim/puzzles';
/** Older ones are forgotten. */
const KEEP = 20;

type All = Record<string, SavedPuzzle>;

const readAll = (): All => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as All) : {};
  } catch {
    return {};
  }
};

export function readPuzzle(seed: string, check: string): SavedPuzzle | null {
  const s = readAll()[seed];
  return s && s.check === check && Array.isArray(s.now) ? s : null;
}

export function savePuzzle(seed: string, s: SavedPuzzle): void {
  const { [seed]: _old, ...rest } = readAll();
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...Object.entries(rest), [seed, s]].slice(-KEEP))));
  } catch {
    /* a convenience only */
  }
}

/** Today's puzzle is the same for everyone, so a day is a UTC day. */
export const today = (now = Date.now()): string => new Date(now).toISOString().slice(0, 10);
