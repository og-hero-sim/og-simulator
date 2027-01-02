/**
 * How a puzzle is scored, against what Optimize reaches with the same items (100 = as good as Optimize):
 * - the most damage: the damage as % of Optimize's;
 * - beating an opponent: 100 plus the match score (my HP % left − the opponent's) above or below Optimize's.
 *
 * The site and the Discord bot both use this; the bot picks fights the player hasn't seen, so an entry can't be tuned
 * to lucky ones.
 */
import { type BattleOptions, runBattle } from '../combat/battle';
import { type MonteCarloResult, resolveEnemies } from '../combat/montecarlo';
import type { EnemyInput } from '../combat/enemy';
import { type Slot, bestSlots } from '../enhanced';
import type { GameData } from '../loader';
import { buildLoadout } from '../loadout';
import type { LayoutData, Profile } from '../model';
import { type OptimizeOptions, type OptimizeProgress, type OptimizeResult, optimize } from '../optimize';
import { type ScoredBattle, matchScore, scoredBattle } from '../optimizer/score';
import { type Puzzle, REAL_FROM } from './puzzle';

type Placement = LayoutData['placements'][number];

/** Fights behind each score shown, and behind every arrangement Optimize tries (owner, 2026-12-30: "make it 100 on both", so neither goes by lucky fights). */
export const PUZZLE_FIGHTS = 100;
/** The last daily puzzle that was live with 8 fights in Optimize's search: its 100 stays what players already played against. */
const FEW_FIGHTS_UNTIL = 'daily-2026-12-30';
const searchFights = (seed: string) => (seed.startsWith('daily-') && seed <= FEW_FIGHTS_UNTIL ? 8 : PUZZLE_FIGHTS);

/** Optimize tries the bag out first (tryouts.ts), except in the daily puzzles that were live before it did. */
const triesOut = (seed: string) => !(seed.startsWith('daily-') && seed < REAL_FROM);

/** Another build as an opponent, by Arena rules. */
export const opponentOf = (profile: Profile, { placements, enhanced_cells }: Pick<LayoutData, 'enhanced_cells'> & { placements: readonly Placement[] }, name = 'Opponent'): EnemyInput =>
  ({ id: 'custom_enemy', name, hp: '1M', atk: 0, block: 0, damage_reduction: 0, attacks: [], boss: false, starting_statuses: [], resistances: {}, vulnerabilities: {}, immunities: [], traits: [], kind: 'player', build: { profile, placements: [...placements], ...(enhanced_cells?.length ? { enhanced_cells } : {}) } }) as EnemyInput;

export const puzzleMode = (p: Puzzle): NonNullable<BattleOptions['mode']> => (p.goal === 'win' ? 'arena' : 'target_dummy');
/** The dummy goes Berserk 20 s in, like a chapter enemy, or what waits for that (Nature's Ring) would do nothing in a puzzle. */
export const puzzleEnemy = (data: GameData, p: Puzzle): EnemyInput[] =>
  p.opponent ? [opponentOf(p.opponent.profile, p.opponent.layout, p.opponent.name)] : resolveEnemies(data, { mode: 'target_dummy', enemy: 'target_dummy' }).map((e) => ({ ...e, berserk: true }));

/** What Optimize is asked to do with a puzzle: the same everywhere, so everyone plays against the same arrangement. */
export const puzzleOptimize = (p: Puzzle): OptimizeOptions => ({ mode: puzzleMode(p), goal: p.goal, seeds: searchFights(p.seed), iterations: 60, shieldWeight: 0, balance: false, allowItemChanges: false, temperature: 5, seedBase: 1, searchSeed: 1, tryouts: triesOut(p.seed) });

/** Optimize's arrangement of the puzzle (the result's `best`). Yields after every fight, so nothing has to freeze. */
export const optimizePuzzle = (data: GameData, p: Puzzle): Generator<OptimizeProgress, OptimizeResult, ScoredBattle[] | undefined> =>
  optimize(data, p.profile, p.layout, [{ name: p.opponent?.name ?? 'Target dummy', enemy: puzzleEnemy(data, p) }], puzzleOptimize(p));

/** Fights behind each choice of enhanced slots for Optimize's arrangement. */
export const SLOT_FIGHTS = 20;
/** Optimize's arrangement gets the best slots too, or marking them would beat 100 by itself (owner, 2026-12-30: "let me place venom and Cecelia tiles"). */
export const slotsFor = (data: GameData, p: Puzzle, placements: readonly Placement[]) => bestSlots(data, p.profile, { ...p.layout, placements: [...placements] });

/** How an arrangement did: average damage, or average match score (-100 to 100). `seedBase` picks which fights. */
export function puzzleResult(data: GameData, p: Puzzle, placements: readonly Placement[], { fights = PUZZLE_FIGHTS, seedBase = 1000, slots = [] as readonly Slot[] } = {}): number {
  const lo = buildLoadout(data, p.profile, { ...p.layout, placements: [...placements], enhanced_cells: [...slots] });
  const enemy = puzzleEnemy(data, p);
  let sum = 0;
  for (let i = 0; i < fights; i++) {
    const r = runBattle(lo, enemy, { mode: puzzleMode(p), seed: seedBase + i, trace: false });
    sum += p.goal === 'win' ? matchScore(scoredBattle(r), 0).score : r.player.damageDealt;
  }
  return sum / fights;
}

/** The same number from fights the worker pool ran. */
export const resultOf = (p: Puzzle, r: MonteCarloResult): number => (p.goal === 'win' ? Math.min(100, r.playerHpLeftPct) - Math.max(0, r.enemyHpLeftPct) : r.damage.mean);

/** A result as a score: 100 = the same as Optimize, never below 0. */
export function puzzleScore(p: Pick<Puzzle, 'goal'>, result: number, optimized: number): number {
  const score = p.goal === 'win' ? 100 + result - optimized : optimized > 0 ? (100 * result) / optimized : 0;
  return Math.max(0, Math.round(score * 10) / 10);
}
