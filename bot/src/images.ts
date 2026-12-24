/**
 * Screenshots → what kind of screen each is, and the small crops sent to Claude. Every position is measured in bag
 * cells from the bag grid the simulator's screenshot reader finds, so any phone or PC size works.
 */
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { type FoundGrid, cellColourMask, findGrids } from '../../src/engine/screenshot/grid';
import { type RgbaImage, crop, resampleArea } from '../../src/engine/screenshot/image';
import type { BotConfig, Region } from './config';

export type ShotKind = 'enemy' | 'card' | 'battle' | 'result' | 'unknown';

export interface Crop {
  /** What the crop shows, as told to Claude ("enemy screen 2: traits, HP and bag"). */
  label: string;
  role: 'enemy' | 'name' | 'card' | 'bag' | 'header' | 'power' | 'whole';
  png: Buffer;
  width: number;
  height: number;
}

export interface Shot {
  /** The screenshot's number in the submission (1-based, in the order sent). */
  n: number;
  kind: ShotKind;
  /** Enemy and card screens: is the name banner clear (no trait tooltip over it)? */
  nameVisible?: boolean;
  grid?: FoundGrid;
  crops: Crop[];
  /** Enemy and item screenshots: outline pixels per bag cell (see `outlineCounts`). */
  outline?: number[];
  /** Enemy and item screenshots: how white each spot of the bag is (see `bagWhiteness`). */
  white?: Uint8Array;
  /** Item screenshots, after `markTapped`: the tapped item's bag cells, like "B2". Empty when none was found. */
  tapped?: string[];
}

// ------------------------------------------------------------------ decoding

export function decodeImage(bytes: Uint8Array): RgbaImage {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) {
    const png = PNG.sync.read(Buffer.from(bytes));
    return { width: png.width, height: png.height, data: new Uint8ClampedArray(png.data.buffer, png.data.byteOffset, png.data.length) };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    const j = jpeg.decode(bytes, { useTArray: true, maxMemoryUsageInMB: 512 });
    return { width: j.width, height: j.height, data: new Uint8ClampedArray(j.data.buffer, j.data.byteOffset, j.data.length) };
  }
  throw new Error('Not a PNG or JPEG picture.');
}

export function encodePng(img: RgbaImage): Buffer {
  const png = new PNG({ width: img.width, height: img.height });
  png.data = Buffer.from(img.data.buffer, img.data.byteOffset, img.data.length);
  return PNG.sync.write(png);
}

// ------------------------------------------------------------------ regions

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A region in cells from the grid → a pixel box clipped to the picture. */
export function regionBox(img: RgbaImage, g: FoundGrid, r: Region): Box {
  const x0 = Math.max(0, Math.round(g.x + r.x[0] * g.pitch));
  const x1 = Math.min(img.width, Math.round(g.x + r.x[1] * g.pitch));
  const y0 = Math.max(0, Math.round(g.y + r.y[0] * g.pitch));
  const y1 = r.y[1] === 'bottom' ? img.height : Math.min(img.height, Math.round(g.y + r.y[1] * g.pitch));
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

/** Mean and spread of all colour values in a box. */
export function boxStats(img: RgbaImage, b: Box): { mean: number; std: number } {
  let n = 0;
  let sum = 0;
  let sq = 0;
  for (let y = b.y; y < b.y + b.h; y += 2) {
    for (let x = b.x; x < b.x + b.w; x += 2) {
      const i = (y * img.width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const v = img.data[i + c]!;
        sum += v;
        sq += v * v;
        n++;
      }
    }
  }
  if (!n) return { mean: 0, std: 0 };
  const mean = sum / n;
  return { mean, std: Math.sqrt(Math.max(0, sq / n - mean * mean)) };
}

// ------------------------------------------------------------------ sorting screens

const isEnemyGrid = (g: FoundGrid) => g.cols === 6 && g.rows === 5;

/** What a screenshot shows, from the bag grids on it. */
export function classify(img: RgbaImage, cfg: BotConfig): { kind: ShotKind; grid?: FoundGrid; nameVisible?: boolean } {
  const grids = findGrids(img).filter((g) => g.confidence >= 0.5 && g.pitch >= img.width / 20);
  if (!grids.length) return { kind: 'unknown' };
  const sorted = [...grids].sort((a, b) => a.y - b.y);
  const top = sorted[0]!;
  if (sorted.length >= 2 && isEnemyGrid(top)) return { kind: 'result', grid: top };
  const enemy = grids.find((g) => isEnemyGrid(g) && Math.abs(g.x + 3 * g.pitch - img.width / 2) < 0.8 * g.pitch);
  if (enemy) {
    const card = boxStats(img, regionBox(img, enemy, cfg.classify.card_region)).std >= cfg.classify.card_min_std;
    const nameVisible = boxStats(img, regionBox(img, enemy, cfg.classify.banner_region)).mean >= cfg.classify.banner_min_mean;
    return { kind: card ? 'card' : 'enemy', grid: enemy, nameVisible };
  }
  // Only the player's own bag: the shop screen (chapter header at the top).
  const player = [...grids].sort((a, b) => b.cols * b.rows - a.cols * a.rows)[0]!;
  return { kind: 'battle', grid: player };
}

function cut(img: RgbaImage, b: Box, label: string, role: Crop['role']): Crop {
  const c = crop(img, b.x, b.y, b.w, b.h);
  return { label, role, png: encodePng(c), width: c.width, height: c.height };
}

/** Half size (for screens the bot couldn't sort, so Claude can still look at them). */
function whole(img: RgbaImage, label: string): Crop {
  const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const c = scale < 1 ? resampleArea(img, 0, 0, img.width, img.height, w, h) : img;
  return { label, role: 'whole', png: encodePng(c), width: c.width, height: c.height };
}

/**
 * Per bag cell (row by row), how many pixels look like the white outline the game draws round a tapped item:
 * pure white and right next to the empty-cell colour. An item's own white parts (a Snowball, a ring's shine) also
 * count a little, which is why `markTapped` compares screenshots instead of trusting one alone.
 */
export function outlineCounts(img: RgbaImage, g: FoundGrid): number[] {
  const bag = cellColourMask(img);
  const { width: W, height: H, data } = img;
  const reach = Math.max(2, Math.round(g.pitch / 45)); // about half an art pixel
  const counts: number[] = [];
  for (let r = 0; r < g.rows; r++) {
    for (let c = 0; c < g.cols; c++) {
      let n = 0;
      const x0 = Math.max(0, Math.round(g.x + c * g.pitch)), x1 = Math.min(W, Math.round(g.x + (c + 1) * g.pitch));
      const y0 = Math.max(0, Math.round(g.y + r * g.pitch)), y1 = Math.min(H, Math.round(g.y + (r + 1) * g.pitch));
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * W + x) * 4;
          if (data[i]! < 235 || data[i + 1]! < 235 || data[i + 2]! < 235) continue;
          if ((x + reach < W && bag[y * W + x + reach]) || (x >= reach && bag[y * W + x - reach]) || (y + reach < H && bag[(y + reach) * W + x]) || (y >= reach && bag[(y - reach) * W + x])) n++;
        }
      }
      counts.push(n);
    }
  }
  return counts;
}

/** The bag is looked at on a fixed raster, whatever the phone's size: samples per cell, and a margin round the bag. */
const CELL = 32;
const EDGE = 8;

/** How white the bag is, spot by spot (the lowest colour value of the whitest pixel in each spot, so thin lines survive). */
export function bagWhiteness(img: RgbaImage, g: FoundGrid): Uint8Array {
  const w = g.cols * CELL + 2 * EDGE, h = g.rows * CELL + 2 * EDGE;
  const step = g.pitch / CELL;
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, Math.floor(g.y + (y - EDGE) * step)), y1 = Math.min(img.height, Math.ceil(g.y + (y + 1 - EDGE) * step));
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, Math.floor(g.x + (x - EDGE) * step)), x1 = Math.min(img.width, Math.ceil(g.x + (x + 1 - EDGE) * step));
      let best = 0;
      for (let py = y0; py < y1; py++) {
        for (let px = x0; px < x1; px++) {
          const i = (py * img.width + px) * 4;
          best = Math.max(best, Math.min(img.data[i]!, img.data[i + 1]!, img.data[i + 2]!));
        }
      }
      out[y * w + x] = best;
    }
  }
  return out;
}

/** What counts as the outline's white; the lower ones are for screenshots an app squeezed or blurred. */
const WHITES = [235, 210, 180, 155, 130];
/** The smallest part of a cell's middle (its rim left out: outlines spill over it) that makes an item cover the cell. */
const COVERS = 0.05;

/** The spots that can't be reached from the edge without crossing `wall`: the wall itself and all it encloses. */
function enclosed(wall: Uint8Array, w: number, h: number): Uint8Array {
  const inside = new Uint8Array(w * h).fill(1);
  const todo: number[] = [];
  const visit = (i: number) => {
    if (inside[i] && !wall[i]) {
      inside[i] = 0;
      todo.push(i);
    }
  };
  for (let x = 0; x < w; x++) visit(x), visit((h - 1) * w + x);
  for (let y = 0; y < h; y++) visit(y * w), visit(y * w + w - 1);
  while (todo.length) {
    const i = todo.pop()!;
    const x = i % w;
    if (x > 0) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (i >= w) visit(i - w);
    if (i < (h - 1) * w) visit(i + w);
  }
  return inside;
}

/**
 * The tapped item's exact cells, whatever its shape: the white outline that isn't on the other screenshots, filled
 * in like a mask. Empty when no closed outline is found: better no answer than half an item.
 */
export function outlinedCells(own: Uint8Array, others: readonly Uint8Array[], cols: number, rows: number): number[] {
  const w = cols * CELL + 2 * EDGE, h = rows * CELL + 2 * EDGE;
  for (const white of WHITES) {
    const line = own.map((v) => (v >= white ? 1 : 0));
    // Just as white on every other screenshot: part of an item (a Snowball, an axe's shiny edge), not the outline.
    const always = own.map((_, i) => (line[i] && others.every((o) => o[i]! >= white - 25) ? 1 : 0));
    const filled = enclosed(line, w, h);
    // One tap outlines one item: the connected piece (lines and what they enclose) with the most new white.
    const seen = new Uint8Array(w * h);
    let best: { fresh: number; spots: number[] } = { fresh: 0, spots: [] };
    for (let s = 0; s < w * h; s++) {
      if (!filled[s] || seen[s] || always[s]) continue;
      const spots = [s];
      seen[s] = 1;
      let fresh = 0;
      for (let k = 0; k < spots.length; k++) {
        const i = spots[k]!;
        if (line[i] && others.some((o) => o[i]! < white - 40)) fresh++;
        // An item's own white can close a gap in the line, but isn't followed further: it can be the next item's.
        if (always[i]) continue;
        const x = i % w, y = Math.floor(i / w);
        for (let ny = Math.max(0, y - 1); ny <= Math.min(h - 1, y + 1); ny++) {
          for (let nx = Math.max(0, x - 1); nx <= Math.min(w - 1, x + 1); nx++) {
            const n = ny * w + nx;
            if (filled[n] && !seen[n]) {
              seen[n] = 1;
              spots.push(n);
            }
          }
        }
      }
      if (fresh > best.fresh) best = { fresh, spots };
    }
    // An outline round even one cell is about 4 × 20 spots long.
    if (best.fresh < CELL) continue;
    const wall = new Uint8Array(w * h);
    for (const i of best.spots) wall[i] = 1;
    const item = enclosed(wall, w, h);
    // A line with gaps encloses next to nothing: try a softer white.
    let size = 0, lines = 0;
    for (let i = 0; i < item.length; i++) if (item[i]) size++, (lines += line[i]! && !always[i] ? 1 : 0);
    if (size - lines < size * 0.25) continue;
    const rim = 5;
    const inCell = new Array<number>(cols * rows).fill(0);
    for (let i = 0; i < item.length; i++) {
      const x = (i % w) - EDGE, y = Math.floor(i / w) - EDGE;
      if (!item[i] || x < 0 || y < 0 || x >= cols * CELL || y >= rows * CELL) continue;
      const cx = x % CELL, cy = y % CELL;
      if (cx >= rim && cx < CELL - rim && cy >= rim && cy < CELL - rim) inCell[Math.floor(y / CELL) * cols + Math.floor(x / CELL)]!++;
    }
    const cells = inCell.flatMap((n, i) => (n >= COVERS * (CELL - 2 * rim) ** 2 ? [i] : []));
    if (cells.length) return cells;
  }
  return [];
}

/** "B2": column letter A.., row number 1.. (the names Claude is told to use). */
export const cellName = (col: number, row: number) => `${String.fromCharCode(65 + col)}${row + 1}`;

const sameGrid = (a: FoundGrid, b: FoundGrid) =>
  a.cols === b.cols && a.rows === b.rows && Math.abs(a.pitch - b.pitch) <= a.pitch * 0.03 && Math.abs(a.x - b.x) <= a.pitch * 0.1 && Math.abs(a.y - b.y) <= a.pitch * 0.1;

/**
 * Finds the tapped item on each item screenshot and writes its cells into the crop label for Claude. The cells
 * are found by filling in the outline that isn't on the submission's other bag screenshots (the enemy bag and the other
 * items), where that item wasn't selected.
 */
export function markTapped(shots: Shot[]): void {
  const bags = shots.filter((s) => (s.kind === 'card' || s.kind === 'enemy') && s.grid && s.outline && s.white);
  for (const s of bags) {
    if (s.kind !== 'card') continue;
    const others = bags.filter((o) => o !== s && sameGrid(o.grid!, s.grid!));
    const own = s.outline!;
    let cells: number[];
    if (others.length) {
      cells = outlinedCells(s.white!, others.map((o) => o.white!), s.grid!.cols, s.grid!.rows);
    } else {
      // Nothing to compare with: trust only a cell that clearly stands out.
      const order = own.map((v, i) => [v, i] as const).sort((a, b) => b[0] - a[0]);
      cells = order[0] && order[0][0] >= s.grid!.pitch * 2 && order[0][0] >= 2 * (order[1]?.[0] ?? 0) ? [order[0][1]] : [];
    }
    s.tapped = cells.map((i) => cellName(i % s.grid!.cols, Math.floor(i / s.grid!.cols)));
    const card = s.crops.find((c) => c.role === 'card');
    if (card && s.tapped.length) card.label += ` (the tapped item, outlined in white in the bag, is at cell${s.tapped.length > 1 ? 's' : ''} ${s.tapped.join(', ')})`;
  }
}

/** Sort one screenshot and cut what Claude needs from it. */
export function prepareShot(img: RgbaImage, n: number, cfg: BotConfig): Shot {
  const { kind, grid, nameVisible } = classify(img, cfg);
  const k = cfg.crops;
  const crops: Crop[] = [];
  if (!grid || kind === 'unknown') crops.push(whole(img, `screenshot ${n}: a screen the bot couldn't sort`));
  else if (kind === 'enemy') {
    crops.push(cut(img, regionBox(img, grid, k.enemy), `screenshot ${n}: enemy screen (trait icons, HP badge, bag)`, 'enemy'));
    if (nameVisible) crops.push(cut(img, regionBox(img, grid, k.name), `screenshot ${n}: monster name banner`, 'name'));
  } else if (kind === 'card') {
    crops.push(cut(img, regionBox(img, grid, k.card), `screenshot ${n}: item card`, 'card'));
    crops.push(cut(img, regionBox(img, grid, { x: [-0.2, grid.cols + 0.2], y: [-0.2, grid.rows + 0.2] }), `screenshot ${n}: the bag while that item is tapped (white outline)`, 'bag'));
    if (nameVisible) crops.push(cut(img, regionBox(img, grid, k.name), `screenshot ${n}: monster name banner`, 'name'));
  } else if (kind === 'battle') {
    crops.push(cut(img, regionBox(img, grid, k.battle_header), `screenshot ${n}: chapter and wave header`, 'header'));
  } else if (kind === 'result') {
    crops.push(cut(img, regionBox(img, grid, k.result_header), `screenshot ${n}: chapter and wave header`, 'header'));
    crops.push(cut(img, regionBox(img, grid, k.result_power), `screenshot ${n}: names and combat power`, 'power'));
  }
  const bag = grid && (kind === 'card' || kind === 'enemy') ? { outline: outlineCounts(img, grid), white: bagWhiteness(img, grid) } : {};
  return { n, kind, grid, nameVisible, crops, ...bag };
}

/** The trait icons on an enemy screen, left to right (`count` of them, as Claude read them). */
export function traitIcons(img: RgbaImage, g: FoundGrid, cfg: BotConfig, count: number): Buffer[] {
  const t = cfg.crops.trait_icons;
  const out: Buffer[] = [];
  const size = Math.round(t.size * g.pitch);
  for (let i = 0; i < Math.min(count, t.max); i++) {
    const cx = g.x + (t.first[0] + i * t.step) * g.pitch;
    const cy = g.y + t.first[1] * g.pitch;
    out.push(encodePng(crop(img, Math.round(cx - size / 2), Math.round(cy - size / 2), size, size)));
  }
  return out;
}

/** Image tokens Claude bills for a picture (about one per 28 × 28 pixels). */
export const imageTokens = (w: number, h: number) => Math.ceil(w / 28) * Math.ceil(h / 28);
