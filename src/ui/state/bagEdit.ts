/**
 * Editing a bag with held items and keys, the same in every bag (the Build tab's, and both bags in the Battle
 * tab): where a held item lands (its held cell over the pointer's cell, as turned while held, never more than
 * REACH cells outside the bag), what dropping it does, and the arrow / space / Delete keys.
 */
import { pointerCell } from './pointerCell';
import { storageBox } from './storageBox';
import { type Cell, type Footprint, type Layout, type Rotation, findFirstFit, findNearestFit, footprintOf, isUsable, occupantsAt, orient, placeFootprint } from '../../engine/bag';
import { isSpawnItem, solidLayout } from '../../engine/combat/spawns';
import type { Gear, Item } from '../../engine/loader';
import { type Loadout, nextGearDef } from '../../engine/loadout';
import { rarityColor } from '../components/BagGrid';
import { spriteOf } from '../components/Sprite';
import { type DragItem, type DragLook, anchorShift } from '../drag';
import { getSettings } from '../settings';
import { type KeyAction, type Stored, type UiLayout, addPlacement, toStorage, fromStorage, moveBy, reachShift, removePlacement, removeStored, rotateCw, updatePlacement, updateStored } from './layoutOps';

export interface Landing {
  x: number;
  y: number;
  cells: Cell[];
  /** Its dots there (to show what it would touch). */
  dots?: Cell[];
  valid: boolean;
}

/** The definition a held item is placed with: a placed one's own (gear at its rarity), else the item (gear at the rarity it's equipped at). */
export function defFor(loadout: Loadout, d: Pick<DragItem, 'kind' | 'id' | 'item'>): Item | Gear | undefined {
  if (d.kind === 'placed') {
    const own = loadout.layout.items.get(d.id)?.def as Item | Gear | undefined;
    if (own) return own;
  }
  return loadout.data.gear.has(d.item) ? nextGearDef(loadout, d.item) : loadout.data.items.get(d.item);
}

/** An item's cells as turned, relative to its origin (in footprint order). */
export function turnedCells(def: Item | Gear | undefined, rotation: 0 | 90 | 180 | 270): Cell[] | null {
  const fp = def ? footprintOf(def) : null;
  return fp ? placeFootprint(fp, { x: 0, y: 0, rotation }).cells : null;
}

/** The colour of an item that isn't in the bag: gear has the rarity it's equipped at, as it does in the bag. */
export function looseColor(loadout: Pick<Loadout, 'data' | 'profile'>, item: string): string {
  const { data, profile } = loadout;
  const g = profile.gear;
  const gear = data.gear.has(item);
  const worn = gear ? [g.weapon, g.shield, ...g.rings, ...g.gloves].find((r) => r?.id === item) : undefined;
  return rarityColor(worn?.rarity ?? data.items.get(item)?.rarity ?? null, gear && !worn);
}

/** How a held item looks. */
export function lookOf(loadout: Loadout, d: DragItem): DragLook | null {
  const def = defFor(loadout, d);
  const cells = turnedCells(def, d.rotation);
  if (!def || !cells) return null;
  const isGear = loadout.data.gear.has(d.item);
  const entry = d.kind === 'placed' ? loadout.entries.get(d.id) : undefined;
  const color = entry?.kind === 'gear' && entry.gearRarity ? rarityColor(entry.gearRarity) : looseColor(loadout, d.item);
  return { cells, color, gear: entry ? entry.kind === 'gear' : isGear, sprite: spriteOf(def as Parameters<typeof spriteOf>[0], d.rotation) };
}

/** Where a held item lands with its held cell over bag cell (x, y). */
export function landing(loadout: Loadout, d: DragItem, x: number, y: number): Landing | null {
  const cells = turnedCells(defFor(loadout, d), d.rotation);
  if (!cells) return null;
  const g = cells[d.grab] ?? cells[0]!;
  const abs = cells.map((c) => ({ x: c.x + x - g.x, y: c.y + y - g.y }));
  const { dx, dy } = reachShift(abs, loadout.bag);
  const moved = abs.map((c) => ({ x: c.x + dx, y: c.y + dy }));
  const ignore = d.kind === 'placed' ? d.id : undefined;
  // Any other item can go over pet / skin spawns: they move out of its way (user, 2026-12-14).
  const lay = isSpawnItem(loadout.data, d.item) ? loadout.layout : solidLayout(loadout.data, loadout.layout);
  const valid = moved.every((c) => isUsable(loadout.bag, c.x, c.y) && occupantsAt(lay, c.x, c.y).every((o) => o === ignore));
  const ox = x - g.x + dx;
  const oy = y - g.y + dy;
  const fp = footprintOf(defFor(loadout, d)!);
  const dots = fp ? placeFootprint(fp, { x: ox, y: oy, rotation: d.rotation }).dots : [];
  return { x: ox, y: oy, cells: moved, dots, valid };
}

/** Drop a held item into the bag: moved (and turned), out of the storage, or new. Returns the layout and the item now selected. */
export function dropInBag(layout: UiLayout, d: DragItem, at: Landing): { layout: UiLayout; selected: string } {
  if (d.kind === 'placed') return { layout: updatePlacement(layout, d.id, { x: at.x, y: at.y, rotation: d.rotation }), selected: d.id };
  if (d.kind === 'stored') return { layout: updatePlacement(fromStorage(layout, d.id, at.x, at.y), d.id, { rotation: d.rotation }), selected: d.id };
  const r = addPlacement(layout, { item: d.item, x: at.x, y: at.y, rotation: d.rotation, supply: !!d.supply });
  return { layout: r.layout, selected: r.id };
}

/**
 * Remove a placed or stored item. Pet (and skin) spawns can't really go, since the bag keeps as many as the pets
 * give (deleting one would only put it straight back): they're moved to the bottom-right corner of the storage
 * box instead, turned as they were (user, 2026-12-12).
 */
export function removeItem(layout: UiLayout, loadout: Pick<Loadout, 'data'>, id: string): UiLayout {
  const placed = layout.placements.find((p) => p.id === id);
  const stored = layout.storage?.find((p) => p.id === id);
  const item = placed?.item ?? stored?.item;
  if (!item) return layout;
  if (!isSpawnItem(loadout.data, item)) return placed ? removePlacement(layout, id) : removeStored(layout, id);
  // Shares of the box: the storage box keeps an item inside it, so (1, 1) is its bottom-right corner.
  if (placed) return toStorage(layout, id, 1, 1);
  return updateStored(layout, id, { x: 1, y: 1 });
}

/** Where an item clicked in a list goes: the first free spot as it is, else the first one it fits turned (owner, 2026-12-30). */
export const firstSpot = (lay: Layout, fp: Footprint) => gearLanding(lay, fp);

/**
 * Where a gear piece just picked in the Gear box goes (user, 2026-12-12): the old piece's spot, turned the same
 * way, when it fits there; else the free spot nearest to it (or the first free spot), trying each turn; else
 * nowhere (null): it goes to the storage box. `old` = the piece it replaces, whose cells count as free.
 */
export function gearLanding(lay: Layout, fp: Footprint, old?: { id: string; x: number; y: number; rotation: Rotation }): { x: number; y: number; rotation: Rotation } | null {
  const fitsAt = (x: number, y: number, r: Rotation) =>
    orient(fp, r).cells.every((c) => isUsable(lay.bag, c.x + x, c.y + y) && occupantsAt(lay, c.x + x, c.y + y).every((id) => id === old?.id));
  if (old && fitsAt(old.x, old.y, old.rotation)) return { x: old.x, y: old.y, rotation: old.rotation };
  const first: Rotation = old?.rotation ?? 0;
  for (const rotation of [first, ...([0, 90, 180, 270] as const).filter((r) => r !== first)]) {
    const at = old ? findNearestFit(lay, fp, rotation, old, old.id) : findFirstFit(lay, fp, rotation);
    if (at) return { ...at, rotation };
  }
  return null;
}

/** Of the items a delete was aimed at, those that went to the storage box instead (pet spawns), to flash them there. */
export function stashedIds(after: UiLayout, removed: readonly (string | null | undefined)[]): string[] {
  const stored = new Set((after.storage ?? []).map((s) => s.id));
  return removed.filter((id): id is string => !!id && stored.has(id));
}

/** Drop a held item in the bin (a pet spawn goes to the storage box's corner instead, see removeItem). */
export function dropInBin(layout: UiLayout, d: DragItem, loadout?: Pick<Loadout, 'data'>): UiLayout {
  if (d.kind !== 'placed' && d.kind !== 'stored') return layout;
  if (loadout) return removeItem(layout, loadout, d.id);
  return d.kind === 'placed' ? removePlacement(layout, d.id) : removeStored(layout, d.id);
}

const sizeOf = (cells: Cell[]) => ({ w: Math.max(...cells.map((c) => c.x)) + 1, h: Math.max(...cells.map((c) => c.y)) + 1 });

/**
 * How far the top-left corner of w × h cells standing at `rotation` moves when they turn a quarter clockwise round
 * their centre, in whole cells. An even × odd shape has its centre on the edge between two cells: it turns round the
 * cell beside it (the upper one as the shape stands at 0°), always the same one, so it goes round like the hand of a
 * clock and is back after four turns (Discord suggestion, 2027-01-02: it used to swing forth and back).
 */
function centreTurn(rotation: Rotation, w: number, h: number): { dx: number; dy: number } {
  // From the centre to the middle of that cell, turned along with the shape.
  const upright = rotation % 180 === 0 ? { w, h } : { w: h, h: w };
  let from = (upright.w + upright.h) % 2 === 0 ? { x: 0, y: 0 } : upright.h % 2 === 0 ? { x: 0, y: -0.5 } : { x: -0.5, y: 0 };
  const quarter = (v: { x: number; y: number }) => ({ x: -v.y, y: v.x });
  for (let k = 0; k < rotation / 90; k++) from = quarter(from);
  const to = quarter(from);
  return { dx: (w - h) / 2 + from.x - to.x, dy: (h - w) / 2 + from.y - to.y };
}

/**
 * How far an item's corner moves when it turns from `now` to `then`, keeping what the settings say: a corner, the
 * centre, or the cell you click (square items and the rest each have their own). `clicked` finds the index of the
 * cell under the pointer (-1: it isn't on the item, e.g. space with the pointer elsewhere; then it's the centre).
 */
function turnShift(rotation: Rotation, now: Cell[], then: Cell[], clicked: () => number): { dx: number; dy: number } {
  const a = sizeOf(now);
  const b = sizeOf(then);
  const s = getSettings();
  const pivot = a.w === a.h ? s.placedSquarePivot : s.placedOtherPivot;
  const i = pivot === 'cursor' ? clicked() : -1;
  if (i >= 0) return { dx: now[i]!.x - then[i]!.x, dy: now[i]!.y - then[i]!.y };
  return pivot === 'cursor' || pivot === 'center' ? centreTurn(rotation, a.w, a.h) : anchorShift(pivot, a.w, a.h, b.w, b.h);
}

/** A placed item turned a quarter clockwise, keeping what the settings say (default the top-left corner), within reach of the bag. */
export function turnInBag(loadout: Loadout, p: { id: string; item: string; x: number; y: number; rotation: Rotation }): { x: number; y: number; rotation: Rotation } {
  const rotation = rotateCw(p.rotation);
  const def = defFor(loadout, { kind: 'placed', id: p.id, item: p.item });
  const now = turnedCells(def, p.rotation);
  const then = turnedCells(def, rotation);
  if (!now || !then) return { x: p.x, y: p.y, rotation };
  const at = pointerCell();
  const { dx, dy } = turnShift(p.rotation, now, then, () => (at ? now.findIndex((c) => c.x + p.x === at.x && c.y + p.y === at.y) : -1));
  const r = reachShift(then.map((c) => ({ x: c.x + p.x + dx, y: c.y + p.y + dy })), loadout.bag);
  return { x: p.x + dx + r.dx, y: p.y + dy + r.dy, rotation };
}

/** The same for an item in the storage box of this bag (Discord suggestion, 2027-01-02). */
function turnInStorage(loadout: Loadout, s: Stored, scope: string): Pick<Stored, 'x' | 'y' | 'rotation'> {
  const rotation = rotateCw(s.rotation);
  const def = defFor(loadout, { kind: 'stored', id: s.id, item: s.item });
  const now = turnedCells(def, s.rotation);
  const then = turnedCells(def, rotation);
  const box = storageBox(scope);
  if (!now || !then || !box) return { x: s.x, y: s.y, rotation };
  // Where it's drawn: the box keeps an item inside it.
  const { w, h } = sizeOf(now);
  const left = Math.max(0, Math.min(box.w - w, s.x * box.w));
  const top = Math.max(0, Math.min(box.h - h, s.y * box.h));
  const at = box.pointer && { x: Math.floor(box.pointer.x - left), y: Math.floor(box.pointer.y - top) };
  const { dx, dy } = turnShift(s.rotation, now, then, () => (at ? now.findIndex((c) => c.x === at.x && c.y === at.y) : -1));
  return { x: s.x + dx / box.w, y: s.y + dy / box.h, rotation };
}

/**
 * A key on the selected item: arrows move it (no further than REACH cells out), space turns it, Delete removes it,
 * Escape lets go. Items in the storage box (`scope`: this bag's) only turn or go. Returns null when nothing changes.
 */
export function keyOnSelected(layout: UiLayout, loadout: Loadout, selected: string, action: KeyAction, scope = 'build'): { layout?: UiLayout; selected: string | null } | null {
  const stored = layout.storage?.find((x) => x.id === selected);
  if (stored) {
    if (action === 'rotate') return { layout: updateStored(layout, selected, turnInStorage(loadout, stored, scope)), selected };
    if (action === 'remove') return { layout: removeItem(layout, loadout, selected), selected: null };
    if (action === 'cancel') return { selected: null };
    return null;
  }
  const p = layout.placements.find((x) => x.id === selected);
  if (!p) return null;
  const d = moveBy(action);
  if (d) {
    const def = defFor(loadout, { kind: 'placed', id: p.id, item: p.item });
    const cells = turnedCells(def, p.rotation);
    if (!cells) return null;
    const abs = cells.map((c) => ({ x: c.x + p.x + d.dx, y: c.y + p.y + d.dy }));
    const s = reachShift(abs, loadout.bag);
    const x = p.x + d.dx + s.dx;
    const y = p.y + d.dy + s.dy;
    return x === p.x && y === p.y ? null : { layout: updatePlacement(layout, selected, { x, y }), selected };
  }
  if (action === 'rotate') return { layout: updatePlacement(layout, selected, turnInBag(loadout, p)), selected };
  if (action === 'remove') return { layout: removeItem(layout, loadout, selected), selected: null };
  if (action === 'cancel') return { selected: null };
  return null;
}

// ---------------------------------------------------------------- several selected items, as one group

/** Where a group of selected items would end up, and whether it may go there. */
interface GroupLanding extends Landing {
  /** The layout with every item of the group moved (and turned). */
  layout: UiLayout;
  /** Every group item's cells there (the preview), not only the held one's. */
  cells: Cell[];
}

/** A placed item's cells at a placement. */
function cellsAt(loadout: Loadout, p: { id: string; item: string; x: number; y: number; rotation: Rotation }): Cell[] | null {
  const rel = turnedCells(defFor(loadout, { kind: 'placed', id: p.id, item: p.item }), p.rotation);
  return rel ? rel.map((c) => ({ x: c.x + p.x, y: c.y + p.y })) : null;
}

type Placed = UiLayout['placements'][number];

/**
 * The placed items `ids` moved as one piece: turned a quarter clockwise `turns` times round the middle of the
 * box around all their cells (centreTurn, so four turns bring it home), then shifted by (dx, dy). Items keep their places relative to each other, dots included.
 * It's valid when every cell is on a usable bag cell and on no item outside the group. Items in the storage box
 * aren't part of it. Null when no selected item is in the bag.
 */
function moveGroup(layout: UiLayout, loadout: Loadout, ids: readonly string[], t: { turns?: number; dx?: number; dy?: number }): GroupLanding | null {
  const set = new Set(ids);
  let group: Placed[] = layout.placements.filter((p) => set.has(p.id));
  if (!group.length) return null;
  const turns = (((t.turns ?? 0) % 4) + 4) % 4;
  for (let k = 0; k < turns; k++) {
    const all = group.map((p) => cellsAt(loadout, p));
    if (all.some((c) => !c)) return null;
    const flat = all.flat() as Cell[];
    const minX = Math.min(...flat.map((c) => c.x));
    const maxX = Math.max(...flat.map((c) => c.x));
    const minY = Math.min(...flat.map((c) => c.y));
    const maxY = Math.max(...flat.map((c) => c.y));
    const w = maxX - minX + 1;
    const h = maxY - minY + 1;
    // The turned box (h wide, w tall) keeps the old box's middle.
    const c = centreTurn(group[0]!.rotation, w, h);
    const nx = minX + c.dx;
    const ny = minY + c.dy;
    group = group.map((p, i) => {
      // A quarter clockwise (y down): the box's left column becomes its top row.
      const turned = all[i]!.map((c) => ({ x: nx + (maxY - c.y), y: ny + (c.x - minX) }));
      const rotation = rotateCw(p.rotation);
      const rel = turnedCells(defFor(loadout, { kind: 'placed', id: p.id, item: p.item }), rotation)!;
      // Turned shapes start at (0, 0), so the origin is the top-left of the turned cells.
      const x = Math.min(...turned.map((c) => c.x)) - Math.min(...rel.map((c) => c.x));
      const y = Math.min(...turned.map((c) => c.y)) - Math.min(...rel.map((c) => c.y));
      return { ...p, x, y, rotation };
    });
  }
  const dx = t.dx ?? 0;
  const dy = t.dy ?? 0;
  group = group.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));
  const cells: Cell[] = [];
  for (const p of group) {
    const c = cellsAt(loadout, p);
    if (!c) return null;
    cells.push(...c);
  }
  const valid = cells.every((c) => isUsable(loadout.bag, c.x, c.y) && occupantsAt(loadout.layout, c.x, c.y).every((o) => set.has(o)));
  const byId = new Map(group.map((p) => [p.id, p]));
  const next = { ...layout, placements: layout.placements.map((p) => byId.get(p.id) ?? p) };
  const first = group[0]!;
  return { layout: next, x: first.x, y: first.y, cells, valid };
}

/**
 * A key on several selected items: arrows move them all one cell, space turns them all a quarter clockwise round
 * the selection's middle. A move or turn that would put any of them off the bag or on another item is refused:
 * `valid` is false and the layout is the one they'd have had (not to be kept). Null for other keys.
 */
export function keyOnGroup(layout: UiLayout, loadout: Loadout, ids: readonly string[], action: KeyAction): GroupLanding | null {
  const d = moveBy(action);
  if (d) return moveGroup(layout, loadout, ids, d);
  if (action === 'rotate') return moveGroup(layout, loadout, ids, { turns: 1 });
  return null;
}

/**
 * Where a group lands when one of its items is held with its held cell over bag cell (x, y). Turning the held
 * item while it's held (space) turns the whole group round its middle; then the group is shifted so the held
 * cell is under the pointer. The dots shown are the held item's.
 */
export function groupLanding(layout: UiLayout, loadout: Loadout, ids: readonly string[], d: DragItem, x: number, y: number): GroupLanding | null {
  const held = layout.placements.find((p) => p.id === d.id);
  if (d.kind !== 'placed' || !held || !ids.includes(d.id)) return null;
  const turns = ((d.rotation - held.rotation) / 90 + 4) % 4;
  const turned = moveGroup(layout, loadout, ids, { turns });
  const h = turned?.layout.placements.find((p) => p.id === d.id);
  const rel = turnedCells(defFor(loadout, d), d.rotation);
  if (!turned || !h || !rel) return null;
  const g = rel[d.grab] ?? rel[0]!;
  const dx = x - (h.x + g.x);
  const dy = y - (h.y + g.y);
  const r = moveGroup(layout, loadout, ids, { turns, dx, dy });
  if (!r) return null;
  const at = r.layout.placements.find((p) => p.id === d.id)!;
  const fp = footprintOf(defFor(loadout, d)!);
  const dots = fp ? placeFootprint(fp, { x: at.x, y: at.y, rotation: at.rotation }).dots : [];
  return { ...r, x: at.x, y: at.y, dots };
}

/**
 * Equipped gear pieces that aren't in the bag or the storage box, one id per missing copy (two identical rings with
 * one placed: one id). Gear with no shape yet can't be placed and isn't counted. For the Bag box's "Place all".
 */
export function missingGear(loadout: Pick<Loadout, 'data' | 'profile' | 'entries'>, stored: readonly string[] = []): string[] {
  const { data, profile } = loadout;
  const have = new Map<string, number>();
  for (const e of loadout.entries.values()) if (e.kind === 'gear') have.set(e.def.id, (have.get(e.def.id) ?? 0) + 1);
  for (const id of stored) if (data.gear.has(id)) have.set(id, (have.get(id) ?? 0) + 1);
  const seen = new Map<string, number>();
  const out: string[] = [];
  for (const r of [profile.gear.weapon, profile.gear.shield, ...profile.gear.rings, ...profile.gear.gloves]) {
    if (!r) continue;
    const k = (seen.get(r.id) ?? 0) + 1;
    seen.set(r.id, k);
    const g = data.gear.get(r.id);
    if (g && g.shape !== null && k > (have.get(r.id) ?? 0)) out.push(r.id);
  }
  return out;
}
