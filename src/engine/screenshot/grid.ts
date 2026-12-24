/**
 * Find the bag in a screenshot, cropped to the bag or a whole game screen, at any size.
 *
 * The game's bag cells are 15 px purple squares (two shades, chequered) with a 1 px gap, in a
 * pixel-art layer of 16 px per cell that the game scales to the screen. Item sprites leave some of
 * each cell's purple showing, so:
 *   1. mark the pixels that have a bag-cell colour;
 *   2. take the biggest dense patch of them as the bag (ignores the rest of the game screen);
 *   3. read the cell size and position from the gaps (the purple count per column and per row
 *      dips once per cell).
 * The import window lets the player drag a box round the bag when this finds nothing.
 */
import type { Grid } from './match';
import type { RgbaImage } from './image';

/** Bag cell colours in the game's art (data/assets/07_UI/BackPackGrid/Bag). */
export const CELL_COLOURS: readonly (readonly [number, number, number])[] = [
  [55, 47, 86],
  [50, 40, 79],
];

type Rgb = readonly [number, number, number];

/**
 * This simulator's bag (and old versions of it): empty cells and rarity-coloured item tiles (the
 * rarity colour about 55% over the cell colour), with dark gaps. Items there are scaled to fit.
 */
export const SIM_CELL: Rgb = [42, 46, 58];
export const SIM_RARITY: Rgb[] = [
  [138, 146, 158], // common
  [63, 154, 70], // uncommon
  [47, 116, 208], // rare
  [142, 63, 176], // epic
  [217, 134, 26], // legendary
  [210, 59, 59], // mythic
  [19, 138, 138], // gear
];
export const SIM_COLOURS: readonly Rgb[] = [
  SIM_CELL,
  [35, 43, 59], // --cell
  ...SIM_RARITY.map((c) => c.map((v, i) => Math.round(SIM_CELL[i]! + 0.55 * (v - SIM_CELL[i]!))) as unknown as Rgb),
];

export interface GridSearch {
  /** Colours of empty cells (and item tiles) to look for. */
  palette: readonly Rgb[];
  /** How far (sum of the three channel differences) a pixel may be from a cell colour. */
  colourTolerance: number;
  /** The bag is never more cells than this across or down. */
  maxCols: number;
  maxRows: number;
}

export const DEFAULT_GRID_SEARCH: GridSearch = { palette: CELL_COLOURS, colourTolerance: 30, maxCols: 8, maxRows: 6 };

export interface FoundGrid extends Grid {
  /** 0–1: how clearly the cells showed up. */
  confidence: number;
  /** Which cells showed bag colour (row by row, cols wide): empty or partly covered cells. */
  seen: boolean[];
}

/** 1 where the pixel has a bag-cell colour. */
export function cellColourMask(img: RgbaImage, tolerance = DEFAULT_GRID_SEARCH.colourTolerance, palette: readonly Rgb[] = CELL_COLOURS): Uint8Array {
  const m = new Uint8Array(img.width * img.height);
  for (let i = 0, p = 0; p < m.length; p++, i += 4) {
    const r = img.data[i]!;
    const g = img.data[i + 1]!;
    const b = img.data[i + 2]!;
    for (const c of palette) {
      if (Math.abs(r - c[0]) + Math.abs(g - c[1]) + Math.abs(b - c[2]) <= tolerance) {
        m[p] = 1;
        break;
      }
    }
  }
  return m;
}

type Box = { x0: number; y0: number; x1: number; y1: number };

/** Bounding boxes of the connected patches of blocks that are mostly cell colour, biggest first. */
function patches(mask: Uint8Array, w: number, h: number): (Box & { count: number })[] {
  const block = Math.max(2, Math.round(Math.min(w, h) / 120));
  const bw = Math.ceil(w / block);
  const bh = Math.ceil(h / block);
  const dense = new Uint8Array(bw * bh);
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      let n = 0;
      let t = 0;
      for (let y = by * block; y < Math.min(h, (by + 1) * block); y++) {
        for (let x = bx * block; x < Math.min(w, (bx + 1) * block); x++) {
          n += mask[y * w + x]!;
          t++;
        }
      }
      dense[by * bw + bx] = n / t >= 0.25 ? 1 : 0;
    }
  }
  // Join blocks across small gaps (cell gaps, item sprites) by flooding with a 2-block reach.
  const label = new Int32Array(bw * bh).fill(-1);
  const found: (Box & { count: number })[] = [];
  const reach = 2;
  for (let start = 0; start < dense.length; start++) {
    if (!dense[start] || label[start]! >= 0) continue;
    const stack = [start];
    label[start] = start;
    let count = 0;
    let x0 = bw;
    let y0 = bh;
    let x1 = -1;
    let y1 = -1;
    while (stack.length) {
      const p = stack.pop()!;
      const px = p % bw;
      const py = (p - px) / bw;
      count++;
      x0 = Math.min(x0, px);
      y0 = Math.min(y0, py);
      x1 = Math.max(x1, px);
      y1 = Math.max(y1, py);
      for (let dy = -reach; dy <= reach; dy++) {
        for (let dx = -reach; dx <= reach; dx++) {
          const nx = px + dx;
          const ny = py + dy;
          if (nx < 0 || ny < 0 || nx >= bw || ny >= bh) continue;
          const q = ny * bw + nx;
          if (dense[q] && label[q]! < 0) {
            label[q] = start;
            stack.push(q);
          }
        }
      }
    }
    found.push({ count, x0: x0 * block, y0: y0 * block, x1: Math.min(w, (x1 + 1) * block), y1: Math.min(h, (y1 + 1) * block) });
  }
  return found.sort((a, b) => b.count - a.count);
}

/** Cell-colour count per column (axis 'x') or per row ('y') inside the box. */
function profile(mask: Uint8Array, w: number, box: { x0: number; y0: number; x1: number; y1: number }, axis: 'x' | 'y'): Float64Array {
  const len = axis === 'x' ? box.x1 - box.x0 : box.y1 - box.y0;
  const out = new Float64Array(len);
  for (let y = box.y0; y < box.y1; y++) {
    for (let x = box.x0; x < box.x1; x++) {
      if (mask[y * w + x]) out[axis === 'x' ? x - box.x0 : y - box.y0]! += 1;
    }
  }
  return out;
}

/**
 * The cell size and the position of the first gap along one axis: the period p and phase φ where
 * the profile is lowest at φ + k·p (gaps) compared with the cell middles φ + (k + ½)·p.
 */
function periodAndPhase(prof: Float64Array, pMin: number, pMax: number): { pitch: number; phase: number; contrast: number } {
  // The gap is 1/16 of a cell wide (plus blur): compare the lowest value near each gap line.
  const mins = new Map<number, Float64Array>();
  const minFiltered = (r: number) => {
    let m = mins.get(r);
    if (!m) {
      m = new Float64Array(prof.length);
      for (let i = 0; i < prof.length; i++) {
        let v = prof[i]!;
        for (let j = Math.max(0, i - r); j <= Math.min(prof.length - 1, i + r); j++) v = Math.min(v, prof[j]!);
        m[i] = v;
      }
      mins.set(r, m);
    }
    return m;
  };
  const at = (arr: Float64Array, pos: number) => {
    const i = Math.floor(pos);
    if (i < 0 || i >= arr.length - 1) return null;
    const f = pos - i;
    return arr[i]! * (1 - f) + arr[i + 1]! * f;
  };
  const score = (p: number, phase: number) => {
    const low = minFiltered(Math.max(1, Math.round(p / 32)));
    let gaps = 0;
    let mids = 0;
    let n = 0;
    for (let k = 0; phase + k * p < prof.length; k++) {
      const g = at(low, phase + k * p);
      const m = at(prof, phase + (k + 0.5) * p);
      if (g === null || m === null) continue;
      gaps += g;
      mids += m;
      n++;
    }
    if (n < 2) return -Infinity;
    return (mids - gaps) / (mids + 1e-9) + 0.01 * n; // an odd multiple of the cell size looks as good: prefer more, smaller cells
  };
  let best = { pitch: 0, phase: 0, contrast: -Infinity };
  const consider = (p: number, phase: number) => {
    const c = score(p, phase);
    if (c > best.contrast) best = { pitch: p, phase, contrast: c };
  };
  // Coarse: whole pixels. Then fine round the best.
  for (let p = Math.floor(pMin); p <= Math.ceil(pMax); p += 1) for (let phase = 0; phase < p; phase += 1) consider(p, phase);
  // Items covering several cells hide the gaps inside them, so the true cell can look like a
  // multiple: take a half or a third of the size when its gaps still show clearly.
  // Repeated, since a full bag (a sim draws an item's cells as one tile) can hide most gaps: 160 → 80 → 40.
  // The multiple found needn't be exact (126 for 3 × 40 + a little), so look round p / div too.
  for (let again = true; again && best.pitch; ) {
    again = false;
    for (const div of [3, 2]) {
      const centre = best.pitch / div;
      if (centre < pMin * 0.9) continue;
      let sub = { pitch: 0, phase: 0, contrast: -Infinity };
      for (let p = centre * 0.95; p <= centre * 1.05; p += 0.25) {
        for (let phase = 0; phase < p; phase += 0.5) {
          const c = score(p, phase);
          if (c > sub.contrast) sub = { pitch: p, phase, contrast: c };
        }
      }
      if (sub.contrast >= 0.6 * best.contrast) {
        // Keep the multiple's clarity: its gaps are this grid's gaps too.
        best = { ...sub, contrast: Math.max(sub.contrast, best.contrast) };
        again = true;
        break;
      }
    }
  }
  return best.pitch ? fitGaps(prof, best) : best;
}

/**
 * Sharpen the cell size and phase: find each gap's centre near where the coarse search put it
 * and fit a straight line through them (least squares).
 */
function fitGaps(prof: Float64Array, coarse: { pitch: number; phase: number; contrast: number }): { pitch: number; phase: number; contrast: number } {
  const { pitch: p, phase } = coarse;
  const ks: number[] = [];
  const pos: number[] = [];
  for (let k = -1; phase + k * p < prof.length + p / 4; k++) {
    const c = phase + k * p;
    const a = Math.max(0, Math.floor(c - p / 4));
    const b = Math.min(prof.length - 1, Math.ceil(c + p / 4));
    if (b - a < 3) continue;
    let lo = Infinity;
    let hi = 0;
    for (let i = a; i <= b; i++) {
      lo = Math.min(lo, prof[i]!);
      hi = Math.max(hi, prof[i]!);
    }
    if (hi <= 0 || lo > hi * 0.5) continue; // no clear gap here (edge of the bag, or covered)
    // Centre of the low run: weight each position by how deep it is.
    const cut = lo + (hi - lo) * 0.3;
    let sw = 0;
    let sx = 0;
    let run = 0;
    for (let i = a; i <= b; i++) {
      if (prof[i]! > cut) continue;
      const wgt = cut - prof[i]! + 1e-6;
      sw += wgt;
      sx += wgt * (i + 0.5);
      run++;
    }
    if (run > p / 10 + 2) continue; // a wide dip is the bag's edge, not a gap between cells
    if (a === 0 || b === prof.length - 1) continue; // gap window cut by the box edge: centre unreliable
    ks.push(k);
    pos.push(sx / sw);
  }
  if (ks.length < 3) return coarse;
  const n = ks.length;
  const mk = ks.reduce((s, v) => s + v, 0) / n;
  const mp = pos.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (ks[i]! - mk) * (pos[i]! - mp);
    den += (ks[i]! - mk) ** 2;
  }
  const pitch = num / den;
  if (!(pitch > p * 0.9 && pitch < p * 1.1)) return coarse;
  const ph = mp - pitch * mk;
  return { pitch, phase: ((ph % pitch) + pitch) % pitch, contrast: coarse.contrast };
}

/** Smallest cell size, in screen px, taken for a bag. */
const MIN_PITCH = 8;

/**
 * Every bag in the screenshot, top to bottom (a battle shows the enemy's and mine; the backpack
 * choice shows the current and the new one). Patches much smaller than the biggest are ignored.
 */
export function findGrids(img: RgbaImage, opts: Partial<GridSearch> = {}): FoundGrid[] {
  const o = { ...DEFAULT_GRID_SEARCH, ...opts };
  const mask = cellColourMask(img, o.colourTolerance, o.palette);
  const all = patches(mask, img.width, img.height);
  if (!all.length) return [];
  const out: FoundGrid[] = [];
  for (const p of all) {
    if (p.count < all[0]!.count * 0.25) break;
    let g = gridIn(img, mask, p, o, true);
    if (!(g && g.cols >= 4 && g.rows >= 4 && g.confidence >= 0.9)) {
      // Not clear enough alone: accept a less clear grid (small or blurry screenshot) when it also cuts the patch
      // into whole cells, two clues agreeing.
      const sized = fromPatchSize(img, mask, p, o);
      if (sized && sized.confidence >= 0.7) g = { ...sized, confidence: Math.max(0.9, sized.confidence) };
    }
    // A bag fills most of its patch: a tiny grid inside a long bar (a text box, a row of buttons) is a look-alike.
    const fills = (f: FoundGrid) => (f.cols * f.pitch) / (p.x1 - p.x0) >= 0.5 && (f.rows * f.pitch) / (p.y1 - p.y0) >= 0.5;
    // The smallest bag is 6 × 5; a cell under MIN_PITCH px is too small to read (and is usually a dither pattern).
    if (g && g.cols >= 4 && g.rows >= 4 && g.confidence >= 0.9 && g.pitch >= MIN_PITCH && fills(g)) out.push(g);
  }
  // Every bag on one screen is drawn at the same size: drop look-alikes (buttons, panels) that aren't.
  const main = out.reduce<FoundGrid | null>((a, b) => (!a || b.cols * b.rows > a.cols * a.rows ? b : a), null);
  return out.filter((g) => main && Math.abs(g.pitch / main.pitch - 1) <= 0.25).sort((a, b) => a.y - b.y || a.x - b.x);
}

/**
 * A nearly full bag hides most gaps (a sim draws all of an item's cells as one tile), so the cell size can come out
 * wrong. The patch itself is the bag, though: try the sizes that cut it into whole square cells (4–8 across, 4–6
 * down) and keep the clearest. Found with random sim builds read back (2026-12-12).
 */
function fromPatchSize(img: RgbaImage, mask: Uint8Array, p: Box, o: GridSearch): FoundGrid | null {
  const w = p.x1 - p.x0;
  const h = p.y1 - p.y0;
  let best: FoundGrid | null = null;
  for (let cols = 4; cols <= o.maxCols; cols++) {
    for (let rows = 4; rows <= o.maxRows; rows++) {
      // Sprites at the edge can trim the patch a little: the two sizes need only roughly agree.
      const a = w / cols;
      const b = h / rows;
      if (Math.abs(a - b) > 0.1 * Math.max(a, b)) continue;
      const g = gridIn(img, mask, p, o, true, (a + b) / 2);
      if (g && g.cols === cols && g.rows === rows && (!best || g.confidence > best.confidence)) best = g;
    }
  }
  return best;
}

/** The biggest bag, or the one inside the box the player drew. Null when none is found. */
export function findGrid(img: RgbaImage, opts: Partial<GridSearch> = {}, within?: { x: number; y: number; w: number; h: number }): FoundGrid | null {
  const o = { ...DEFAULT_GRID_SEARCH, ...opts };
  if (!within) {
    const all = findGrids(img, o);
    return all.length ? all.reduce((a, b) => (b.cols * b.rows * b.pitch > a.cols * a.rows * a.pitch ? b : a)) : null;
  }
  const mask = cellColourMask(img, o.colourTolerance, o.palette);
  const box = { x0: Math.max(0, Math.round(within.x)), y0: Math.max(0, Math.round(within.y)), x1: Math.min(img.width, Math.round(within.x + within.w)), y1: Math.min(img.height, Math.round(within.y + within.h)) };
  return gridIn(img, mask, box, o, false);
}

function gridIn(img: RgbaImage, mask: Uint8Array, patch: Box, o: GridSearch, pad: boolean, sizeHint?: number): FoundGrid | null {
  let box = patch;
  if (box.x1 - box.x0 < 8 || box.y1 - box.y0 < 8) return null;
  // Pad a found patch a little: its edge blocks may have cut cells.
  const padX = Math.round((box.x1 - box.x0) * 0.05);
  const padY = Math.round((box.y1 - box.y0) * 0.05);
  if (pad) box = { x0: Math.max(0, box.x0 - padX), y0: Math.max(0, box.y0 - padY), x1: Math.min(img.width, box.x1 + padX), y1: Math.min(img.height, box.y1 + padY) };
  const px = profile(mask, img.width, box, 'x');
  const py = profile(mask, img.width, box, 'y');
  const bw = box.x1 - box.x0;
  const bh = box.y1 - box.y0;
  // Cells are square: try pitches that give 2…maxCols cells across (and fit down), score both axes together.
  const pMin = sizeHint ? sizeHint * 0.93 : Math.max(4, Math.min(bw / (o.maxCols + 1.5), bh / (o.maxRows + 1.5)));
  const pMax = sizeHint ? sizeHint * 1.07 : Math.max(pMin, Math.min(bw, bh) / 1.5);
  const ax = periodAndPhase(px, pMin, pMax);
  if (ax.pitch === 0) return null;
  const ay = periodAndPhase(py, ax.pitch * 0.97, ax.pitch * 1.03);
  const pitch = ay.pitch ? (ax.pitch + ay.pitch) / 2 : ax.pitch;
  // Gap lines sit at φ + k·p; a cell starts half a gap after one. Keep the columns and rows with purple.
  const gapHalf = pitch / 32;
  const span = (prof: Float64Array, phase: number, max: number) => {
    const firstStart = phase + gapHalf;
    const kMin = -Math.floor(firstStart / pitch);
    const counts: { k: number; v: number }[] = [];
    for (let k = kMin; firstStart + k * pitch < prof.length; k++) {
      let v = 0;
      for (let i = Math.max(0, Math.floor(firstStart + k * pitch)); i < Math.min(prof.length, Math.floor(firstStart + (k + 1) * pitch - 2 * gapHalf)); i++) v += prof[i]!;
      counts.push({ k, v });
    }
    const top = Math.max(...counts.map((c) => c.v), 1);
    const used = counts.filter((c) => c.v >= top * 0.15);
    if (!used.length) return null;
    let k0 = used[0]!.k;
    let k1 = used[used.length - 1]!.k;
    while (k1 - k0 + 1 > max) {
      // Too many: drop the weaker end.
      const v0 = counts.find((c) => c.k === k0)!.v;
      const v1 = counts.find((c) => c.k === k1)!.v;
      if (v0 < v1) k0++;
      else k1--;
    }
    return { start: firstStart + k0 * pitch, n: k1 - k0 + 1 };
  };
  const sx = span(px, ax.phase, o.maxCols);
  const sy = span(py, ay.pitch ? ay.phase : ax.phase, o.maxRows);
  if (!sx || !sy) return null;
  const grid: Grid = { x: box.x0 + sx.start, y: box.y0 + sy.start, pitch, cols: sx.n, rows: sy.n };
  return { ...grid, confidence: Math.max(0, Math.min(1, (ax.contrast + (ay.pitch ? ay.contrast : ax.contrast)) / 2)), seen: seenCells(mask, img.width, grid) };
}

/** Which cells of the grid show a fair amount of bag colour. */
export function seenCells(mask: Uint8Array, w: number, g: Grid): boolean[] {
  const out: boolean[] = [];
  const h = mask.length / w;
  for (let r = 0; r < g.rows; r++) {
    for (let c = 0; c < g.cols; c++) {
      let n = 0;
      let t = 0;
      for (let y = Math.round(g.y + r * g.pitch + g.pitch * 0.1); y < g.y + (r + 1) * g.pitch - g.pitch * 0.1; y++) {
        for (let x = Math.round(g.x + c * g.pitch + g.pitch * 0.1); x < g.x + (c + 1) * g.pitch - g.pitch * 0.1; x++) {
          if (x < 0 || y < 0 || x >= w || y >= h) continue;
          n += mask[y * w + x]!;
          t++;
        }
      }
      out.push(t > 0 && n / t >= 0.08);
    }
  }
  return out;
}
