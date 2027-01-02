/**
 * What the battle animations show at one moment (the owner, 2026-12-31: "so I can get a better understanding of a
 * battle"). Everything is worked out from the recorded battle and the time alone, so pausing, stepping and dragging the
 * timeline always show the same picture for the same moment.
 */
import type { BattleEvent, BattleFrame, BattleResult, Side } from '../../engine/combat/types';

const SIDES = ['player', 'enemy'] as const;
const otherSide = (s: Side): Side => (s === 'player' ? 'enemy' : 'player');

/** The last recorded tick at or before `t`. */
export function frameAt(frames: readonly BattleFrame[], t: number): number {
  let lo = 0;
  let hi = frames.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (frames[mid]!.t <= t + 1e-9) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** The next (or previous) tick in which something happened; the first or last tick when nothing more does. */
export function nextMoment(frames: readonly BattleFrame[], from: number, dir: 1 | -1): number {
  for (let i = from + dir; i > 0 && i < frames.length; i += dir) if (frames[i]!.events > frames[i - 1]!.events) return i;
  return dir > 0 ? frames.length - 1 : 0;
}

/** Items that turned into another one by now (a hatched egg): combat id → what it is now. */
export function formsAt(log: readonly BattleEvent[], events: number): Map<string, string> {
  const out = new Map<string, string>();
  for (let i = 0; i < events; i++) {
    const e = log[i]!;
    if (e.becomes && e.source) out.set(e.source, e.becomes);
  }
  return out;
}

/** A number over a fighter. */
export interface Pop {
  key: string;
  kind: 'damage' | 'heal' | 'block' | 'unblock' | 'miss';
  /** The item or status it came from. */
  source?: string;
  status?: string;
  amount: number;
  crit: boolean;
  age: number;
}

/** Stacks shown on the item that gave them. */
interface ItemPop {
  key: string;
  item: string;
  status: string;
  amount: number;
  age: number;
}

/** A streak from an item to the fighter it hit, the item it set off, or the one it sealed. */
export interface Streak {
  key: string;
  kind: 'hit' | 'activate' | 'seal';
  from: string;
  /** The side `from` belongs to. */
  side: Side;
  to: { item: string } | { fighter: Side };
  age: number;
}

interface Moment {
  /** Items that did something: seconds ago. */
  acted: Map<string, number>;
  /** Attack pose and red flash, per side: seconds since. */
  attacked: Partial<Record<Side, number>>;
  hurt: Partial<Record<Side, number>>;
  pops: Record<Side, Pop[]>;
  itemPops: ItemPop[];
  streaks: Streak[];
}

/** Copies of one item count as one in numbers and lines: gives them the same name. */
type Same = (id: string) => string;

/** What happened in the last `window` seconds of the battle (never less than the tick shown), up to frame `at`. */
export function momentAt(result: Pick<BattleResult, 'log'> & { frames: readonly BattleFrame[] }, at: number, window: number, now = result.frames[at]!.t, same: Same = (id) => id): Moment {
  const { log, frames } = result;
  const frame = frames[at]!;
  const out: Moment = { acted: new Map(), attacked: {}, hurt: {}, pops: { player: [], enemy: [] }, itemPops: [], streaks: [] };
  // Things that come fast add up in one number, so it can be read.
  const bucket = Math.max(window / 2, 1e-6);
  const pops = new Map<string, Pop & { side: Side }>();
  const onItems = new Map<string, ItemPop>();
  const streaks = new Map<string, Streak>();
  // The fight before (Boss Rush) is over: nothing of it is shown.
  let first = at;
  while (first > 0 && frames[first - 1]!.events > 0 && frames[first - 1]!.fight === frame.fight && now - frames[first - 1]!.t <= window) first--;
  const from = first > 0 ? frames[first - 1]!.events : 0;
  for (let i = from; i < frame.events; i++) {
    const e = log[i]!;
    const age = Math.max(0, now - e.t);
    if (age > window && e.t < frame.t) continue;
    const slot = Math.floor(e.t / bucket + 1e-9);
    const foe = otherSide(e.side);
    const pop = (side: Side, kind: Pop['kind'], amount: number) => {
      const key = `${side}:${kind}:${e.source ? same(e.source) : ''}:${e.status ?? ''}:${slot}`;
      const p = pops.get(key) ?? { key, side, kind, source: e.source === e.status ? undefined : e.source, status: e.status, amount: 0, crit: false, age };
      p.amount += amount;
      p.crit ||= !!e.crit;
      p.age = age;
      pops.set(key, p);
    };
    const streak = (kind: Streak['kind'], a: string, to: Streak['to']) => {
      const key = `${kind}:${a}:${'item' in to ? to.item : to.fighter}:${slot}`;
      streaks.set(key, { key, kind, from: a, side: e.side, to, age: streaks.get(key)?.age ?? age });
    };
    if (e.source && (e.type === 'attack' || e.type === 'activation' || e.type === 'effect')) out.acted.set(e.source, age);
    switch (e.type) {
      case 'attack':
      case 'activation':
        if (e.type === 'attack') out.attacked[e.side] = age;
        if (e.by && e.source && e.by !== e.source) streak('activate', e.by, { item: e.source });
        break;
      case 'damage':
        if (!e.amount || !e.target) break;
        out.hurt[e.target] = age;
        pop(e.target, 'damage', e.amount);
        if (e.source && !e.status) streak('hit', e.source, { fighter: e.target });
        break;
      case 'miss':
        pop(foe, 'miss', 1);
        if (e.source) streak('hit', e.source, { fighter: foe });
        break;
      case 'heal':
        if (e.amount && e.amount >= 1) pop(e.side, 'heal', e.amount);
        break;
      case 'block':
        if (e.amount && e.amount >= 1) pop(e.side, 'block', e.amount);
        break;
      case 'block_removed':
        if (e.amount && e.amount >= 1) pop(foe, 'unblock', e.amount);
        break;
      case 'hp_lost':
        if (e.amount && e.amount >= 1) pop(e.side, 'damage', e.amount);
        break;
      case 'status':
        if (e.item && e.source) {
          streak('seal', e.source, { item: e.item });
          out.acted.set(e.source, age);
        }
        if (e.source && e.status && e.amount) {
          const key = `${e.source}:${e.status}:${slot}`;
          const p = onItems.get(key) ?? { key, item: e.source, status: e.status, amount: 0, age };
          p.amount += e.amount;
          p.age = age;
          onItems.set(key, p);
        }
        break;
    }
  }
  for (const { side, ...p } of pops.values()) out.pops[side].push(p);
  out.itemPops = [...onItems.values()];
  out.streaks = [...streaks.values()];
  return out;
}

/** When an item acts next after frame `at` of its fight (seconds on the clock), by its own cooldown or set off by another; null = not again. */
export function nextAct(result: Pick<BattleResult, 'log'> & { frames: readonly BattleFrame[] }, at: number, id: string): number | null {
  const { log, frames } = result;
  const frame = frames[at]!;
  for (let i = frame.events; i < log.length; i++) {
    const e = log[i]!;
    if (e.source !== id || (e.type !== 'attack' && e.type !== 'activation')) continue;
    // In a later fight (Boss Rush): not in this one any more.
    return frames.some((f) => f.fight > frame.fight && f.events <= i && f.events > 0) ? null : e.t;
  }
  return null;
}

/** One thing in a running column. */
export interface Note {
  key: string;
  kind: 'hit' | 'miss' | 'dot' | 'unblock' | 'block' | 'heal' | 'seal';
  source?: string;
  status?: string;
  /** The item that was sealed. */
  item?: string;
  amount: number;
  /** How many events are in it: hits of one volley, copies of one item. */
  times: number;
  crits: number;
}

export const LANES = [
  { side: 'player', act: 'atk' },
  { side: 'player', act: 'def' },
  { side: 'enemy', act: 'atk' },
  { side: 'enemy', act: 'def' },
] as const;

/** What a column has added up to. */
interface Tally {
  hits: number;
  misses: number;
  damage: number;
  block: number;
  heal: number;
}

/** One line across the four columns: everything that happened in the same tenth of a second. */
interface Beat {
  t: number;
  /** One list per column of LANES. */
  lanes: Note[][];
  /** Every column's sums up to and with this line. */
  tally: Tally[];
}

/** The column and kind of a log entry, or null when it is neither an attack nor a defence. */
function noteOf(e: BattleEvent): [act: 'atk' | 'def', kind: Note['kind']] | null {
  const some = (e.amount ?? 0) >= 1;
  switch (e.type) {
    case 'damage':
      return some ? ['atk', e.status ? 'dot' : 'hit'] : null;
    case 'miss':
      return ['atk', 'miss'];
    case 'block_removed':
      return some ? ['atk', 'unblock'] : null;
    case 'block':
    case 'heal':
      return some ? ['def', e.type] : null;
    case 'status':
      return e.item ? ['def', 'seal'] : null;
    default:
      return null;
  }
}

/** The four running columns (the owner, 2026-12-31: attack and defence of each player, "4 total synchronized running lists"). */
export function beatsOf(log: readonly BattleEvent[], same: Same = (id) => id): Beat[] {
  const out: Beat[] = [];
  let slot = -1;
  for (const e of log) {
    const what = noteOf(e);
    if (!what) continue;
    const [act, kind] = what;
    const now = Math.floor(e.t * 10 + 1e-6);
    if (now !== slot) {
      const none = (): Tally => ({ hits: 0, misses: 0, damage: 0, block: 0, heal: 0 });
      out.push({ t: e.t, lanes: LANES.map(() => []), tally: LANES.map((_, i) => ({ ...(out.at(-1)?.tally[i] ?? none()) })) });
      slot = now;
    }
    const beat = out.at(-1)!;
    const lane = LANES.findIndex((l) => l.side === e.side && l.act === act);
    const source = e.source === e.status ? undefined : e.source;
    const amount = kind === 'miss' || kind === 'seal' ? 0 : e.amount!;
    const key = [kind, source && same(source), e.status, e.item && same(e.item)].join('|');
    let note = beat.lanes[lane]!.find((n) => n.key === key);
    if (!note) beat.lanes[lane]!.push((note = { key, kind, source, status: e.status, item: e.item, amount: 0, times: 0, crits: 0 }));
    note.amount += amount;
    note.times++;
    note.crits += e.crit ? 1 : 0;
    const sum = beat.tally[lane]!;
    if (kind === 'hit') sum.hits++;
    if (kind === 'miss') sum.misses++;
    if (kind === 'hit' || kind === 'dot') sum.damage += amount;
    if (kind === 'block' || kind === 'heal') sum[kind] += amount;
  }
  return out;
}

/** Where each line's middle is on the running strip: apart by time, further where many things happen, so none overlap. */
export function stripOf(beats: readonly Beat[], heights: readonly number[], perSecond: number): number[] {
  const out: number[] = [];
  beats.forEach((b, i) => out.push(i ? out[i - 1]! + Math.max((heights[i - 1]! + heights[i]!) / 2, (b.t - beats[i - 1]!.t) * perSecond) : b.t * perSecond));
  return out;
}

/** The last line reached at `t`, -1 before the first. */
export function beatAt(beats: readonly Beat[], t: number): number {
  let lo = -1;
  let hi = beats.length - 1;
  while (lo < hi) {
    const mid = Math.floor((lo + hi + 1) / 2);
    if (beats[mid]!.t <= t + 1e-9) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** How far the strip has run at `t`: a line is on the mark exactly when it happens. */
export function runAt(beats: readonly Beat[], strip: readonly number[], t: number, perSecond: number): number {
  const i = beatAt(beats, t);
  if (i < 0) return t * perSecond;
  const next = beats[i + 1];
  if (!next) return strip[i]! + (t - beats[i]!.t) * perSecond;
  return strip[i]! + ((strip[i + 1]! - strip[i]!) * (t - beats[i]!.t)) / (next.t - beats[i]!.t);
}

export interface Track {
  side: Side;
  /** HP % over the battle: [time, %]. */
  hp: [number, number][];
  /** When it couldn't act (Stun): [from, to] in seconds. */
  stunned: [number, number][];
  /** When its Berserk began. */
  berserk: number[];
}

/** HP, Stuns and Berserk of both sides over the whole battle, for the timeline. */
export function tracks(frames: readonly BattleFrame[], isStun: (status: string) => boolean, points = 240): Track[] {
  const step = Math.max(1, Math.floor(frames.length / points));
  return SIDES.map((side) => {
    const track: Track = { side, hp: [], stunned: [], berserk: [] };
    let from: number | null = null;
    frames.forEach((f, i) => {
      const s = f[side];
      const before = frames[i - 1];
      const drop = before && Math.abs(before[side].hp - s.hp) > s.maxHp * 0.02;
      const pct = (x: typeof s): number => Math.max(0, Math.min(100, (100 * x.hp) / Math.max(1, x.maxHp)));
      // A sudden loss is a step, not a slope.
      if (drop) track.hp.push([f.t, pct(before[side])]);
      if (i % step === 0 || drop || i === frames.length - 1) track.hp.push([f.t, pct(s)]);
      const stunned = Object.keys(s.statuses).some(isStun);
      if (stunned && from === null) from = f.t;
      if (!stunned && from !== null) {
        track.stunned.push([from, f.t]);
        from = null;
      }
      if (s.berserk > 0 && !(before && before[side].berserk > 0)) track.berserk.push(f.t);
    });
    if (from !== null) track.stunned.push([from, frames.at(-1)!.t]);
    return track;
  });
}
