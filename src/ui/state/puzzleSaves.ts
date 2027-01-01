/** What this browser remembers per puzzle (its seed), for the placement puzzles (puzzles.ts) and the arena ones (arenas.ts). */
import { remember, rememberedJson } from '../remember';

function readAll<T>(key: string): Record<string, T> {
  const v = rememberedJson<unknown>(key, null);
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, T>) : {};
}

export const readSaved = <T>(key: string, seed: string): T | undefined => readAll<T>(key)[seed];

/** Saves one puzzle as the newest; only the newest `keep` stay. */
export function savePlayed<T>(key: string, seed: string, s: T, keep: number): void {
  const { [seed]: _old, ...rest } = readAll<T>(key);
  remember(key, JSON.stringify(Object.fromEntries([...Object.entries(rest), [seed, s]].slice(-keep))));
}
