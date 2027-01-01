/**
 * Battle trace: what each item (and each status) did, by kind of effect, for the battle breakdown.
 *
 * Kept as running totals, never one record per event, so it costs next to nothing and is always on
 * (Monte Carlo runs too). Three things are counted for every (side, source, category):
 * - effect fires (an item effect went off, after its chance roll),
 * - chance rolls (every roll of the seeded Rng that decides something for this side: effect chances,
 *   accuracy, crits, Burn / Spike / Vamp procs, Stun resistance, "0 ~ N more attacks"),
 * - outcomes on each target (stacks applied to a fighter, seconds an enemy item was sealed, block gained …).
 *
 * A "category" is one kind of modifier: `status:<id>`, `seal`, `block`, `heal`, `stat:<item stat>`,
 * `player_stat:<stat>`, `combat_stat:<stat>`, `cooldown`, `activate`, `cleansed`, `removed`, `stolen`,
 * `spent`, `effect_damage`, `extra_attack`, `status:picked` ("the enemy's most common debuff"), `attack` (weapon accuracy and crits) and so on. Item effect categories come
 * from the effect's action (effectCategory), so new actions get a tab without engine changes.
 */
import type { ItemEffect } from '../model';
import type { CombatItem, Combatant, Side } from './types';

export type RollKind = 'chance' | 'accuracy' | 'crit' | 'proc' | 'resist' | 'extra_hits';

/** Running totals of random outcomes: value = what came up, expected = its mean, variance = its variance. */
export interface RollTally {
  /** Rolls made. */
  n: number;
  /** Successes (or the total of a value roll such as "0 ~ N more attacks"). */
  value: number;
  /** What `value` would be on average. */
  expected: number;
  /** Σ (outcome − mean). */
  dev: number;
  /** Σ variance. */
  variance: number;
  /**
   * Of these, rolls shared with another effect (a roll_group: Mithril Shield's "50% chance to reduce DMG and
   * Seal" is one roll): they count in each effect's own luck, but once in an item's or a fighter's total.
   */
  sharedN: number;
  sharedValue: number;
  sharedExpected: number;
  sharedVariance: number;
}

export interface TraceTarget {
  /** Combat item id (items), or fighter:<side>:<name> / status:<side>:<id>. */
  id: string;
  name: string;
  /** Whose it is: a fighter (side) or one of a fighter's items. */
  side: Side;
  kind: 'fighter' | 'item' | 'status';
  /** Times something landed on it. */
  count: number;
  /** Stacks, block, healing, % … (what the category counts). */
  amount: number;
  /** Seconds it lasted (Seal: time actually sealed, overlaps counted once). */
  seconds: number;
  /** Damage dealt to it (status damage, effect damage). */
  damage: number;
}

export interface TraceEntry {
  /** The side that benefits (its luck). */
  side: Side;
  /** Item instance id, or `status:<id>` for a status acting on its own (Burn / Spike / Vamp procs, Poison ticks). */
  source: string;
  sourceName: string;
  category: string;
  /** Item effects of this category that went off; for a status: every time it acted, whether by itself or set off by an item. */
  fires: number;
  rolls: Partial<Record<RollKind, RollTally>>;
  count: number;
  amount: number;
  seconds: number;
  damage: number;
  targets: Record<string, TraceTarget>;
}

/** The category of an item effect, from its action (and the status / stat it names). */
export function effectCategory(e: ItemEffect): string {
  switch (e.action) {
    case 'apply_status':
    case 'trigger_status':
    case 'multiply_status':
      return e.status ? `status:${e.status}` : 'status:picked';
    case 'seal_item':
      return 'seal';
    case 'add_stat_pct':
      return `stat:${e.stat}`;
    case 'add_player_stat':
      return `player_stat:${e.player_stat}`;
    case 'add_combatant_stat':
      return `combat_stat:${e.combat_stat}`;
    case 'refund_cooldown':
      return 'cooldown';
    case 'activate_item':
      return 'activate';
    case 'charge_skill':
      return 'skill_charge';
    case 'cleanse':
      return 'cleansed';
    case 'remove_status':
      return e.consume ? 'spent' : 'removed';
    case 'steal_status':
      return 'stolen';
    case 'attack':
      return 'extra_attack';
    case 'deal_damage':
      return 'effect_damage';
    case 'gain_block':
      return 'block';
    case 'remove_block':
      return 'block_removed';
    default:
      return e.action;
  }
}

export interface TargetRef {
  key: string;
  name: string;
  side: Side;
  kind: TraceTarget['kind'];
}

export const fighterRef = (c: Combatant): TargetRef => ({ key: `fighter:${c.side}:${c.name}`, name: c.name, side: c.side, kind: 'fighter' });
export const itemRef = (it: CombatItem): TargetRef => ({ key: it.id, name: it.name, side: it.side, kind: 'item' });

export class BattleTrace {
  private readonly entries = new Map<string, TraceEntry>();
  /** Seal: the last seal on each item, so time past the end of a fight can be taken back off. */
  private readonly seals = new Map<string, { entry: TraceEntry; target: TraceTarget; untilTick: number }>();

  entry(side: Side, source: string, sourceName: string, category: string): TraceEntry {
    const k = `${side}|${source}|${category}`;
    let e = this.entries.get(k);
    if (!e) {
      e = { side, source, sourceName, category, fires: 0, rolls: {}, count: 0, amount: 0, seconds: 0, damage: 0, targets: {} };
      this.entries.set(k, e);
    }
    return e;
  }

  fire(side: Side, source: string, sourceName: string, category: string) {
    this.entry(side, source, sourceName, category).fires++;
  }

  /**
   * One random outcome. A yes/no roll: `p` its chance (0–1) and `hit`. A value roll: pass `value`, `mean`
   * and `variance`. `fresh` false = a shared roll seen again (in this effect's luck, but once in totals).
   */
  roll(
    side: Side,
    source: string,
    sourceName: string,
    category: string,
    kind: RollKind,
    r: { p: number; hit: boolean; fresh?: boolean } | { value: number; mean: number; variance: number; fresh?: boolean },
  ) {
    const e = this.entry(side, source, sourceName, category);
    const t = (e.rolls[kind] ??= { n: 0, value: 0, expected: 0, dev: 0, variance: 0, sharedN: 0, sharedValue: 0, sharedExpected: 0, sharedVariance: 0 });
    const p = 'p' in r ? Math.min(1, Math.max(0, r.p)) : 0;
    const value = 'p' in r ? (r.hit ? 1 : 0) : r.value;
    const mean = 'p' in r ? p : r.mean;
    const variance = 'p' in r ? p * (1 - p) : r.variance;
    t.n++;
    t.value += value;
    t.expected += mean;
    t.dev += value - mean;
    t.variance += variance;
    if (r.fresh !== false) return;
    t.sharedN++;
    t.sharedValue += value;
    t.sharedExpected += mean;
    t.sharedVariance += variance;
  }

  /** Something landed on a target: stacks, block, healing, a seal … */
  outcome(side: Side, source: string, sourceName: string, category: string, target: TargetRef, o: { amount?: number; seconds?: number; damage?: number; count?: number }): TraceTarget {
    const e = this.entry(side, source, sourceName, category);
    const t = (e.targets[target.key] ??= { id: target.key, name: target.name, side: target.side, kind: target.kind, count: 0, amount: 0, seconds: 0, damage: 0 });
    const count = o.count ?? 1;
    t.count += count;
    e.count += count;
    t.amount += o.amount ?? 0;
    e.amount += o.amount ?? 0;
    t.seconds += o.seconds ?? 0;
    e.seconds += o.seconds ?? 0;
    t.damage += o.damage ?? 0;
    e.damage += o.damage ?? 0;
    return t;
  }

  /** A seal that keeps `item` disabled until `untilTick`: only the time it adds counts (overlaps once). */
  seal(side: Side, source: string, sourceName: string, target: TargetRef, nowTick: number, prevUntil: number, untilTick: number, tickS: number) {
    const added = Math.max(0, untilTick - Math.max(prevUntil, nowTick));
    const entry = this.entry(side, source, sourceName, 'seal');
    const t = this.outcome(side, source, sourceName, 'seal', target, { seconds: added * tickS });
    if (added > 0) this.seals.set(target.key, { entry, target: t, untilTick });
  }

  /** A fight ended at `endTick`: seal time past it never happened. */
  endFight(endTick: number, tickS: number) {
    for (const [k, s] of this.seals) {
      const over = Math.max(0, s.untilTick - endTick) * tickS;
      s.target.seconds = Math.max(0, s.target.seconds - over);
      s.entry.seconds = Math.max(0, s.entry.seconds - over);
      this.seals.delete(k);
    }
  }

  list(): TraceEntry[] {
    return [...this.entries.values()];
  }
}

/** A trace that records nothing: for battles whose breakdown nobody reads (most Monte Carlo runs, the optimizer). */
export class NoTrace extends BattleTrace {
  private readonly scratch = { id: '', name: '', side: 'player', kind: 'item', count: 0, amount: 0, seconds: 0, damage: 0 } as TraceTarget;
  override fire() {}
  override roll() {}
  override outcome(): TraceTarget {
    return this.scratch;
  }
  override seal() {}
  override endFight() {}
  override list(): TraceEntry[] {
    return [];
  }
}
