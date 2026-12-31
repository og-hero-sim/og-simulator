/**
 * The placement table (data/placement_table.yaml): what each dot connection is worth, learned from fights
 * (tools/placement/train.ts). A layout's worth is the sum of its connections, so thousands of layouts can be compared
 * without a fight; the optimizer then fights only with the best few.
 *
 * Worth is in "how much better", about 0.01 = 1% more damage (or 1 score point, for beating opponents). It only
 * compares layouts of the same items: the numbers say where things should go, not which items are good.
 */
import { type Cell, footprintOf, orient } from '../bag';
import { activeEffects, dotAffects } from '../effects/resolve';
import type { GameData } from '../loader';
import type { Loadout } from '../loadout';
import type { LayoutData, PlacementWorth } from '../model';
import type { Rng } from '../rng';

type Placement = LayoutData['placements'][number];
type Rot = Placement['rotation'];

/** What one connection is worth: the pair's own number on top of what the giver is worth on anything it affects. */
export const connectionWorth = (w: PlacementWorth, from: string, to: string): number => (w.gives[from] ?? 0) + (w.pairs[`${from}>${to}`] ?? 0);

/** Every connection in a layout that does something: an item, and an item under its dots that its effects work on (`only`: just those from or to this item). */
export function connections(lo: Loadout, only?: string): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  const at = new Map<string, string>();
  for (const [id, it] of lo.layout.items) for (const c of it.cells) at.set(`${c.x},${c.y}`, id);
  for (const [id, it] of lo.layout.items) {
    const me = lo.entries.get(id);
    if (!me || !it.dots.length) continue;
    const effects = activeEffects(me).map((e) => e.effect);
    for (const to of new Set(it.dots.map((c) => at.get(`${c.x},${c.y}`)))) {
      if (only && id !== only && to !== only) continue;
      const target = to && to !== id ? lo.entries.get(to) : undefined;
      if (target && dotAffects(effects, target)) out.push({ from: me.def.id, to: target.def.id });
    }
  }
  return out;
}

/** How many of each connection ("giver>target") a layout has. */
export function countConnections(lo: Loadout): Record<string, number> {
  const c: Record<string, number> = {};
  for (const { from, to } of connections(lo)) c[`${from}>${to}`] = (c[`${from}>${to}`] ?? 0) + 1;
  return c;
}

export const layoutWorth = (w: PlacementWorth, lo: Loadout): number => connections(lo).reduce((a, c) => a + connectionWorth(w, c.from, c.to), 0);

interface Turned {
  rotation: Rot;
  cells: Cell[];
  dots: Cell[];
}

/** One item of the search: its turns, and what its dots are worth on each other item. */
interface Piece {
  turns: Turned[];
  worth: number[];
}

const cellsKey = (t: Turned) => [t.cells, t.dots].map((l) => l.map((c) => `${c.x},${c.y}`).sort().join(';')).join('|');

export interface TableSearchOptions {
  /** Changes to try. */
  steps?: number;
  /** Layouts to give back, best first. */
  keep?: number;
  /** Items that must stay where they are, by id. */
  fixed?: ReadonlySet<string>;
  /** Shakes every connection's worth by about this much, for layouts that are good in another way each time. */
  shake?: number;
}

/**
 * Searches layouts of these items by the table alone (simulated annealing: moves, turns and swaps), and gives back
 * the best different ones. No fights, so it's fast; `placements` must fit the bag.
 */
export function searchByTable(data: GameData, w: PlacementWorth, lo: Loadout, placements: readonly Placement[], rng: Rng, opts: TableSearchOptions = {}): { placements: Placement[]; worth: number }[] {
  const { steps = 20_000, keep = 8 } = opts;
  const { width, height, mask } = lo.bag;
  const n = placements.length;
  const entry = placements.map((p) => lo.entries.get(p.id!)!);
  const shaken = new Map<string, number>();
  const worthOf = (from: string, to: string) => {
    const w0 = connectionWorth(w, from, to);
    if (!opts.shake) return w0;
    const key = `${from}>${to}`;
    if (!shaken.has(key)) shaken.set(key, opts.shake * Math.sqrt(-2 * Math.log(1 - rng.next())) * Math.cos(2 * Math.PI * rng.next()));
    return w0 + shaken.get(key)!;
  };
  const pieces: Piece[] = placements.map((p, i) => {
    const fp = footprintOf(entry[i]!.def)!;
    const seen = new Set<string>();
    const turns = ([p.rotation, 0, 90, 180, 270] as Rot[])
      .map((rotation) => ({ rotation, ...orient(fp, rotation) }))
      .filter((t) => !seen.has(cellsKey(t)) && seen.add(cellsKey(t)));
    const effects = activeEffects(entry[i]!).map((e) => e.effect);
    return { turns, worth: entry.map((t, j) => (j !== i && dotAffects(effects, t) ? worthOf(entry[i]!.def.id, t.def.id) : 0)) };
  });
  const movable = placements.map((_, i) => i).filter((i) => !opts.fixed?.has(placements[i]!.id!));
  if (!movable.length) return [];

  const xs = placements.map((p) => p.x);
  const ys = placements.map((p) => p.y);
  const ts = pieces.map(() => 0); // each piece's current rotation is its first turn
  const grid = new Int16Array(width * height).fill(-1);
  const lift = (i: number) => {
    for (const c of pieces[i]!.turns[ts[i]!]!.cells) grid[(ys[i]! + c.y) * width + xs[i]! + c.x] = -1;
  };
  /** Puts piece i down; false (and nothing put down) when it doesn't fit. */
  const put = (i: number, x: number, y: number, t: number): boolean => {
    const cells = pieces[i]!.turns[t]!.cells;
    for (const c of cells) {
      const cx = x + c.x;
      const cy = y + c.y;
      if (cx < 0 || cy < 0 || cx >= width || cy >= height || !mask[cy * width + cx] || grid[cy * width + cx] !== -1) return false;
    }
    for (const c of cells) grid[(y + c.y) * width + x + c.x] = i;
    xs[i] = x;
    ys[i] = y;
    ts[i] = t;
    return true;
  };
  for (let i = 0; i < n; i++) if (!put(i, xs[i]!, ys[i]!, 0)) return [];

  const hit = new Int32Array(n).fill(-1);
  let stamp = 0;
  const worthNow = () => {
    let sum = 0;
    for (let i = 0; i < n; i++) {
      stamp++;
      for (const d of pieces[i]!.turns[ts[i]!]!.dots) {
        const cx = xs[i]! + d.x;
        const cy = ys[i]! + d.y;
        if (cx < 0 || cy < 0 || cx >= width || cy >= height) continue;
        const j = grid[cy * width + cx]!;
        if (j < 0 || j === i || hit[j] === stamp) continue;
        hit[j] = stamp;
        sum += pieces[i]!.worth[j]!;
      }
    }
    return sum;
  };

  const found = new Map<string, { placements: Placement[]; worth: number }>();
  let floor = -Infinity;
  const note = (worth: number) => {
    if (found.size >= keep && worth <= floor) return;
    // Two layouts with the same connections fight the same, so only one of them is kept.
    const key = worth.toFixed(5);
    if (found.has(key)) return;
    found.set(key, { worth, placements: placements.map((p, i) => ({ ...p, x: xs[i]!, y: ys[i]!, rotation: pieces[i]!.turns[ts[i]!]!.rotation })) });
    if (found.size > keep) found.delete([...found].reduce((a, b) => (b[1].worth < a[1].worth ? b : a))[0]);
    floor = Math.min(...[...found.values()].map((f) => f.worth));
  };

  let cur = worthNow();
  note(cur);
  // Start hot enough to lose a good connection now and then, end only taking improvements.
  const hot = Math.max(1e-6, ...pieces.flatMap((p) => p.worth.map(Math.abs)));
  for (let s = 0; s < steps; s++) {
    const temp = hot * 0.5 * (1 - s / steps) ** 2 + 1e-9;
    const a = movable[rng.int(movable.length)]!;
    const old = [xs[a]!, ys[a]!, ts[a]!] as const;
    const swap = movable.length > 1 && rng.next() < 0.4;
    let undo: () => void;
    if (swap) {
      const b = movable[rng.int(movable.length)]!;
      if (a === b) continue;
      const oldB = [xs[b]!, ys[b]!, ts[b]!] as const;
      lift(a);
      lift(b);
      const okA = put(a, oldB[0], oldB[1], rng.int(pieces[a]!.turns.length));
      const okB = okA && put(b, old[0], old[1], rng.int(pieces[b]!.turns.length));
      undo = () => {
        if (okA) lift(a);
        if (okB) lift(b);
        put(a, ...old);
        put(b, ...oldB);
      };
      if (!okB) {
        undo();
        continue;
      }
    } else {
      lift(a);
      if (!put(a, rng.int(width), rng.int(height), rng.int(pieces[a]!.turns.length))) {
        put(a, ...old);
        continue;
      }
      undo = () => {
        lift(a);
        put(a, ...old);
      };
    }
    const next = worthNow();
    if (next >= cur || rng.next() < Math.exp((next - cur) / temp)) {
      cur = next;
      note(cur);
    } else undo();
  }
  return [...found.values()].sort((x, y) => y.worth - x.worth);
}
