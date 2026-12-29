/**
 * Read a bag from a screenshot: find the bag, then the items in it (no network, no AI service).
 * The UI decodes the picture (paste, file or drop) and the item sprites; everything else is here.
 */
import { type Rotation, type ShapeDef, footprintOf } from '../bag';
import { type FoundGrid, type GridSearch, SIM_COLOURS, findGrid, findGrids } from './grid';
import type { RgbaImage } from './image';
import { type CatalogItem, type Grid, type MatchOptions, type Recognized, type SpriteScale, recognizeItems } from './match';

export * from './blessingMatch';
export * from './blessings';
export * from './grid';
export * from './image';
export * from './match';
export * from './pets';

/** Items and gear with a sprite (path under data/images/) and a shape can be recognised. */
export function catalogFrom(
  defs: Iterable<ShapeDef & { image?: string; turned_images?: Record<string, string> }>,
  sprite: (image: string) => RgbaImage | undefined,
): CatalogItem[] {
  const out: CatalogItem[] = [];
  for (const d of defs) {
    const fp = footprintOf(d);
    if (!fp || !d.image) continue;
    const s = sprite(d.image);
    if (!s) continue;
    const turned: Partial<Record<Rotation, RgbaImage>> = {};
    for (const [k, path] of Object.entries(d.turned_images ?? {})) {
      const t = sprite(path);
      if (t) turned[Number(k) as Rotation] = t;
    }
    out.push({ id: d.id, footprint: fp, sprite: s, ...(Object.keys(turned).length ? { turned } : {}) });
  }
  return out;
}

/** A bag found in a screenshot: where it is and how its items are drawn. */
export interface FoundBag extends FoundGrid {
  spriteScale: SpriteScale;
}

/**
 * Every bag in the screenshot, top to bottom: the game's (and look-alikes such as roguebag), or
 * else this simulator's (items scaled to fit, rarity tiles).
 */
export function findBags(img: RgbaImage, opts: Partial<GridSearch> = {}): FoundBag[] {
  const game = findGrids(img, opts).map((g) => ({ ...g, spriteScale: 'game' as const }));
  const sim = findGrids(img, { ...opts, palette: SIM_COLOURS }).map((g) => ({ ...g, spriteScale: 'fit' as const }));
  // The look whose bag is bigger on screen: a sim's purple (epic) tiles can pass for a few small game cells, never
  // for a whole bag. Same size: whichever shows its cells more clearly (the game's when they tie).
  const area = (bags: FoundBag[]) => Math.max(0, ...bags.map((b) => b.cols * b.rows * b.pitch * b.pitch));
  const best = (bags: FoundBag[]) => Math.max(0, ...bags.map((b) => b.confidence));
  if (area(sim) > 2 * area(game)) return sim;
  if (area(game) > 2 * area(sim)) return game;
  return best(sim) > best(game) ? sim : game;
}

export interface BagReading {
  grid: FoundGrid | null;
  items: Recognized[];
}

/** Find the bag (or use the box the player drew round it) and read its items. */
export function readBag(
  img: RgbaImage,
  catalog: readonly CatalogItem[],
  opts: { grid?: Partial<GridSearch>; match?: Partial<MatchOptions>; within?: { x: number; y: number; w: number; h: number }; fixedGrid?: Grid } = {},
): BagReading {
  const grid: FoundGrid | null = opts.fixedGrid
    ? { ...opts.fixedGrid, confidence: 1, seen: [] }
    : findGrid(img, opts.grid, opts.within);
  if (!grid) return { grid: null, items: [] };
  return { grid, items: recognizeItems(img, grid, catalog, opts.match) };
}
export * from './wasm';
