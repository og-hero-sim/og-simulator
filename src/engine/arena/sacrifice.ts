/**
 * What a skin's quest takes for good (the owner, 2026-12-30: "you need to consider the cost of the armor sacrifice to activate it"):
 * every marked bag slot has to be covered by an item that fits, and those items are gone. An item may stick out over the marked
 * slots [UNVERIFIED], and can be turned. The price is the cheapest set that covers them all.
 */
import { BAG_WIDTH, ROTATIONS, orient } from '../bag';
import type { Item } from '../loader';

export interface Sacrifice {
  /** Coins of the cheapest set of items. */
  cost: number;
  /** The items of that set. */
  cheapest: string[];
  /** Nothing covered yet. */
  start: Covered;
  /** Coins still needed from here; 0: done. */
  left: (at: Covered) => number;
  /** The best place for this item: where the rest gets cheapest. Null: it's no use any more. */
  put: (at: Covered, id: string) => Covered | null;
}

/** Bag cells taken, one bit each: y * 8 + x. */
export type Covered = bigint;

/** `tiles`: the bag from the top, # = a marked slot. Null when nothing covers them. */
export function sacrificeFor(tiles: readonly string[], items: readonly Item[]): Sacrifice | null {
  const bit = (x: number, y: number) => 1n << BigInt(y * BAG_WIDTH + x);
  let marked = 0n;
  tiles.forEach((row, y) => [...row].forEach((c, x) => c === '#' && (marked |= bit(x, y))));
  // Every way to lay an item over at least one marked slot.
  const ways = new Map<string, bigint[]>();
  for (const i of items) {
    const all = new Set<bigint>();
    for (const r of ROTATIONS) {
      const { cells } = orient({ cells: i.shape!, dots: [] }, r);
      const [w, h] = [Math.max(...cells.map((c) => c.x)) + 1, Math.max(...cells.map((c) => c.y)) + 1];
      for (let y = 0; y + h <= tiles.length; y++) for (let x = 0; x + w <= BAG_WIDTH; x++) all.add(cells.reduce((m, c) => m | bit(x + c.x, y + c.y), 0n));
    }
    ways.set(i.id, [...all].filter((m) => m & marked));
  }
  // For the price only the cheapest item of a shape matters.
  const best = new Map<bigint, Item>();
  for (const i of items) for (const m of ways.get(i.id)!) if (!best.has(m) || best.get(m)!.value! > i.value!) best.set(m, i);
  const known = new Map<Covered, { cost: number; ids: string[] }>();
  const rest = (at: Covered): { cost: number; ids: string[] } => {
    const open = marked & ~at;
    if (!open) return { cost: 0, ids: [] };
    const old = known.get(at);
    if (old) return old;
    const first = open & -open;
    let out = { cost: Infinity, ids: [] as string[] };
    for (const [m, i] of best) {
      if (!(m & first) || m & at) continue;
      const then = rest(at | m);
      if (i.value! + then.cost < out.cost) out = { cost: i.value! + then.cost, ids: [i.id, ...then.ids] };
    }
    known.set(at, out);
    return out;
  };
  const places = new Map<string, Covered | null>();
  const whole = rest(0n);
  if (!Number.isFinite(whole.cost)) return null;
  return {
    cost: whole.cost,
    cheapest: whole.ids,
    start: 0n,
    left: (at) => rest(at).cost,
    put: (at, id) => {
      const key = `${at}|${id}`;
      if (!places.has(key)) {
        let to: Covered | null = null;
        for (const m of ways.get(id) ?? []) if (!(m & at) && rest(at | m).cost < rest(to ?? at).cost) to = at | m;
        places.set(key, to);
      }
      return places.get(key)!;
    },
  };
}
