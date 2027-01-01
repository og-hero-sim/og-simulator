/** How big the bag's cells are (px), for phones, wide windows and boxes a player sized. */
import { BASE_SIZE, BIG_SIZE } from '../components/BagGrid';

/** The storage box beside the bag is this many cells wide. */
export const STORAGE_CELLS = 3;

/** Cell size (px) that fits a bag `cells` wide into a box `width` px wide (less the panel's padding), at most the normal 40. */
export function fitCellSize(width: number, cells: number): number {
  if (!(width > 0) || cells <= 0) return BASE_SIZE;
  return Math.max(16, Math.min(BASE_SIZE, Math.floor((width - 34) / cells)));
}

/** Cell size (px) for a bag box a player sized: as big as shows the bag and its storage whole. */
export function boxCellSize(w: number, h: number, across: number, down: number): number {
  if (!(w > 0) || !(h > 0) || across <= 0 || down <= 0) return BASE_SIZE;
  return Math.max(14, Math.min(BIG_SIZE, Math.floor(Math.min((w - 20) / (across + STORAGE_CELLS), h / down))));
}

/**
 * Cell size (px) for the Build page on a wide window: as big as fits a frame `height` px tall and `down` cells, while
 * the bag and its storage take a bit over half of `room` (what the left column leaves); the item list keeps the rest.
 */
export function growCellSize(room: number, height: number, down: number, frame?: number): number {
  if (!(room > 0) || !(height > 0) || down <= 0) return BASE_SIZE;
  // `frame`: the bag's own width, once its border with the item list was dragged somewhere.
  const across = (frame ? frame - 24 : room * 0.55 - 70) / (8 + 2 + STORAGE_CELLS);
  return Math.max(BASE_SIZE, Math.min(BIG_SIZE, Math.floor(Math.min(across, height / down))));
}
