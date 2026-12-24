/**
 * Recognise the items in a bag whose grid is known (where the cells are in the screenshot).
 *
 * The game draws pixel art: an item's sprite has SPRITE_PX_PER_CELL pixels per bag cell and is
 * centred on the cells it covers. So the bag is resampled to a fixed number of pixels per cell
 * (whatever the screenshot's size), and every item is tried in every turn at every cell, comparing
 * only the sprite's opaque pixels (backgrounds, rarity tints and frames don't get in the way).
 * Placements are then picked greedily by evidence (how many pixels agree, minus how many don't),
 * so a big item that matches beats a small one that happens to look like part of it.
 */
import { type Cell, type Footprint, ROTATIONS, type Rotation, cellKey, orient } from '../bag';
import { CELL_COLOURS, SIM_COLOURS, cellColourMask } from './grid';
import { type RgbaImage, halve, resampleArea, rotateImage } from './image';
import { beginReading, endReading, wasmCompare } from './wasm';

/** Sprite pixels per bag cell in the game's art (item sprites are 16·n − 1 px for n cells). */
export const SPRITE_PX_PER_CELL = 16;

/** Where the bag's cells are in a screenshot. */
export interface Grid {
  /** Top-left corner of cell (0, 0), in screenshot px (fractions allowed). */
  x: number;
  y: number;
  /** Width and height of one cell, in screenshot px. */
  pitch: number;
  cols: number;
  rows: number;
}

/** An item the screenshot may hold: its shape and its unturned sprite. */
export interface CatalogItem {
  id: string;
  footprint: Footprint;
  sprite: RgbaImage;
  /** The game's own drawing of the item turned (already turned), where it isn't the sprite rotated (potions). */
  turned?: Partial<Record<Rotation, RgbaImage>>;
}

export interface Recognized {
  itemId: string;
  /** Placement origin (top-left of the turned shape's box), in bag cells. */
  x: number;
  y: number;
  rotation: Rotation;
  /** Cells it covers. */
  cells: Cell[];
  /** 0–1: how alike the sprite and the screenshot are where the sprite is drawn. */
  score: number;
  /** False when it's a weak match or another item fits the spot almost as well. */
  confident: boolean;
  /** The best other item for (part of) the same spot, if any. */
  runnerUp?: { itemId: string; score: number };
}

/** How items are drawn in the screenshot: like the game, or scaled to fit their cells like this simulator. */
export type SpriteScale = 'game' | 'fit';
/** Share of the footprint box a sprite fills in this simulator (BagGrid SPRITE_FILL). */
export const SIM_FILL = 0.9;

export interface MatchOptions {
  spriteScale: SpriteScale;
  /** Below this score a spot is left empty. */
  minScore: number;
  /** At or above this score (and with a clear lead) a match is confident. */
  confidentScore: number;
  /** A runner-up within this much of the score makes the match unsure. */
  margin: number;
}

export const DEFAULT_MATCH: MatchOptions = { spriteScale: 'game', minScore: 0.6, confidentScore: 0.7, margin: 0.05 };

/** Pixels per cell for the fine pass and the coarse first pass. */
const FINE = 16;
const COARSE = 8;

interface Template {
  itemId: string;
  rotation: Rotation;
  cells: Cell[];
  w: number;
  h: number;
  /** Opaque pixels: x, y and r, g, b, five numbers each. */
  px: Float32Array;
  n: number;
  /** Just outside the sprite but inside its own cells (x, y pairs): there the cell should show. */
  rim: Int16Array;
}

/**
 * The sprite turned and centred in its shape's box at `res` px per cell; only opaque pixels kept.
 * 'game': drawn at 16 sprite px per cell, on whole art pixels. 'fit': scaled to fill `fill` of the
 * unturned box, then turned (how this simulator and similar sites draw items).
 */
/** Templates made so far, by sprite (they never change, so a second screenshot reuses them). */
const templateCache = new WeakMap<RgbaImage, Map<string, Template>>();

function buildTemplate(item: CatalogItem, rotation: Rotation, res: number, how: SpriteScale = 'game', fill = SIM_FILL, shift: readonly [number, number] = [0, 0]): Template {
  let cache = templateCache.get(item.sprite);
  if (!cache) templateCache.set(item.sprite, (cache = new Map()));
  const key = `${item.id}|${item.turned?.[rotation] ? 'drawn' : 'turned'}|${rotation}|${res}|${how}|${fill}|${shift[0]},${shift[1]}`;
  let t = cache.get(key);
  if (!t) cache.set(key, (t = makeTemplate(item, rotation, res, how, fill, shift)));
  return t;
}

function makeTemplate(item: CatalogItem, rotation: Rotation, res: number, how: SpriteScale, fill: number, shift: readonly [number, number]): Template {
  const fp = orient(item.footprint, rotation);
  const w = Math.max(...fp.cells.map((c) => c.x)) + 1;
  const h = Math.max(...fp.cells.map((c) => c.y)) + 1;
  // The game draws its own turned picture for some items (potions); a variant without `turned` is the plain rotation.
  const drawn = item.turned?.[rotation];
  const turned = drawn ?? rotateImage(item.sprite, rotation / 90);
  // Sprite px per art px (art: 16 per cell).
  let k = 1;
  if (how === 'fit') {
    const uw = rotation % 180 ? h : w;
    const uh = rotation % 180 ? w : h;
    k = fill * Math.min((uw * SPRITE_PX_PER_CELL) / item.sprite.width, (uh * SPRITE_PX_PER_CELL) / item.sprite.height);
  }
  // The box in sprite px, the sprite centred in it (whole pixels in game mode: half a pixel would blur every edge).
  const boxW = (w * SPRITE_PX_PER_CELL) / k;
  const boxH = (h * SPRITE_PX_PER_CELL) / k;
  const offX = how === 'game' ? Math.floor((boxW - turned.width) / 2) : (boxW - turned.width) / 2;
  const offY = how === 'game' ? Math.floor((boxH - turned.height) / 2) : (boxH - turned.height) / 2;
  // shift: the sprite moved by part of a board pixel (fit look: its art pixels don't line up with the board's).
  const img = resampleArea(turned, -offX - (shift[0] * boxW) / (w * res), -offY - (shift[1] * boxH) / (h * res), boxW, boxH, w * res, h * res);
  const all: number[] = [];
  const distinct: number[] = [];
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const i = (y * img.width + x) * 4;
      if (img.data[i + 3]! < 230) continue;
      const r = img.data[i]!;
      const g = img.data[i + 1]!;
      const b = img.data[i + 2]!;
      all.push(x, y, r, g, b);
      // Pixels that look like an empty cell prove nothing: only the others are compared.
      if ((how === 'game' ? CELL_COLOURS : SIM_COLOURS.slice(0, 2)).every((c) => Math.abs(r - c[0]) + Math.abs(g - c[1]) + Math.abs(b - c[2]) > 60)) distinct.push(x, y, r, g, b);
    }
  }
  const vals = distinct.length >= Math.max(8, all.length * 0.25) ? distinct : all;
  // The rim: see-through pixels within 2 px of the sprite, in its own cells, away from the cell edges.
  const own = new Set(fp.cells.map((c) => `${c.x},${c.y}`));
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < img.width && y < img.height && img.data[(y * img.width + x) * 4 + 3]! >= 64;
  const r = Math.max(1, Math.round(res / 8));
  const edge = Math.max(1, Math.round(res / 16));
  const rim: number[] = [];
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (solid(x, y) || !own.has(`${Math.floor(x / res)},${Math.floor(y / res)}`)) continue;
      const cx = x % res;
      const cy = y % res;
      if (cx < edge || cy < edge || cx >= res - edge || cy >= res - edge) continue; // gaps and corner dots
      let near = false;
      for (let dy = -r; dy <= r && !near; dy++) for (let dx = -r; dx <= r && !near; dx++) near = solid(x + dx, y + dy);
      if (near) rim.push(x, y);
    }
  }
  return { itemId: item.id, rotation, cells: fp.cells, w, h, px: Float32Array.from(vals), n: vals.length / 5, rim: Int16Array.from(rim) };
}

/** A pixel this far apart (0–1, mean channel difference) counts as not matching at all. */
const MISMATCH = 0.2;
/** A pixel scoring above this counts for a placement, below it against: a big item that fits only so-so mustn't beat two small ones that fit well. */
const EVIDENCE_BASE = 0.6;

/**
 * In battle the game darkens items while they cool down (game look only) (each colour multiplied by about 0.4
 * over part of the sprite). So a pixel may be the sprite's colour times anything from FADE_MIN to 1.
 */
const FADE_MIN = 0.3;
/**
 * Gear in the pre-battle setup is drawn faded with the cell showing through: about 0.4 × the
 * sprite + 0.3 × the cell colour. A battle cooldown is darkening alone (0 × the cell).
 */
const SHOW_THROUGH = [0, 0.3];
/** A greyed pixel: its channels at most this far apart; brightness kept within FADE_MIN…GREY_MAX; a small cost. */
const GREY_SPREAD = 24;
const GREY_MAX = 1.3;
const GREY_COST = 0.12;
/** Darkening costs a little, so a full-strength match always wins. */
const FADE_COST = 0.15;

/** Only pixels this close to a cell colour count as empty cell (faded gear can come close to it). */
const BG_TOLERANCE = 15;
/** Brighter than this in no channel: near-black. */
const DARK = 40;
/** All three channels above this: a sparkle. */
const SPARKLE = 225;
/** A pixel this bright and this much brighter than the sprite there: a sparkle or its glow (sprites only ever get darker). */
const SPARKLE_LUM = 170;
const SPARKLE_OVER = 90;
type Rgb = readonly [number, number, number];
const palettes = new WeakMap<RgbaImage, Rgb[]>();
/** This bag's own empty-cell colours (screens and phones shift them a little), else the game's. */
const paletteOf = (board: RgbaImage): readonly Rgb[] => palettes.get(board) ?? CELL_COLOURS;

/**
 * Measure the two chequered cell colours from each cell's inner corners, which sprites seldom
 * cover (the median, so items that do don't count).
 */
function measureCells(board: RgbaImage, cols: number, rows: number, res: number): Rgb[] {
  const sets: number[][][] = [[[], [], []], [[], [], []]];
  const at = [2, res - 3];
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      for (const ax of at) {
        for (const ay of at) {
          const i = ((cy * res + ay) * board.width + cx * res + ax) * 4;
          for (let c = 0; c < 3; c++) sets[(cx + cy) % 2]![c]!.push(board.data[i + c]!);
        }
      }
    }
  }
  const median = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1] ?? 0;
  return sets.map((s) => [median(s[0]!), median(s[1]!), median(s[2]!)] as const);
}

/** Cells (row by row) whose four inner corners all show a sim's plain empty-cell colour. */
function plainCells(board: RgbaImage, cols: number, rows: number, res: number): boolean[] {
  const empty = SIM_COLOURS.slice(0, 2);
  const at = [2, res - 3];
  const out: boolean[] = [];
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      let all = true;
      for (const ax of at) {
        for (const ay of at) {
          const i = ((cy * res + ay) * board.width + cx * res + ax) * 4;
          const d = board.data;
          if (!empty.some((c) => Math.abs(d[i]! - c[0]) + Math.abs(d[i + 1]! - c[1]) + Math.abs(d[i + 2]! - c[2]) <= 20)) all = false;
        }
      }
      out.push(all);
    }
  }
  return out;
}

const cellMasks = new WeakMap<RgbaImage, Uint8Array>();
/** Which board pixels have a bag-cell colour (cached per board). */
function cellMaskOf(board: RgbaImage): Uint8Array {
  let m = cellMasks.get(board);
  if (!m) {
    m = cellColourMask(board, BG_TOLERANCE, paletteOf(board));
    // Near-black (gaps, cells the bag doesn't have) isn't a faded sprite either.
    for (let p = 0, i = 0; p < m.length; p++, i += 4) if (Math.max(board.data[i]!, board.data[i + 1]!, board.data[i + 2]!) < DARK) m[p] = 1;
    cellMasks.set(board, m);
  }
  return m;
}

/** A rim that's all ink takes this share off the score. */
const RIM_WEIGHT = 0.35;
const looseMasks = new WeakMap<RgbaImage, Uint8Array>();
/** Board pixels that could be empty cell: near a cell colour, dark (gaps, shadows) or a sparkle. */
function looseMaskOf(board: RgbaImage): Uint8Array {
  let m = looseMasks.get(board);
  if (!m) {
    m = cellColourMask(board, 40, paletteOf(board));
    for (let p = 0, i = 0; p < m.length; p++, i += 4) {
      const mx = Math.max(board.data[i]!, board.data[i + 1]!, board.data[i + 2]!);
      if (mx < DARK + 5 || Math.min(board.data[i]!, board.data[i + 1]!, board.data[i + 2]!) > SPARKLE) m[p] = 1;
    }
    looseMasks.set(board, m);
  }
  return m;
}

/**
 * Mean similarity (0–1) and evidence (similar pixels minus dissimilar ones) of a template at board px (ox, oy).
 * `need`: the caller only uses the result if the score is above it, so the WebAssembly copy may stop early and
 * return -Infinity when it can't get there (the TypeScript loop always finishes; both lead to the same reading).
 */
function compare(board: RgbaImage, t: Template, ox: number, oy: number, fade: boolean, need = -Infinity): { score: number; evidence: number } {
  const { width, height, data } = board;
  const bgMask = cellMaskOf(board);
  const pal = paletteOf(board);
  const cellBg: Rgb = [(pal[0]![0] + pal[1]![0]) / 2, (pal[0]![1] + pal[1]![1]) / 2, (pal[0]![2] + pal[1]![2]) / 2];
  // The Rust/WebAssembly copy of this loop when it's loaded (the same numbers, faster).
  const fast = wasmCompare(board, bgMask, fade && t.rim.length ? looseMaskOf(board) : bgMask, cellBg, t, ox, oy, fade, need);
  if (fast) return fast;
  let sum = 0;
  let skipped = 0;
  for (let k = 0; k < t.px.length; k += 5) {
    const x = ox + t.px[k]!;
    const y = oy + t.px[k + 1]!;
    if (x < 0 || y < 0 || x >= width || y >= height) continue;
    const i = (y * width + x) * 4;
    const tr = t.px[k + 2]!;
    const tg = t.px[k + 3]!;
    const tb = t.px[k + 4]!;
    const br = data[i]!;
    const bg = data[i + 1]!;
    const bb = data[i + 2]!;
    // Sparkles (stars on legendary+ gear, effects) cover a few pixels: leave them out.
    const bLum = 0.299 * br + 0.587 * bg + 0.114 * bb;
    if (bLum > SPARKLE_LUM && bLum > 0.299 * tr + 0.587 * tg + 0.114 * tb + SPARKLE_OVER) {
      skipped++;
      continue;
    }
    const tt = tr * tr + tg * tg + tb * tb;
    let sim = 1 - (Math.abs(br - tr) + Math.abs(bg - tg) + Math.abs(bb - tb)) / 765 / MISMATCH;
    // An empty-cell pixel is never a faded sprite pixel (else every dark sprite would match empty cells).
    if (fade && tt > 0 && !bgMask[i >> 2]) {
      for (const k of SHOW_THROUGH) {
        // What's left after the cell showing through, as a share of the sprite's colour.
        const rr = br - k * cellBg[0];
        const rg = bg - k * cellBg[1];
        const rb = bb - k * cellBg[2];
        const a = Math.min(1, Math.max(FADE_MIN, (rr * tr + rg * tg + rb * tb) / tt));
        // Differences are measured relative to the faded brightness, so a dark pixel isn't judged more leniently.
        const d = (Math.abs(rr - a * tr) + Math.abs(rg - a * tg) + Math.abs(rb - a * tb)) / (765 * Math.max(0.5, a));
        sim = Math.max(sim, 1 - d / MISMATCH - (1 - a) * FADE_COST);
      }
    }
    // Greyed out (gear in the pre-battle setup, sealed items): a grey pixel may be the sprite's
    // brightness alone, dimmed or brightened a little.
    if (fade && !bgMask[i >> 2] && Math.max(br, bg, bb) - Math.min(br, bg, bb) <= GREY_SPREAD) {
      const lum = 0.299 * tr + 0.587 * tg + 0.114 * tb;
      if (lum > 0) {
        const g = Math.min(GREY_MAX, Math.max(FADE_MIN, (br + bg + bb) / 3 / lum));
        const dg = (Math.abs(br - g * lum) + Math.abs(bg - g * lum) + Math.abs(bb - g * lum)) / (765 * Math.max(0.5, g));
        sim = Math.max(sim, 1 - dg / MISMATCH - GREY_COST);
      }
    }
    sum += Math.max(0, sim);
  }
  let n = t.n - Math.min(skipped, t.n * 0.3); // at most 30% sparkle, else it's just a white spot
  // Game look: right round the sprite the empty cell must show. A smaller sprite inside a bigger
  // drawn one fails here (a staff inside a flame, a branch over two rings).
  if (fade && t.rim.length) {
    const loose = looseMaskOf(board);
    let bad = 0;
    let all = 0;
    for (let k = 0; k < t.rim.length; k += 2) {
      const x = ox + t.rim[k]!;
      const y = oy + t.rim[k + 1]!;
      if (x < 0 || y < 0 || x >= width || y >= height) continue;
      all++;
      if (!loose[y * width + x]) bad++;
    }
    // Only ever a penalty: an empty cell has a perfect rim too.
    if (all) sum *= 1 - RIM_WEIGHT * (bad / all);
  }
  return { score: n > 0 ? sum / n : 0, evidence: sum - n * EVIDENCE_BASE };
}

/** A possible item at a spot (cells relative to x, y): plain data, so workers can send it back. */
export interface FoundMatch {
  itemId: string;
  rotation: Rotation;
  cells: Cell[];
  x: number;
  y: number;
  score: number;
  evidence: number;
}

/** The bag resampled to `res` px per cell. */
export function boardOf(img: RgbaImage, grid: Grid, res = FINE): RgbaImage {
  return resampleArea(img, grid.x, grid.y, grid.cols * grid.pitch, grid.rows * grid.pitch, grid.cols * res, grid.rows * res);
}

/**
 * Fine-pass sprite shifts, in board pixels. In the game look art pixels sit on the cell grid; in the fit look
 * (sims) a sprite is scaled by any amount and its pixels fall anywhere, so half-pixel shifts are tried too
 * (found with random sim builds read back: without them most sharp sprites scored under 0.6).
 */
const SUB_SHIFTS: Record<SpriteScale, readonly (readonly [number, number])[]> = {
  game: [[0, 0]],
  fit: [0, 0.25, 0.5, 0.75].flatMap((y) => [0, 0.25, 0.5, 0.75].map((x) => [x, y] as const)),
};

/** Read every item in the bag. Spots that match nothing well are left out. */
export function recognizeItems(img: RgbaImage, grid: Grid, catalog: readonly CatalogItem[], opts: Partial<MatchOptions> = {}): Recognized[] {
  return pickMatches(collectMatches(img, grid, catalog, opts), opts);
}

/** How many sprite variants a reading tries (items drawn their own way when turned count twice): split these between workers. */
export const variantCount = (catalog: readonly CatalogItem[]) => variantsOf(catalog).length;

/** Every possible item from variants `from` … `to − 1` (a worker's share); pickMatches joins the shares. */
export function collectMatches(
  img: RgbaImage,
  grid: Grid,
  catalog: readonly CatalogItem[],
  opts: Partial<MatchOptions> = {},
  from = 0,
  to = Infinity,
  onProgress?: (done: number) => void,
): FoundMatch[] {
  const steps = reading(img, grid, catalog, opts, from, to);
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
    onProgress?.(r.value);
  }
}

/** The reading from every share's matches, given in variant order (the order one reading finds them). */
export function pickMatches(found: FoundMatch[], opts: Partial<MatchOptions> = {}): Recognized[] {
  return pick([...found], { ...DEFAULT_MATCH, ...opts });
}

const variantsOf = (catalog: readonly CatalogItem[]) => catalog.flatMap((it) => (it.turned ? [it, { ...it, turned: undefined }] : [it]));

/**
 * The same, a little at a time so the page can show progress (user, 2026-12-12: "a thinking progress bar"):
 * `onProgress` gets 0–1 as it goes.
 */
export async function recognizeItemsAsync(
  img: RgbaImage,
  grid: Grid,
  catalog: readonly CatalogItem[],
  opts: Partial<MatchOptions> = {},
  onProgress?: (done: number) => void,
): Promise<Recognized[]> {
  const steps = reading(img, grid, catalog, opts);
  let last = Date.now();
  for (;;) {
    const r = steps.next();
    if (r.done) {
      onProgress?.(1);
      return pick(r.value, { ...DEFAULT_MATCH, ...opts });
    }
    // Hand the page a moment every ~50 ms to draw.
    if (Date.now() - last > 50) {
      onProgress?.(r.value);
      await new Promise((res) => setTimeout(res, 0));
      last = Date.now();
    }
  }
}

/** The reading itself: yields how much is done (0–1) after each item, returns what it found. */
function* reading(img: RgbaImage, grid: Grid, catalog: readonly CatalogItem[], opts: Partial<MatchOptions>, from = 0, to = Infinity): Generator<number, FoundMatch[]> {
  beginReading();
  try {
    return yield* readingSteps(img, grid, catalog, opts, from, to);
  } finally {
    endReading();
  }
}

function* readingSteps(img: RgbaImage, grid: Grid, catalog: readonly CatalogItem[], opts: Partial<MatchOptions>, from: number, to: number): Generator<number, FoundMatch[]> {
  const o = { ...DEFAULT_MATCH, ...opts };
  const fine = boardOf(img, grid, FINE);
  const coarse = halve(fine);
  if (o.spriteScale === 'game') {
    // Use this bag's measured cell colours when they're close to the game's (else something covers the corners).
    const measured = measureCells(fine, grid.cols, grid.rows, FINE);
    const near = measured.every((m) => CELL_COLOURS.some((c) => Math.abs(m[0] - c[0]) + Math.abs(m[1] - c[1]) + Math.abs(m[2] - c[2]) <= 45));
    if (near) {
      palettes.set(fine, measured);
      palettes.set(coarse, measured);
    }
  }
  // Fit look (sims): every item's cells are drawn as a coloured tile, so a cell whose inner corners all show the plain
  // empty-cell colour holds no item (random sim builds read back: dark sprites matched empty cells in small shots).
  const plain = o.spriteScale === 'fit' ? plainCells(fine, grid.cols, grid.rows, FINE) : null;
  const found: FoundMatch[] = [];
  // Items the game draws its own way when turned are tried both ways: the game's drawing (liquid falls down) and the
  // sprite simply rotated, as older sims and other sites draw it (user, 2026-12-12).
  const variants = variantsOf(catalog);
  const end = Math.min(to, variants.length);
  for (let vi = Math.max(0, from); vi < end; vi++) {
    const item = variants[vi]!;
    yield (vi - from) / Math.max(1, end - from);
    if (item.footprint.cells.length === 0 || item.sprite.width === 0) continue;
    for (const rotation of ROTATIONS) {
      if (item.turned && !item.turned[rotation]) continue; // the plain variant covers this turn
      const tc = buildTemplate(item, rotation, COARSE, o.spriteScale);
      if (tc.n === 0) continue;
      let tf: Template[] | null = null;
      for (let cy = 0; cy + tc.h <= grid.rows; cy++) {
        for (let cx = 0; cx + tc.w <= grid.cols; cx++) {
          if (plain && tc.cells.some((c) => plain[(cy + c.y) * grid.cols + cx + c.x])) continue;
          // Coarse pass: a pixel either way.
          let best = { score: -1, dx: 0, dy: 0 };
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              // Only a score above the best so far (and above the bar below) can change what happens next.
              const r = compare(coarse, tc, cx * COARSE + dx, cy * COARSE + dy, o.spriteScale === 'game', Math.max(best.score, o.minScore - 0.4));
              if (r.score > best.score) best = { score: r.score, dx, dy };
            }
          }
          if (best.score < o.minScore - 0.4) continue; // thin sprites blur at half size: be lenient here
          // Fine pass around the coarse offset.
          tf ??= SUB_SHIFTS[o.spriteScale].map((sh) => buildTemplate(item, rotation, FINE, o.spriteScale, SIM_FILL, sh));
          // Whole pixels round the coarse offset with the unshifted sprite; then (fit look) half pixels round the best,
          // then quarter pixels round that. A position p (board px) is the template shifted by p − ⌊p⌋ at ⌊p⌋.
          let fineBest = { score: -1, evidence: -Infinity };
          let at = { x: 0, y: 0 };
          const fadeOk = o.spriteScale === 'game';
          // Fit look: two pixels either way, since a JPEG or a crop can leave the found grid a pixel or two off and the
          // half-size pass can then pick the wrong side.
          const reach = o.spriteScale === 'fit' ? 2 : 1;
          for (let dy = best.dy * 2 - reach; dy <= best.dy * 2 + reach; dy++) {
            for (let dx = best.dx * 2 - reach; dx <= best.dx * 2 + reach; dx++) {
              const r = compare(fine, tf[0]!, cx * FINE + dx, cy * FINE + dy, fadeOk, fineBest.score);
              if (r.score > fineBest.score) {
                fineBest = r;
                at = { x: dx, y: dy };
              }
            }
          }
          if (tf.length > 1) {
            const tryAt = (px: number, py: number) => {
              const ix = Math.floor(px);
              const iy = Math.floor(py);
              const k = Math.round((py - iy) * 4) * 4 + Math.round((px - ix) * 4);
              return compare(fine, tf![k]!, cx * FINE + ix, cy * FINE + iy, fadeOk, fineBest.score);
            };
            for (const step of [0.5, 0.25]) {
              const from = at;
              for (const fy of [-step, 0, step]) {
                for (const fx of [-step, 0, step]) {
                  if (!fx && !fy) continue;
                  const r = tryAt(from.x + fx, from.y + fy);
                  if (r.score > fineBest.score) {
                    fineBest = r;
                    at = { x: from.x + fx, y: from.y + fy };
                  }
                }
              }
            }
          }
          if (fineBest.score < o.minScore - 0.1) continue;
          found.push({ itemId: item.id, rotation, cells: tf[0]!.cells, x: cx, y: cy, score: fineBest.score, evidence: fineBest.evidence });
        }
      }
    }
  }
  return found;
}

/** Greedy: strongest evidence first, no shared cells. */
function pick(found: FoundMatch[], o: MatchOptions): Recognized[] {
  found.sort((a, b) => b.evidence - a.evidence || b.score - a.score);
  const taken = new Set<string>();
  const out: Recognized[] = [];
  const cellsOf = (c: FoundMatch) => c.cells.map((k) => ({ x: k.x + c.x, y: k.y + c.y }));
  for (const c of found) {
    if (c.score < o.minScore || c.evidence <= 0) continue;
    const cells = cellsOf(c);
    if (cells.some((k) => taken.has(cellKey(k)))) continue;
    cells.forEach((k) => taken.add(cellKey(k)));
    const keys = new Set(cells.map(cellKey));
    // Best other item that would sit on any of these cells.
    let runner: FoundMatch | undefined;
    for (const other of found) {
      if (other.itemId === c.itemId) continue;
      if (!cellsOf(other).some((k) => keys.has(cellKey(k)))) continue;
      if (!runner || other.score > runner.score) runner = other;
    }
    const lead = runner ? c.score - runner.score : 1;
    out.push({
      itemId: c.itemId,
      x: c.x,
      y: c.y,
      rotation: c.rotation,
      cells,
      score: c.score,
      confident: c.score >= o.confidentScore && lead >= o.margin,
      ...(runner ? { runnerUp: { itemId: runner.itemId, score: runner.score } } : {}),
    });
  }
  return out.sort((a, b) => a.y - b.y || a.x - b.x);
}

