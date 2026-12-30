/**
 * The battle breakdown, worked out from a BattleResult's trace: one view per fighter with an Overview tab
 * (each item's damage and activations), a Hits & crits tab, and one tab per modifier (each status, Seal, Block,
 * Healing, item stat changes …). Every tab and row has a luck rating from its chance rolls.
 *
 * Luck: for every random outcome we know its mean and variance (a 45% roll: 0.45 and 0.45 × 0.55), so the
 * total luck is a z-score, Σ(outcome − mean) / √Σ variance, shown as a 0–100 score (the normal CDF of z:
 * 50 = exactly as expected, 84 = one standard deviation luckier than average, 16 = one unluckier).
 */
import type { BattleResult, ItemReport, Side } from './types';
import type { RollKind, RollTally, TraceEntry, TraceTarget } from './trace';

export interface Luck {
  /** Rolls that count toward luck. */
  rolls: number;
  /** Successes (or rolled values) and what they would be on average. */
  value: number;
  expected: number;
  z: number;
  /** 0–100: the share of battles that would be less lucky than this one. */
  score: number;
}

/** Standard normal CDF (Abramowitz & Stegun 7.1.26 erf; error < 1.5e-7). */
export function normalCdf(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return z >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
}

/**
 * Luck over a set of roll tallies; null when nothing in them was left to chance. `once`: a roll shared by
 * several effects counts once (an item's or a fighter's total); otherwise in each (one effect's own tab).
 */
export function luckOf(tallies: Iterable<RollTally>, once = false): Luck | null {
  let rolls = 0;
  let dev = 0;
  let variance = 0;
  let value = 0;
  let expected = 0;
  for (const t of tallies) {
    const k = once ? 1 : 0;
    rolls += t.n - k * t.sharedN;
    dev += t.dev - k * (t.sharedValue - t.sharedExpected);
    variance += t.variance - k * t.sharedVariance;
    value += t.value - k * t.sharedValue;
    expected += t.expected - k * t.sharedExpected;
  }
  if (variance <= 1e-12) return null;
  const z = dev / Math.sqrt(variance);
  return { rolls, value, expected, z, score: Math.round(100 * normalCdf(z)) };
}

/** A word for a luck score. */
export function luckWord(score: number): string {
  if (score >= 90) return 'Very lucky';
  if (score >= 70) return 'Lucky';
  if (score > 30) return 'Average';
  if (score > 10) return 'Unlucky';
  return 'Very unlucky';
}

const tallies = (entries: TraceEntry[], kinds?: RollKind[]) =>
  entries.flatMap((e) => Object.entries(e.rolls).filter(([k]) => !kinds || kinds.includes(k as RollKind)).map(([, t]) => t!));

/** How often a chance roll came up, against how often it should have. */
export interface Rate {
  n: number;
  hits: number;
  expected: number;
}

const rateOf = (entries: TraceEntry[], kind: RollKind): Rate | null => {
  const ts = tallies(entries, [kind]);
  const n = ts.reduce((a, t) => a + t.n, 0);
  return n ? { n, hits: ts.reduce((a, t) => a + t.value, 0), expected: ts.reduce((a, t) => a + t.expected, 0) } : null;
};

export interface BreakdownRow {
  /** Item instance id, or status:<id>. */
  source: string;
  name: string;
  /** Times its effects of this tab's kind went off. */
  fires: number;
  /** Its own effect chance ("50% chance to …"): how often it came up. */
  chance: Rate | null;
  luck: Luck | null;
  count: number;
  amount: number;
  seconds: number;
  damage: number;
  /** Status tabs: its share of the status's damage, by the stacks it applied (an estimate). */
  damageShare?: number;
  targets: TraceTarget[];
  /** Hits & crits tab. */
  accuracy?: Rate | null;
  crit?: Rate | null;
  extraHits?: Rate | null;
  procs?: Rate | null;
  /** Overview: the item's report. */
  report?: ItemReport;
  /** Overview drill-down: what it did in every other tab. */
  parts?: { tab: string; label: string; fires: number; chance: Rate | null; amount: number; seconds: number; damage: number; targets: number }[];
}

export interface BreakdownTab {
  key: string;
  label: string;
  kind: 'overview' | 'attack' | 'modifier';
  /** What `amount` counts in this tab. */
  unit: 'stacks' | 'seconds' | 'number' | 'pct' | 'times' | 'none';
  luck: Luck | null;
  rows: BreakdownRow[];
  /** Status tabs: the status's total damage. */
  damage: number;
}

export interface BreakdownView {
  side: Side;
  luck: Luck | null;
  tabs: BreakdownTab[];
}

export interface BreakdownNames {
  status: (id: string) => string;
  stat: (id: string) => string;
}

const human = (s: string) => s.replace(/_/g, ' ').replace(/\bpct\b/, '%').replace(/^./, (c) => c.toUpperCase());

const FIXED: Record<string, { label: string; unit: BreakdownTab['unit'] }> = {
  attack: { label: 'Hits & crits', unit: 'none' },
  seal: { label: 'Seal', unit: 'seconds' },
  block: { label: 'Block', unit: 'number' },
  block_removed: { label: 'Block removed', unit: 'number' },
  heal: { label: 'Healing', unit: 'number' },
  cooldown: { label: 'Cooldown refunds', unit: 'pct' },
  activate: { label: 'Activations', unit: 'times' },
  skill_charge: { label: 'Skill charge', unit: 'pct' },
  cleansed: { label: 'Cleansed', unit: 'stacks' },
  removed: { label: 'Removed buffs', unit: 'stacks' },
  stolen: { label: 'Stolen', unit: 'stacks' },
  spent: { label: 'Spent', unit: 'stacks' },
  effect_damage: { label: 'Effect damage', unit: 'none' },
  extra_attack: { label: 'Extra attacks', unit: 'times' },
  reduce_hit_damage: { label: 'Damage reduction', unit: 'none' },
};

/** A tab's name and unit from its category. */
export function categoryInfo(category: string, names: BreakdownNames): { label: string; unit: BreakdownTab['unit'] } {
  if (FIXED[category]) return FIXED[category]!;
  const [head, rest = ''] = category.split(/:(.*)/s, 2) as [string, string?];
  if (head === 'status') return { label: rest === 'picked' ? 'Most common debuff' : names.status(rest), unit: 'stacks' };
  if (head === 'stat') return { label: `Item ${human(rest.replace(/_pct$/, '')).toLowerCase()}`, unit: 'pct' };
  if (head === 'player_stat' || head === 'combat_stat') return { label: names.stat(rest), unit: 'number' };
  if (head === 'chance') return { label: names.stat(rest), unit: 'none' };
  return { label: human(category), unit: 'none' };
}

const byTargets = (entries: TraceEntry[]): TraceTarget[] => {
  const m = new Map<string, TraceTarget>();
  for (const e of entries) {
    for (const [k, t] of Object.entries(e.targets)) {
      const cur = m.get(k);
      if (!cur) m.set(k, { ...t });
      else {
        cur.count += t.count;
        cur.amount += t.amount;
        cur.seconds += t.seconds;
        cur.damage += t.damage;
      }
    }
  }
  return [...m.values()].sort((a, b) => b.seconds - a.seconds || b.amount - a.amount || b.damage - a.damage || b.count - a.count);
};

const sum = (entries: TraceEntry[], f: (e: TraceEntry) => number) => entries.reduce((a, e) => a + f(e), 0);

/** The breakdown of one fighter. */
export function buildBreakdown(result: BattleResult, side: Side, names: BreakdownNames): BreakdownView {
  const mine = (result.trace ?? []).filter((e) => e.side === side);
  const byCategory = new Map<string, TraceEntry[]>();
  for (const e of mine) byCategory.set(e.category, [...(byCategory.get(e.category) ?? []), e]);
  const bySource = new Map<string, TraceEntry[]>();
  for (const e of mine) bySource.set(e.source, [...(bySource.get(e.source) ?? []), e]);

  const row = (source: string, entries: TraceEntry[], once = false): BreakdownRow => ({
    source,
    name: entries[0]!.sourceName,
    fires: sum(entries, (e) => e.fires),
    chance: rateOf(entries, 'chance'),
    luck: luckOf(tallies(entries), once),
    count: sum(entries, (e) => e.count),
    amount: sum(entries, (e) => e.amount),
    seconds: sum(entries, (e) => e.seconds),
    damage: sum(entries, (e) => e.damage),
    targets: byTargets(entries),
  });

  // Overview: every item of this side that did anything, then statuses acting on their own (Poison ticks …).
  const items = Object.entries(result.items).filter(([, it]) => it.side === side);
  const overview: BreakdownRow[] = [];
  for (const [id, rep] of items) {
    const entries = bySource.get(id) ?? [];
    const did = rep.activations || rep.skillActivations || rep.triggers || rep.attacks || rep.damage || rep.healing || rep.block || Object.keys(rep.statuses).length || entries.length;
    if (!did) continue;
    overview.push({
      ...(entries.length ? row(id, entries, true) : { source: id, name: rep.name, fires: 0, chance: null, luck: null, count: 0, amount: 0, seconds: 0, damage: 0, targets: [] }),
      name: rep.name,
      damage: rep.damage,
      report: rep,
      parts: entries
        .filter((e) => e.fires || e.count || e.damage || Object.keys(e.rolls).length)
        .map((e) => ({
          tab: e.category,
          label: categoryInfo(e.category, names).label,
          fires: e.fires,
          // Hits & crits: its crit rate (accuracy is in the tab itself).
          chance: e.category === 'attack' ? rateOf([e], 'crit') : rateOf([e], 'chance'),
          amount: e.amount,
          seconds: e.seconds,
          damage: e.damage,
          targets: Object.keys(e.targets).length,
        })),
    });
  }
  for (const [source, entries] of bySource) {
    if (result.items[source]) continue;
    const r = row(source, entries, true);
    if (!r.damage && !r.amount && !r.luck) continue;
    overview.push(r);
  }
  overview.sort((a, b) => b.damage - a.damage || (b.report?.activations ?? 0) - (a.report?.activations ?? 0));

  const tabs: BreakdownTab[] = [{ key: 'overview', label: 'Overview', kind: 'overview', unit: 'none', luck: luckOf(tallies(mine), true), rows: overview, damage: 0 }];

  const attack = byCategory.get('attack');
  if (attack?.length) {
    const rows = [...groupBy(attack, (e) => e.source)].map(([source, es]) => ({
      ...row(source, es),
      accuracy: rateOf(es, 'accuracy'),
      crit: rateOf(es, 'crit'),
      extraHits: rateOf(es, 'extra_hits'),
    }));
    rows.sort((a, b) => (b.accuracy?.n ?? 0) + (b.crit?.n ?? 0) - (a.accuracy?.n ?? 0) - (a.crit?.n ?? 0));
    tabs.push({ key: 'attack', label: 'Hits & crits', kind: 'attack', unit: 'none', luck: luckOf(tallies(attack)), rows, damage: 0 });
  }

  const modifiers: BreakdownTab[] = [];
  for (const [category, entries] of byCategory) {
    if (category === 'attack') continue;
    const info = categoryInfo(category, names);
    const rows = [...groupBy(entries, (e) => e.source)].map(([source, es]) => {
      const r = row(source, es);
      // A status acting by itself (Poison ticks, Burn procs): the rest of its fires were set off by items (Belladonna's Tear).
      if (source.startsWith('status:')) r.procs = rateOf(es, 'proc');
      return r;
    });
    const damage = sum(entries, (e) => e.damage);
    // Damage from a status comes from all its stacks together: share it out by the stacks each item applied.
    if (category.startsWith('status:') && damage > 0) {
      const statusDamage = sum(entries.filter((e) => e.source === category), (e) => e.damage);
      const stacks = rows.filter((r) => !r.source.startsWith('status:') && r.source !== 'reflect').reduce((a, r) => a + r.amount, 0);
      if (stacks > 0) for (const r of rows) if (!r.source.startsWith('status:') && r.source !== 'reflect') r.damageShare = (statusDamage * r.amount) / stacks;
    }
    rows.sort((a, b) => b.seconds - a.seconds || b.amount - a.amount || b.damage - a.damage || b.fires - a.fires);
    // A tab needs something to show beyond "it fired" (add_cooldown_s is worked out before battle).
    if (!entries.some((e) => e.count || e.damage || Object.values(e.rolls).some((t) => t!.n > 0))) continue;
    modifiers.push({ key: category, label: info.label, kind: 'modifier', unit: info.unit, luck: luckOf(tallies(entries)), rows, damage });
  }
  // Statuses first (most stacks first), then the rest by how much happened.
  const weight = (t: BreakdownTab) => (t.key.startsWith('status:') ? 1e15 : 0) + t.rows.reduce((a, r) => a + r.amount + r.count + r.damage, 0);
  modifiers.sort((a, b) => weight(b) - weight(a) || a.label.localeCompare(b.label));
  tabs.push(...modifiers);

  return { side, luck: tabs[0]!.luck, tabs };
}

function groupBy<T>(list: T[], key: (t: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of list) m.set(key(x), [...(m.get(key(x)) ?? []), x]);
  return m;
}
