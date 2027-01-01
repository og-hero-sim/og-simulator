/** What the optimizer makes of a build's battles: match scores, where its damage comes from, and what it's good and bad at. */
import type { BattleResult } from '../combat/types';
import { buildSynergyReport } from '../effects/synergy';
import type { GameData, Item } from '../loader';
import type { Loadout } from '../loadout';
import { aggregateStats } from '../stats';

/** Diminishing returns above 0: +50 counts as +34.7, +100 as +54.9, +150 as +69.3; losses count in full. */
export const balanced = (s: number) => (s <= 0 ? s : 50 * Math.log(1 + s / 50));

export interface MatchScore {
  score: number;
  win: boolean;
  myHpPct: number;
  foeHpPct: number;
  myShieldLeft: boolean;
  foeShieldLeft: boolean;
  duration: number;
  dps: number;
  dealt: number;
  taken: number;
}

/** Damage by source ("Spiral Spear", "spike", "burn" …) and what each of my items did, summed over the battles. */
export interface Breakdown {
  myDamage: Record<string, number>;
  foeDamage: Record<string, number>;
  items: Record<string, { name: string; damage: number; healing: number; block: number; statuses: number; moved: number; triggers: number }>;
}

export interface OpponentSummary {
  name: string;
  matches: MatchScore[];
  meanScore: number;
  winRate: number;
  myHpPct: number;
  foeHpPct: number;
  myShieldLeftRate: number;
  foeShieldLeftRate: number;
  duration: number;
  dps: number;
  dealt: number;
  taken: number;
  breakdown: Breakdown;
}

/** What a build is good and bad at, read from its battles. */
export interface Diagnosis {
  /** My damage by source, largest first, as shares of my total. */
  strengths: { source: string; share: number }[];
  /** The opponent I do worst against, and what hurts me most there. */
  worst: { opponent: string; score: number; threats: { source: string; share: number }[] } | null;
  /** My shop items doing the least (no damage, healing, block or statuses, and not boosting other items). */
  weakItems: { id: string; name: string; contribution: number }[];
}

/** What scoring a build needs from one battle (all a worker sends back). */
export type ScoredBattle = Pick<BattleResult, 'winner' | 'duration' | 'dps' | 'player' | 'enemy' | 'lethalSavesLeft' | 'items' | 'statusDamage' | 'enemyStatusDamage'> & {
  /** Fights of a run (Gauntlet) that were never reached. */
  fightsLeft?: number;
  /** Fights in the run. */
  fightCount?: number;
};

export const scoredBattle = (r: BattleResult, fightCount = 1): ScoredBattle => ({
  winner: r.winner,
  duration: r.duration,
  dps: r.dps,
  player: r.player,
  enemy: r.enemy,
  lethalSavesLeft: r.lethalSavesLeft,
  items: r.items,
  statusDamage: r.statusDamage,
  enemyStatusDamage: r.enemyStatusDamage,
  fightsLeft: Math.max(0, fightCount - r.fights.length),
  fightCount,
});

export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
/** Mean weighted by each opponent's weight (all 1 = the plain mean). */
export const wmean = (xs: number[], ws: number[]) => {
  const total = ws.reduce((a, w) => a + w, 0);
  return total > 0 ? xs.reduce((a, x, i) => a + x * ws[i]!, 0) / total : mean(xs);
};
const add = (r: Record<string, number>, k: string, v: number) => {
  if (v > 0) r[k] = (r[k] ?? 0) + v;
};

/** One match's score (see the file comment). */
export function matchScore(r: ScoredBattle, shieldWeight: number): MatchScore {
  const pct = (c: ScoredBattle['player']) => (100 * Math.max(0, c.hp)) / Math.max(1, c.maxHp);
  const myHpPct = pct(r.player);
  // In a run of several fights (Gauntlet), an enemy that was never reached counts as one at full HP.
  const foeHpPct = (pct(r.enemy) + 100 * (r.fightsLeft ?? 0)) / (r.fightCount ?? 1);
  const myShieldLeft = (r.lethalSavesLeft?.player ?? 0) > 0;
  const foeShieldLeft = (r.lethalSavesLeft?.enemy ?? 0) > 0;
  return {
    score: myHpPct - foeHpPct + shieldWeight * ((myShieldLeft ? 1 : 0) - (foeShieldLeft ? 1 : 0)),
    win: r.winner === 'player',
    myHpPct,
    foeHpPct,
    myShieldLeft,
    foeShieldLeft,
    duration: r.duration,
    dps: r.dps,
    dealt: r.player.damageDealt,
    taken: r.enemy.damageDealt,
  };
}

/** Damage as a score: how many % more than `ref` (0 = the same, 100 = twice as much). */
export const damageScore = (dealt: number, ref: number): number => 100 * (dealt / Math.max(1, ref) - 1);

/** Add one battle's damage sources and item work to a breakdown. */
export function addToBreakdown(b: Breakdown, r: ScoredBattle): void {
  for (const [id, it] of Object.entries(r.items)) {
    if (it.side === 'enemy') {
      add(b.foeDamage, 'weapon hits', it.damage);
      continue;
    }
    add(b.myDamage, it.name.replace(/ #\d+$/, ''), it.damage);
    const s = (b.items[id] ??= { name: it.name, damage: 0, healing: 0, block: 0, statuses: 0, moved: 0, triggers: 0 });
    s.damage += it.damage;
    s.healing += it.healing;
    s.block += it.block;
    s.statuses += Object.values(it.statuses).reduce((a, n) => a + n, 0);
    s.moved += it.moved ?? 0;
    s.triggers += it.triggers + it.activations;
  }
  for (const [k, v] of Object.entries(r.statusDamage)) add(b.myDamage, k, v);
  for (const [k, v] of Object.entries(r.enemyStatusDamage)) add(b.foeDamage, k, v);
}

const shares = (r: Record<string, number>) => {
  const total = Object.values(r).reduce((a, v) => a + v, 0) || 1;
  return Object.entries(r)
    .map(([source, v]) => ({ source, share: v / total }))
    .sort((a, b) => b.share - a.share);
};

export function summarize(name: string, matches: MatchScore[], breakdown: Breakdown): OpponentSummary {
  const m = (f: (x: MatchScore) => number) => mean(matches.map(f));
  return {
    name,
    matches,
    meanScore: m((x) => x.score),
    winRate: m((x) => (x.win ? 1 : 0)),
    myHpPct: m((x) => x.myHpPct),
    foeHpPct: m((x) => x.foeHpPct),
    myShieldLeftRate: m((x) => (x.myShieldLeft ? 1 : 0)),
    foeShieldLeftRate: m((x) => (x.foeShieldLeft ? 1 : 0)),
    duration: m((x) => x.duration),
    dps: m((x) => x.dps),
    dealt: m((x) => x.dealt),
    taken: m((x) => x.taken),
    breakdown,
  };
}

/** Strengths, the worst matchup's threats and the weakest shop items of a scored build. */
export function diagnose(data: GameData, lo: Loadout, opponents: OpponentSummary[]): Diagnosis {
  const my: Record<string, number> = {};
  const items: Breakdown['items'] = {};
  for (const o of opponents) {
    for (const [k, v] of Object.entries(o.breakdown.myDamage)) add(my, k, v);
    for (const [id, s] of Object.entries(o.breakdown.items)) {
      const t = (items[id] ??= { ...s, damage: 0, healing: 0, block: 0, statuses: 0, moved: 0, triggers: 0 });
      t.damage += s.damage;
      t.healing += s.healing;
      t.block += s.block;
      t.statuses += s.statuses;
      t.moved += s.moved;
      t.triggers += s.triggers;
    }
  }
  const worstOpp = [...opponents].sort((a, b) => a.meanScore - b.meanScore)[0];
  const synergy = buildSynergyReport(lo);
  // A status stack or a removed / stolen stack counts like 0.1x ATK of damage (roughly what a stack is worth).
  const stackWorth = 0.1 * aggregateStats(lo).player.atk;
  const weakItems = [...lo.entries.values()]
    .filter((e) => e.kind === 'item' && !e.supply && (e.def as Item).kind === 'item')
    .filter((e) => !(synergy.get(e.instanceId)?.gives.some((g) => g.targets.length > 0) ?? false))
    .map((e) => {
      const s = items[e.instanceId];
      return { id: e.instanceId, name: e.def.name, contribution: s ? s.damage + s.healing + s.block + (s.statuses + s.moved) * stackWorth : 0 };
    })
    .sort((a, b) => a.contribution - b.contribution);
  void data;
  return {
    strengths: shares(my).slice(0, 5),
    worst: worstOpp ? { opponent: worstOpp.name, score: worstOpp.meanScore, threats: shares(worstOpp.breakdown.foeDamage).slice(0, 5) } : null,
    weakItems: weakItems.slice(0, 5),
  };
}
