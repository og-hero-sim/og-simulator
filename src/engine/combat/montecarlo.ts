/** Monte Carlo mode (SPEC §7.4): N battles with different seeds → win rate and DPS distribution. */
import type { GameData } from '../loader';
import type { Loadout } from '../loadout';
import type { LayoutData } from '../model';
import { type BattleOptions, BattleSetupError, runBattle } from './battle';
import type { EnemyInput } from './setup';
import type { BattleResult } from './types';

export interface Distribution {
  mean: number;
  min: number;
  p10: number;
  p50: number;
  p90: number;
  max: number;
}

/** What one of my items, or a status I inflicted ("status:burn"), did per fight on average. */
export interface AverageWork {
  damage: number;
  healing: number;
  block: number;
  /** Stacks it applied, by status. */
  statuses: Record<string, number>;
  /** Stacks it cleansed, removed or stole. */
  moved: number;
  /** Times it went off, or one of its effects did. */
  uses: number;
}

export interface MonteCarloResult {
  runs: number;
  wins: number;
  winRate: number;
  timeouts: number;
  duration: Distribution;
  dps: Distribution;
  /** The damage I dealt (raids: what the result is about). */
  damage: Distribution;
  /** My HP left, % of max, averaged. */
  playerHpLeftPct: number;
  enemyHpLeftPct: number;
  warnings: string[];
  /** My side by item id and "status:<id>", averaged over every run. */
  work: Record<string, AverageWork>;
  /** The first battle, for a sample. */
  sample: BattleResult;
  /** Each run: its seed and outcome. */
  perRun: { seed: number | string; winner: 'player' | 'enemy'; reason: string; duration: number; damage: number }[];
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const i = (sorted.length - 1) * q;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (i - lo);
}

export function distribution(values: number[]): Distribution {
  const s = [...values].sort((a, b) => a - b);
  return {
    mean: s.reduce((a, b) => a + b, 0) / Math.max(1, s.length),
    min: s[0] ?? 0,
    p10: quantile(s, 0.1),
    p50: quantile(s, 0.5),
    p90: quantile(s, 0.9),
    max: s[s.length - 1] ?? 0,
  };
}

/** Seed of run i: numeric seeds count up; text seeds get "#i". */
export const runSeed = (seed: number | string, i: number): number | string => (typeof seed === 'number' ? seed + i : `${seed}#${i}`);

/** One run's outcome, small enough to send between workers. */
export interface RunOutcome {
  seed: number | string;
  winner: 'player' | 'enemy';
  reason: string;
  duration: number;
  dps: number;
  damage: number;
  playerHpFrac: number;
  enemyHpFrac: number;
  /** What my items and statuses did in it. */
  work: Record<string, AverageWork>;
}

/** Runs `from` … `from + count − 1` of a Monte Carlo (a chunk for one worker); run 0 also returns its full battle. */
export interface MonteCarloPart {
  from: number;
  outcomes: RunOutcome[];
  warnings: string[];
  sample?: BattleResult;
}

function addWork(to: Record<string, AverageWork>, id: string, w: AverageWork, times = 1): void {
  const t = (to[id] ??= { damage: 0, healing: 0, block: 0, statuses: {}, moved: 0, uses: 0 });
  for (const k of ['damage', 'healing', 'block', 'moved', 'uses'] as const) t[k] += w[k] * times;
  for (const [s, n] of Object.entries(w.statuses)) t.statuses[s] = (t.statuses[s] ?? 0) + n * times;
}

export function runMonteCarloPart(loadout: Loadout, enemy: EnemyInput | EnemyInput[], from: number, count: number, opts: Omit<BattleOptions, 'log'> = {}): MonteCarloPart {
  const seed = opts.seed ?? 1;
  const outcomes: RunOutcome[] = [];
  const warnings = new Set<string>();
  let sample: BattleResult | undefined;
  for (let i = from; i < from + count; i++) {
    const s = runSeed(seed, i);
    // Only run 0 (the sample) keeps its breakdown.
    const r = runBattle(loadout, enemy, { ...opts, seed: s, ...(i === 0 ? {} : { trace: false }) });
    r.warnings.forEach((w) => warnings.add(w));
    if (i === 0) sample = r;
    const work: Record<string, AverageWork> = {};
    for (const [id, it] of Object.entries(r.items)) {
      if (it.side === 'player') addWork(work, id, { damage: it.damage, healing: it.healing, block: it.block, statuses: it.statuses, moved: it.moved ?? 0, uses: it.triggers + it.activations + it.skillActivations });
    }
    for (const [id, damage] of Object.entries(r.statusDamage)) addWork(work, `status:${id}`, { damage, healing: 0, block: 0, statuses: {}, moved: 0, uses: 0 });
    outcomes.push({
      seed: s,
      winner: r.winner,
      reason: r.reason,
      duration: r.duration,
      dps: r.dps,
      damage: r.player.damageDealt,
      playerHpFrac: r.player.hp / r.player.maxHp,
      enemyHpFrac: r.enemy.hp / r.enemy.maxHp,
      work,
    });
  }
  return { from, outcomes, warnings: [...warnings], ...(sample ? { sample } : {}) };
}

/** Joins the chunks (any order) into the result one run of all battles gives: the same whatever the split. */
export function combineMonteCarlo(parts: MonteCarloPart[]): MonteCarloResult {
  const sorted = [...parts].sort((a, b) => a.from - b.from);
  const outcomes = sorted.flatMap((p) => p.outcomes);
  const runs = outcomes.length;
  if (runs < 1) throw new BattleSetupError('Monte Carlo needs at least 1 run.');
  const sample = sorted.find((p) => p.sample)?.sample;
  if (!sample) throw new Error('Monte Carlo parts are missing run 0.');
  const warnings = new Set<string>();
  for (const p of sorted) p.warnings.forEach((w) => warnings.add(w));
  const work: Record<string, AverageWork> = {};
  for (const o of outcomes) for (const [id, w] of Object.entries(o.work)) addWork(work, id, w, 1 / runs);
  const wins = outcomes.filter((r) => r.winner === 'player').length;
  return {
    runs,
    wins,
    winRate: wins / runs,
    timeouts: outcomes.filter((r) => r.reason === 'timeout').length,
    duration: distribution(outcomes.map((r) => r.duration)),
    dps: distribution(outcomes.map((r) => r.dps)),
    damage: distribution(outcomes.map((r) => r.damage)),
    playerHpLeftPct: (outcomes.reduce((a, r) => a + r.playerHpFrac, 0) / runs) * 100,
    enemyHpLeftPct: (outcomes.reduce((a, r) => a + r.enemyHpFrac, 0) / runs) * 100,
    warnings: [...warnings],
    work,
    sample,
    perRun: outcomes.map((r) => ({ seed: r.seed, winner: r.winner, reason: r.reason, duration: r.duration, damage: r.damage })),
  };
}

/** Splits `runs` into at most `parts` chunks of near-equal size: [from, count] pairs. */
export function splitRuns(runs: number, parts: number): [number, number][] {
  const n = Math.max(1, Math.min(parts, runs));
  const out: [number, number][] = [];
  let from = 0;
  for (let k = 0; k < n; k++) {
    const count = Math.floor(runs / n) + (k < runs % n ? 1 : 0);
    out.push([from, count]);
    from += count;
  }
  return out;
}

export function runMonteCarlo(loadout: Loadout, enemy: EnemyInput | EnemyInput[], runs: number, opts: Omit<BattleOptions, 'log'> = {}): MonteCarloResult {
  if (runs < 1) throw new BattleSetupError('Monte Carlo needs at least 1 run.');
  return combineMonteCarlo([runMonteCarloPart(loadout, enemy, 0, runs, opts)]);
}

type BattleSettings = NonNullable<LayoutData['battle']>;

/**
 * The enemies a layout's battle settings name, for the mode: Stage takes `enemy`; Gauntlet and
 * Boss Rush take `enemies` (one per fight). Each is an id in data/enemies or typed in.
 */
export function resolveEnemies(data: GameData, battle: { mode?: BattleSettings['mode']; enemy?: string | EnemyInput; enemies?: (string | EnemyInput)[] } | undefined, enemyOverride?: string): EnemyInput[] {
  const mode = battle?.mode ?? 'stage';
  const fights = data.config?.modes[mode]?.fights ?? 1;
  if (enemyOverride !== undefined) return new Array(fights).fill(0).map(() => resolveEnemy(data, enemyOverride));
  if (fights === 1) return [resolveEnemy(data, battle?.enemy ?? battle?.enemies?.[0])];
  const list = battle?.enemies ?? [];
  if (list.length !== fights) throw new BattleSetupError(`${mode} needs ${fights} enemies (battle.enemies), ${list.length} given.`);
  return list.map((e) => resolveEnemy(data, e));
}

/** The enemy a layout's battle settings name: an id in data/enemies, or an enemy typed in. */
export function resolveEnemy(data: GameData, enemy: string | EnemyInput | undefined): EnemyInput {
  if (enemy === undefined) throw new BattleSetupError('No enemy chosen: set battle.enemy in the layout (an id from data/enemies, or the enemy itself).');
  if (typeof enemy === 'string') {
    const e = data.enemies.get(enemy);
    if (!e) throw new BattleSetupError(`Unknown enemy "${enemy}" (known: ${[...data.enemies.keys()].join(', ') || 'none — add one to data/enemies.yaml'}).`);
    return e;
  }
  return enemy;
}
