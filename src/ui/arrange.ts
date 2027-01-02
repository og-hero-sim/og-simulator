/**
 * The Build page's and the puzzles' boxes where a player put them (Discord suggestions, 2026-12-27 and 2027-01-02; owner:
 * "Customization is the move").
 * The page is a set of nested rows and columns, so the boxes always fill it: none overlaps another, none leaves the
 * window. Moving a box takes it out of its row or column and puts it beside another one; the others make room.
 */
export const BOXES = ['build', 'hero', 'pets', 'skins', 'links', 'gear', 'bag', 'items', 'details'] as const;
/** A puzzle's own boxes: the scores, the breakdown or the picked item under them, the bag with what's over it, and an arena puzzle's shop. */
const PUZZLE_BOXES = ['score', 'info', 'play'] as const;
const ARENA_BOXES = [...PUZZLE_BOXES, 'items'] as const;
export type BoxId = (typeof BOXES)[number] | (typeof PUZZLE_BOXES)[number];
export const BOX_NAMES: Record<BoxId, string> = { score: 'Score', info: 'Breakdown and item', play: 'Bag', build: 'Build', hero: 'Hero', pets: 'Pets', skins: 'Skins', links: 'Skill links', gear: 'Gear', bag: 'Bag', items: 'Items', details: 'Item details' };
/** Item details can stay out: they open over the left side then, as always. */
export const OPTIONAL: BoxId[] = ['details'];

type Dir = 'row' | 'col';
export type Side = 'left' | 'right' | 'top' | 'bottom';
/** `size` is a share of the row or column it's in; only how it compares with its neighbours' counts. */
export type Node = { box: BoxId; size: number } | { dir: Dir; size: number; of: Node[] };
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** The line between two neighbours of one row or column: `path` leads to it, `at` is the first neighbour's place in it. */
export interface Border extends Rect {
  path: number[];
  at: number;
  dir: Dir;
}

export const GAP = 12;
/** A folded box keeps its title bar. */
const FOLDED_H = 46;
/** Less than this and a box can't be used. Pets, Skins, Skill links and Gear have the same room round their slots at their smallest (Discord suggestion, 2027-01-02). */
const MIN: Record<BoxId, [number, number]> = { build: [300, 92], hero: [170, 142], pets: [180, 120], skins: [112, 120], links: [112, 120], gear: [190, 178], bag: [360, 250], items: [250, 220], details: [220, 140], score: [290, 200], info: [290, 150], play: [400, 340] };

const isBox = (n: Node): n is { box: BoxId; size: number } => 'box' in n;
const share = (n: Node) => Math.max(0.0001, n.size);

export function boxesIn(n: Node): BoxId[] {
  return isBox(n) ? [n.box] : n.of.flatMap(boxesIn);
}

/** The boxes as they are before anyone moves one, from sizes in px. */
export function usualPlaces(opts: { gearList?: boolean; sideBySide?: boolean; size?: (id: BoxId) => { w: number; h: number } | null } = {}): Node {
  const usual: Record<(typeof BOXES)[number], [number, number]> = { build: [1000, 96], hero: [240, 110], pets: [240, 150], skins: [240, 140], links: [240, 140], gear: [240, 180], bag: [740, 640], items: [600, 800], details: [240, 300] };
  const px = (id: (typeof BOXES)[number]) => {
    const s = opts.size?.(id);
    return s && s.w > 0 && s.h > 0 ? s : { w: usual[id][0], h: usual[id][1] };
  };
  const b = (id: (typeof BOXES)[number], dir: Dir): Node => ({ box: id, size: dir === 'row' ? px(id).w : px(id).h });
  const pair: Node[] = opts.sideBySide ? [{ dir: 'row', size: px('skins').h, of: [b('skins', 'row'), b('links', 'row')] }] : [b('skins', 'col'), b('links', 'col')];
  const left: Node = { dir: 'col', size: px('hero').w, of: [b('hero', 'col'), b('pets', 'col'), ...pair, ...(opts.gearList ? [] : [b('gear', 'col')])] };
  const middle: Node = { dir: 'row', size: px('bag').h, of: [left, b('bag', 'row')] };
  return tidy({
    dir: 'row',
    size: 1,
    of: [{ dir: 'col', size: px('hero').w + px('bag').w + GAP, of: [b('build', 'col'), middle, ...(opts.gearList ? [b('gear', 'col')] : [])] }, b('items', 'row')],
  });
}

/** A puzzle's boxes before anyone moves one: the scores over the breakdown, the bag, and the shop if there is one. */
export function usualPuzzlePlaces(shop: boolean, size?: (id: BoxId) => { w: number; h: number } | null): Node {
  const px = (id: BoxId, w: number, h: number) => size?.(id) ?? { w, h };
  const [score, play, items, page] = [px('score', 320, 420), px('play', 700, 800), px('items', 800, 800), 800];
  const left: Node = { dir: 'col', size: score.w, of: [{ box: 'score', size: score.h }, { box: 'info', size: Math.max(1, Math.max(page, play.h) - score.h - GAP) }] };
  return { dir: 'row', size: 1, of: [left, { box: 'play', size: play.w }, ...(shop ? [{ box: 'items' as const, size: items.w }] : [])] };
}

/** Rows in rows and columns in columns become one; a row or column of one is just that one. */
function tidy(n: Node): Node {
  if (isBox(n)) return n;
  const of: Node[] = [];
  for (const raw of n.of) {
    const c = tidy(raw);
    if (!isBox(c) && c.dir === n.dir) {
      const all = c.of.reduce((s, x) => s + share(x), 0);
      of.push(...c.of.map((x) => ({ ...x, size: (share(x) / all) * share(c) })));
    } else of.push(c);
  }
  return of.length === 1 ? { ...of[0]!, size: n.size } : { ...n, of };
}

function without(n: Node, id: BoxId): Node | null {
  if (isBox(n)) return n.box === id ? null : n;
  const of = n.of.map((c) => without(c, id)).filter((c): c is Node => !!c);
  return of.length ? { ...n, of } : null;
}

/** Takes a box out (only one that may stay out). */
export function takeOut(tree: Node, id: BoxId): Node {
  if (!OPTIONAL.includes(id)) return tree;
  const left = without(tree, id);
  return left ? tidy(left) : tree;
}

/** Puts a box beside another one, or beside everything (`target` null). `part`: how much of that room it takes. */
export function moveBox(tree: Node, id: BoxId, target: BoxId | null, side: Side, part = 0.5): Node {
  if (id === target) return tree;
  const rest = without(tree, id);
  if (!rest) return tree;
  const dir: Dir = side === 'left' || side === 'right' ? 'row' : 'col';
  const p = Math.max(0.1, Math.min(0.9, part));
  const beside = (n: Node): Node => {
    const me: Node = { box: id, size: p };
    const it: Node = { ...n, size: 1 - p };
    return { dir, size: n.size, of: side === 'left' || side === 'top' ? [me, it] : [it, me] };
  };
  const put = (n: Node): Node => (isBox(n) ? (n.box === target ? beside(n) : n) : { ...n, of: n.of.map(put) });
  return tidy(target === null ? beside(rest) : put(rest));
}

/** Two boxes trade places. */
export function swapBoxes(tree: Node, a: BoxId, b: BoxId): Node {
  const go = (n: Node): Node => (isBox(n) ? { ...n, box: n.box === a ? b : n.box === b ? a : n.box } : { ...n, of: n.of.map(go) });
  return go(tree);
}

const least = (n: Node, axis: 0 | 1, folded: ReadonlySet<string>): number => {
  if (isBox(n)) return axis === 1 && folded.has(n.box) ? FOLDED_H : MIN[n.box][axis];
  const along = (n.dir === 'row') === (axis === 0);
  const each = n.of.map((c) => least(c, axis, folded));
  return along ? each.reduce((s, x) => s + x, 0) + GAP * (n.of.length - 1) : Math.max(...each);
};
/** Folded boxes in a column are only their title bar; the others take the room. */
const fixedHeight = (n: Node, folded: ReadonlySet<string>): number | null => {
  if (isBox(n)) return folded.has(n.box) ? FOLDED_H : null;
  const each = n.of.map((c) => fixedHeight(c, folded));
  if (each.some((x) => x === null)) return null;
  return n.dir === 'col' ? (each as number[]).reduce((s, x) => s + x, 0) + GAP * (n.of.length - 1) : Math.max(...(each as number[]));
};

/** The px each neighbour gets: by share, but never less than it needs while the others can spare it. */
function portions(n: { dir: Dir; of: Node[] }, room: number, folded: ReadonlySet<string>): number[] {
  const axis = n.dir === 'row' ? 0 : 1;
  const free = room - GAP * (n.of.length - 1);
  const fixed = n.of.map((c) => (axis === 1 ? fixedHeight(c, folded) : null));
  const need = n.of.map((c, i) => fixed[i] ?? least(c, axis, folded));
  const total = need.reduce((s, x) => s + x, 0);
  if (total >= free) return need.map((x) => Math.max(0, (x / total) * free));
  const out: (number | null)[] = [...fixed];
  // All folded: the last one's room stays empty under them.
  if (out.every((x) => x !== null)) return out as number[];
  for (;;) {
    const open = n.of.map((_, i) => i).filter((i) => out[i] === null);
    const left = free - out.reduce<number>((s, x) => s + (x ?? 0), 0);
    const shares = open.reduce((s, i) => s + share(n.of[i]!), 0);
    const short = open.filter((i) => (share(n.of[i]!) / shares) * left < need[i]!);
    if (!short.length) {
      for (const i of open) out[i] = (share(n.of[i]!) / shares) * left;
      return out as number[];
    }
    for (const i of short) out[i] = need[i]!;
  }
}

/** Where every box and every line between two of them goes on a page `w` by `h` px. */
export function placeBoxes(tree: Node, w: number, h: number, folded: ReadonlySet<string> = new Set()): { boxes: Partial<Record<BoxId, Rect>>; borders: Border[] } {
  const boxes: Partial<Record<BoxId, Rect>> = {};
  const borders: Border[] = [];
  const go = (n: Node, r: Rect, path: number[]) => {
    if (isBox(n)) {
      boxes[n.box] = r;
      return;
    }
    const sizes = portions(n, n.dir === 'row' ? r.w : r.h, folded);
    let at = 0;
    n.of.forEach((c, i) => {
      const size = sizes[i]!;
      go(c, n.dir === 'row' ? { x: r.x + at, y: r.y, w: size, h: r.h } : { x: r.x, y: r.y + at, w: r.w, h: size }, [...path, i]);
      at += size;
      if (i < n.of.length - 1) borders.push(n.dir === 'row' ? { x: r.x + at, y: r.y, w: GAP, h: r.h, path, at: i, dir: 'row' } : { x: r.x, y: r.y + at, w: r.w, h: GAP, path, at: i, dir: 'col' });
      at += GAP;
    });
  };
  go(tree, { x: 0, y: 0, w, h }, []);
  return { boxes, borders };
}

/** The same row or column with its sizes in px, so changing one leaves the others as they are. */
function inPx(n: { dir: Dir; size: number; of: Node[] }, sizes: number[], folded: ReadonlySet<string>): Node[] {
  const shut = (c: Node) => n.dir === 'col' && fixedHeight(c, folded) !== null;
  const open = n.of.map((_, k) => k).filter((k) => !shut(n.of[k]!));
  // A folded box remembers its share for when it opens again.
  const perShare = open.length ? open.reduce((s, k) => s + sizes[k]!, 0) / open.reduce((s, k) => s + share(n.of[k]!), 0) : 1;
  return n.of.map((c, k) => ({ ...c, size: shut(c) ? share(c) * perShare : sizes[k]! }));
}

/** A row or column got `by` px longer at one end: only the boxes at that end change, not every box in it. */
function stretch(n: Node, axis: 0 | 1, by: number, end: 'first' | 'last', r: { w: number; h: number }, folded: ReadonlySet<string>): Node {
  if (isBox(n)) return n;
  const sizes = portions(n, n.dir === 'row' ? r.w : r.h, folded);
  const roomOf = (k: number) => (n.dir === 'row' ? { w: sizes[k]!, h: r.h } : { w: r.w, h: sizes[k]! });
  if ((n.dir === 'row') !== (axis === 0)) return { ...n, of: n.of.map((c, k) => stretch(c, axis, by, end, roomOf(k), folded)) };
  const open = n.of.map((_, k) => k).filter((k) => axis === 0 || fixedHeight(n.of[k]!, folded) === null);
  const k = end === 'first' ? open[0] : open[open.length - 1];
  if (k === undefined) return n;
  return { ...n, of: inPx(n, sizes, folded).map((c, i) => (i === k ? { ...stretch(c, axis, by, end, roomOf(i), folded), size: Math.max(1, c.size + by) } : c)) };
}

/** Drags a line by `by` px: what one neighbour gains the other gives, as far as both keep what they need. */
export function dragBorder(tree: Node, border: Pick<Border, 'path' | 'at'>, by: number, w: number, h: number, folded: ReadonlySet<string> = new Set()): Node {
  const go = (n: Node, r: { w: number; h: number }, path: number[]): Node => {
    if (isBox(n)) return n;
    const sizes = portions(n, n.dir === 'row' ? r.w : r.h, folded);
    if (path.length) {
      const [i, ...rest] = path;
      return { ...n, of: n.of.map((c, k) => (k === i ? go(c, n.dir === 'row' ? { w: sizes[k]!, h: r.h } : { w: r.w, h: sizes[k]! }, rest) : c)) };
    }
    const axis = n.dir === 'row' ? 0 : 1;
    const [a, b] = [border.at, border.at + 1];
    const least2 = (k: number) => Math.min(sizes[k]!, least(n.of[k]!, axis, folded));
    const move = Math.max(least2(a) - sizes[a]!, Math.min(by, sizes[b]! - least2(b)));
    const room = (k: number) => (n.dir === 'row' ? { w: sizes[k]!, h: r.h } : { w: r.w, h: sizes[k]! });
    return { ...n, of: inPx(n, sizes, folded).map((c, k) => (k === a ? { ...stretch(c, axis, move, 'last', room(k), folded), size: c.size + move } : k === b ? { ...stretch(c, axis, -move, 'first', room(k), folded), size: c.size - move } : c)) };
  };
  return go(tree, { w, h }, border.path);
}

/** Where a box let go of at (x, y) goes: beside the box under it, on the nearest side; in its middle, they trade places. */
export function dropAt(boxes: Partial<Record<BoxId, Rect>>, w: number, h: number, moving: BoxId, x: number, y: number): { target: BoxId | null; side: Side | 'swap'; show: Rect } | null {
  // Right at the page's edge: along that whole side.
  const EDGE = 14;
  const whole: [Side, boolean, Rect][] = [
    ['left', x < EDGE, { x: 0, y: 0, w: w * 0.25, h }],
    ['right', x > w - EDGE, { x: w * 0.75, y: 0, w: w * 0.25, h }],
    ['top', y < EDGE, { x: 0, y: 0, w, h: h * 0.25 }],
    ['bottom', y > h - EDGE, { x: 0, y: h * 0.75, w, h: h * 0.25 }],
  ];
  if (x < -40 || y < -40 || x > w + 40 || y > h + 40) return null;
  for (const [side, on, show] of whole) if (on) return { target: null, side, show };
  for (const [id, r] of Object.entries(boxes) as [BoxId, Rect][]) {
    if (x < r.x || y < r.y || x > r.x + r.w || y > r.y + r.h) continue;
    if (id === moving) return null;
    const fx = (x - r.x) / r.w;
    const fy = (y - r.y) / r.h;
    // A box that isn't on the page yet has no place to trade.
    if (boxes[moving] && fx > 0.3 && fx < 0.7 && fy > 0.3 && fy < 0.7) return { target: id, side: 'swap', show: r };
    const near: [Side, number][] = [['left', fx], ['right', 1 - fx], ['top', fy], ['bottom', 1 - fy]];
    const side = near.sort((a, b) => a[1] - b[1])[0]![0];
    const half: Record<Side, Rect> = { left: { ...r, w: r.w / 2 }, right: { ...r, x: r.x + r.w / 2, w: r.w / 2 }, top: { ...r, h: r.h / 2 }, bottom: { ...r, y: r.y + r.h / 2, h: r.h / 2 } };
    return { target: id, side, show: half[side] };
  }
  return null;
}

/** The box next to this one on a side (for the arrow keys). */
export function neighbour(boxes: Partial<Record<BoxId, Rect>>, id: BoxId, side: Side): BoxId | null {
  const r = boxes[id];
  if (!r) return null;
  const across = side === 'left' || side === 'right';
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  let best: BoxId | null = null;
  let far = Infinity;
  for (const [k, o] of Object.entries(boxes) as [BoxId, Rect][]) {
    if (k === id) continue;
    const gap = side === 'left' ? r.x - (o.x + o.w) : side === 'right' ? o.x - (r.x + r.w) : side === 'top' ? r.y - (o.y + o.h) : o.y - (r.y + r.h);
    if (gap < 0) continue;
    const off = across ? Math.max(0, o.y - cy, cy - (o.y + o.h)) : Math.max(0, o.x - cx, cx - (o.x + o.w));
    const d = gap + off * 3;
    if (d < far) [best, far] = [k, d];
  }
  return best;
}

/** A saved arrangement, checked: every box of its page once, sizes that are numbers. Anything else is no arrangement. */
export const readArrangement = (raw: unknown) => readBoxes(raw, BOXES);
export const readPuzzleArrangement = (raw: unknown, shop: boolean) => readBoxes(raw, shop ? ARENA_BOXES : PUZZLE_BOXES);
function readBoxes(raw: unknown, boxes: readonly BoxId[]): Node | null {
  const seen = new Set<BoxId>();
  const go = (n: unknown, depth: number): Node | null => {
    if (!n || typeof n !== 'object' || depth > 12) return null;
    const o = n as Record<string, unknown>;
    const size = typeof o.size === 'number' && Number.isFinite(o.size) && o.size > 0 ? o.size : null;
    if (size === null) return null;
    if ('box' in o) {
      const box = o.box as BoxId;
      if (!boxes.includes(box) || seen.has(box)) return null;
      seen.add(box);
      return { box, size };
    }
    if ((o.dir !== 'row' && o.dir !== 'col') || !Array.isArray(o.of) || !o.of.length) return null;
    const of = o.of.map((c) => go(c, depth + 1));
    return of.every((c): c is Node => !!c) ? { dir: o.dir, size, of } : null;
  };
  const tree = go(raw, 0);
  return tree && boxes.every((b) => seen.has(b) || OPTIONAL.includes(b)) ? tidy(tree) : null;
}
