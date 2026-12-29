/**
 * How a puzzle is scored: the damage an arrangement does to the target dummy, against what Optimize reaches with the
 * same items (100 = as good as Optimize). The site and the Discord bot both use this; the bot picks fights the player
 * hasn't seen, so an entry can't be tuned to a lucky one.
 */
import { runBattle } from '../combat/battle';
import { resolveEnemies } from '../combat/montecarlo';
import type { GameData } from '../loader';
import { buildLoadout } from '../loadout';
import type { LayoutData } from '../model';
import { type OptimizeOptions, type OptimizeProgress, type OptimizeResult, type ScoredBattle, optimize } from '../optimize';
import type { Puzzle } from './puzzle';

type Placement = LayoutData['placements'][number];

const MODE = 'target_dummy';
/** Fights behind each score shown. */
export const PUZZLE_FIGHTS = 40;

const dummy = (data: GameData) => resolveEnemies(data, { mode: MODE, enemy: 'target_dummy' });

/** What Optimize is asked to do with a puzzle: the same everywhere, so everyone plays against the same arrangement. */
export const PUZZLE_OPTIMIZE: OptimizeOptions = { mode: MODE, goal: 'damage', seeds: 8, iterations: 60, shieldWeight: 0, balance: false, allowItemChanges: false, temperature: 5, seedBase: 1, searchSeed: 1 };

export const puzzleOpponents = (data: GameData) => [{ name: 'Target dummy', enemy: dummy(data) }];

/** Optimize's arrangement of the puzzle (the result's `best`). Yields after every fight, so nothing has to freeze. */
export const optimizePuzzle = (data: GameData, p: Puzzle): Generator<OptimizeProgress, OptimizeResult, ScoredBattle[] | undefined> =>
  optimize(data, p.profile, p.layout, puzzleOpponents(data), PUZZLE_OPTIMIZE);

/** Average damage of an arrangement. `seedBase` picks which fights. */
export function puzzleDamage(data: GameData, p: Puzzle, placements: readonly Placement[], { fights = PUZZLE_FIGHTS, seedBase = 1000 } = {}): number {
  const lo = buildLoadout(data, p.profile, { ...p.layout, placements: [...placements] });
  const enemy = dummy(data);
  let sum = 0;
  for (let i = 0; i < fights; i++) sum += runBattle(lo, enemy, { mode: MODE, seed: seedBase + i, trace: false }).player.damageDealt;
  return sum / fights;
}

/** Damage as a score: 100 = the same as Optimize. */
export const puzzleScore = (damage: number, optimized: number): number => (optimized > 0 ? Math.round((damage / optimized) * 1000) / 10 : 0);
