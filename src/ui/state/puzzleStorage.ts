/** The Puzzle page's storage box: every item starts in it, laid out in rows so none lies on another (a player's idea the owner approved, 2026-12-29). */
import { type Cell, type Rotation, footprintOf, placeFootprint } from '../../engine/bag';
import type { GameData } from '../../engine/loader';
import type { LayoutData } from '../../engine/model';
import type { Stored } from './layoutOps';

type Placement = LayoutData['placements'][number];

/** The box in cells of the bag's size: as wide as a bag, and taller. */
export const STORAGE_COLS = 8;
const MIN_ROWS = 8;

function cellsOf(data: GameData, item: string, rotation: Rotation): Cell[] {
  const def = data.items.get(item) ?? data.gear.get(item);
  const fp = def ? footprintOf(def) : null;
  if (!fp) return [{ x: 0, y: 0 }];
  const cells = placeFootprint(fp, { x: 0, y: 0, rotation }).cells;
  const [x, y] = [Math.min(...cells.map((c) => c.x)), Math.min(...cells.map((c) => c.y))];
  return cells.map((c) => ({ x: c.x - x, y: c.y - y }));
}

const key = (x: number, y: number) => `${x},${y}`;
/** The first free spot, left to right and top to bottom, or null within `rows`. */
function firstFree(taken: ReadonlySet<string>, cells: Cell[], rows: number): Cell | null {
  for (let y = 0; y < rows; y++) for (let x = 0; x < STORAGE_COLS; x++) if (cells.every((c) => c.x + x < STORAGE_COLS && c.y + y < rows && !taken.has(key(c.x + x, c.y + y)))) return { x, y };
  return null;
}

/** All of a puzzle's items in the storage, and how many rows the box has (a free one at the bottom). */
export function allStored(data: GameData, items: readonly Placement[]): { stored: Stored[]; rows: number } {
  const taken = new Set<string>();
  const spots = new Map<string, Cell>();
  // Big ones first, so the rows fill up well.
  for (const p of [...items].sort((a, b) => cellsOf(data, b.item, 0).length - cellsOf(data, a.item, 0).length)) {
    const cells = cellsOf(data, p.item, 0);
    const at = firstFree(taken, cells, 99)!;
    for (const c of cells) taken.add(key(c.x + at.x, c.y + at.y));
    spots.set(p.id!, at);
  }
  const rows = Math.max(MIN_ROWS, ...[...taken].map((k) => Number(k.split(',')[1]) + 2));
  return { rows, stored: items.map((p) => ({ id: p.id!, item: p.item, x: spots.get(p.id!)!.x / STORAGE_COLS, y: spots.get(p.id!)!.y / rows, rotation: 0, supply: false })) };
}

/** Where an item taken out of the bag goes: the first free spot, else the bottom-right corner. As shares of the box. */
export function freeSpot(data: GameData, stored: readonly Stored[], rows: number, item: string, rotation: Rotation): { x: number; y: number } {
  const taken = new Set<string>();
  for (const s of stored) {
    const [x, y] = [s.x * STORAGE_COLS, s.y * rows];
    // Dropped anywhere, an item can touch two columns and two rows of cells.
    for (const c of cellsOf(data, s.item, s.rotation)) for (const cx of [Math.floor(x + 0.05), Math.ceil(x - 0.05)]) for (const cy of [Math.floor(y + 0.05), Math.ceil(y - 0.05)]) taken.add(key(c.x + cx, c.y + cy));
  }
  const at = firstFree(taken, cellsOf(data, item, rotation), rows);
  return at ? { x: at.x / STORAGE_COLS, y: at.y / rows } : { x: 1, y: 1 };
}
