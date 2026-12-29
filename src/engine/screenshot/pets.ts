/**
 * The pets over the bag in a game screenshot (Discord suggestion, 2026-12-28): the arena bag, the battle, the shop and the
 * Current / New Backpack choice show up to 3 pet portraits there, each with its activation cost as small gems. A portrait is
 * a part of the pet's own picture at the bag's own pixel size (a tenth smaller on the backpack choice), in colour or grey,
 * so it's looked for by its light and dark parts only.
 */
import type { PetData } from '../model';
import type { RgbaImage } from './image';
import { type Grid, SPRITE_PX_PER_CELL } from './match';

export interface PetPicture {
  id: string;
  /** The fan kit's 34×34 picture. */
  sprite: RgbaImage;
}

export interface ReadPet {
  id: string;
  score: number;
  /** Gems under its portrait; null when the screenshot shows none (in a battle). */
  cost: number | null;
}

/** The compared square, in art pixels: a bit smaller than a portrait (20), so it fits inside one wherever it falls. */
const N = 16;
const HALF = N / 2;
/** Portraits' centres lie this many art pixels above the bag's top edge. */
const ABOVE = [-18.5, -16.5, -15.5];
const SCALES = [1, 0.9];
const MIN_COARSE = 0.62;
const MIN_SCORE = 0.86;

const grey = (img: RgbaImage, x: number, y: number) => {
  const i = (y * img.width + x) * 4;
  const d = img.data;
  return ((0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!) * d[i + 3]!) / 255;
};

/** Mean 0, length 1, so two of them compare by their dot product; null when it's nearly one flat colour. */
function normal(v: Float32Array, flat: number): Float32Array | null {
  let mean = 0;
  for (const x of v) mean += x;
  mean /= v.length;
  let sq = 0;
  for (const x of v) sq += (x - mean) ** 2;
  if (Math.sqrt(sq / v.length) < flat) return null;
  const k = 1 / Math.sqrt(sq);
  return v.map((x) => (x - mean) * k);
}

/** The same square at half size (2×2 averaged), for the quick first look. */
function halved(v: Float32Array): Float32Array {
  const out = new Float32Array(HALF * HALF);
  for (let y = 0; y < HALF; y++)
    for (let x = 0; x < HALF; x++) {
      const i = 2 * y * N + 2 * x;
      out[y * HALF + x] = (v[i]! + v[i + 1]! + v[i + N]! + v[i + N + 1]!) / 4;
    }
  return out;
}

const dot = (a: Float32Array, b: Float32Array) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!;
  return s;
};

interface Part {
  pet: number;
  ox: number;
  oy: number;
  fine: Float32Array;
  coarse: Float32Array;
}

const partsCache = new WeakMap<readonly PetPicture[], Part[]>();

/** Every square of every pet's picture. */
function partsOf(pets: readonly PetPicture[]): Part[] {
  const had = partsCache.get(pets);
  if (had) return had;
  const parts: Part[] = [];
  pets.forEach(({ sprite }, pet) => {
    for (let oy = 0; oy + N <= sprite.height; oy++)
      for (let ox = 0; ox + N <= sprite.width; ox++) {
        const v = new Float32Array(N * N);
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) v[y * N + x] = grey(sprite, ox + x, oy + y);
        const fine = normal(v, 12);
        const coarse = normal(halved(v), 8);
        if (fine && coarse) parts.push({ pet, ox, oy, fine, coarse });
      }
  });
  partsCache.set(pets, parts);
  return parts;
}

/** How many blue gems lie under a portrait centred near (cx, cy) (art pixels from the bag's corner). */
function gemsUnder(img: RgbaImage, grid: Grid, cx: number, cy: number): number | null {
  const u = grid.pitch / SPRITE_PX_PER_CELL;
  const REACH = 14;
  // Columns with blue in them, below the picture (its frame's bottom edge, where the gems sit).
  const cols: number[] = [];
  for (let k = -REACH * 2; k <= REACH * 2; k++) {
    let hits = 0;
    for (let y = cy + 10.5; y <= cy + 16; y += 0.5) {
      const px = Math.floor(grid.x + (cx + k / 2) * u);
      const py = Math.floor(grid.y + y * u);
      if (px < 0 || py < 0 || px >= img.width || py >= img.height) continue;
      const i = (py * img.width + px) * 4;
      const [r, g, b] = [img.data[i]!, img.data[i + 1]!, img.data[i + 2]!];
      // Bright on a pet that can be used, dim on one that can't.
      if (Math.min(g, b) - r > 28 && Math.min(g, b) > 80 && Math.abs(g - b) < 90) hits++;
    }
    if (hits >= 2) cols.push(k / 2);
  }
  // Runs of columns: one gem, or a few that touch (each about 4 wide, the next one 6 further). The frame's blue corners are
  // thinner and further out.
  const runs: [number, number][] = [];
  for (const c of cols) {
    const last = runs.at(-1);
    if (last && c - last[1] <= 1) last[1] = c;
    else runs.push([c, c]);
  }
  const gems = runs.filter(([a, b]) => b - a >= 2 && Math.abs((a + b) / 2) <= 9).reduce((n, [a, b]) => n + Math.max(1, Math.round((b - a + 2.5) / 6)), 0);
  return gems ? Math.min(3, gems) : null;
}

/** The pets over the bag, left to right; [] when the picture shows none (a bag cut out of a screenshot, this simulator's). */
export function readPets(img: RgbaImage, grid: Grid, pets: readonly PetPicture[]): ReadPet[] {
  const parts = partsOf(pets);
  const found: { part: Part; score: number; cx: number; cy: number; scale: number }[] = [];
  for (const scale of SCALES) {
    const u = (grid.pitch / SPRITE_PX_PER_CELL) * scale;
    const square = (cx: number, cy: number) => {
      const v = new Float32Array(N * N);
      const x0 = grid.x + (cx * grid.pitch) / SPRITE_PX_PER_CELL;
      const y0 = grid.y + (cy * grid.pitch) / SPRITE_PX_PER_CELL;
      if (y0 - HALF * u < 0 || x0 - HALF * u < 0 || x0 + HALF * u >= img.width) return null;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) v[y * N + x] = grey(img, Math.floor(x0 + (x - HALF + 0.5) * u), Math.floor(y0 + (y - HALF + 0.5) * u));
      return v;
    };
    for (const cy of ABOVE)
      for (let cx = 9; cx <= grid.cols * SPRITE_PX_PER_CELL - 9; cx += 2) {
        const v = square(cx, cy);
        const c = v && normal(halved(v), 6);
        if (!c) continue;
        let best: Part | null = null;
        let score = MIN_COARSE;
        for (const p of parts) {
          const s = dot(c, p.coarse);
          if (s > score) [best, score] = [p, s];
        }
        if (!best) continue;
        // A closer look: the same pet, a few thirds of a pixel around.
        const near = parts.filter((p) => p.pet === best!.pet && Math.abs(p.ox - best!.ox) <= 1 && Math.abs(p.oy - best!.oy) <= 1);
        for (let dy = -2; dy <= 2; dy++)
          for (let dx = -2; dx <= 2; dx++) {
            const w = square(cx + dx / 3, cy + dy / 3);
            const f = w && normal(w, 8);
            if (!f) continue;
            for (const p of near) {
              const s = dot(f, p.fine);
              if (s >= MIN_SCORE) found.push({ part: p, score: s, cx: cx + dx / 3, cy: cy + dy / 3, scale });
            }
          }
      }
  }
  found.sort((a, b) => b.score - a.score);
  const kept: typeof found = [];
  for (const f of found) {
    if (kept.length === 3) break;
    if (kept.every((k) => Math.abs(k.cx - f.cx) > 14 && k.part.pet !== f.part.pet)) kept.push(f);
  }
  return kept.sort((a, b) => a.cx - b.cx).map((f) => ({ id: pets[f.part.pet]!.id, score: f.score, cost: gemsUnder(img, grid, f.cx, f.cy) }));
}

const MAX_STARS = 5;

/** Its activation cost at a star level. */
export const costAt = (pet: PetData, stars: number) => pet.activation_cost + pet.star_effects.reduce((n, e) => n + (stars >= e.stars ? (e.activation_cost_delta ?? 0) : 0), 0);

/**
 * The fewest stars a pet can have (owner, 2026-12-28): by its cost in the screenshot, and by what it put in the bag (a
 * Hefty Egg Sack or its spider needs the star that gives it). `count`: how many of an item are in the bag.
 */
export function fewestStars(pet: PetData, cost: number | null, count: (item: string) => number): number {
  const gives = (stars: number) =>
    pet.spawns.every((s) => {
      const most = pet.spawns.filter((o) => o.item === s.item && stars >= o.stars).reduce((n, o) => n + o.count, 0);
      return count(s.item) <= most && (!s.stays_as || count(s.stays_as) === 0 || stars >= s.stars);
    });
  const all = Array.from({ length: MAX_STARS + 1 }, (_, s) => s);
  const byCost = cost === null ? all : all.filter((s) => costAt(pet, s) === cost);
  return (byCost.length ? byCost : all).find(gives) ?? byCost[0] ?? 0;
}

export interface SeenPet {
  id: string;
  /** The fewest stars it can have. */
  stars: number;
  active: boolean;
  /** Hatched spiders in the bag, which stay from round to round. */
  kept?: number;
}

/**
 * The build's pets after reading a screenshot: the ones over the bag, and any whose items are in the bag though its
 * portrait wasn't in the picture. A pet that puts items in the bag is on when they're there.
 */
export function petsOnScreen(read: readonly ReadPet[], items: readonly string[], pets: ReadonlyMap<string, PetData>): SeenPet[] {
  const count = (id: string) => items.filter((x) => x === id).length;
  const left = (p: PetData) => p.spawns.some((s) => count(s.item) > 0 || (!!s.stays_as && count(s.stays_as) > 0));
  const seen = read.filter((r) => pets.has(r.id)).map((r) => ({ pet: pets.get(r.id)!, cost: r.cost }));
  for (const pet of pets.values()) if (seen.length < 3 && left(pet) && !seen.some((s) => s.pet.id === pet.id)) seen.push({ pet, cost: null });
  return seen.map(({ pet, cost }) => {
    const kept = pet.spawns.reduce((n, s) => n + (s.stays_as ? count(s.stays_as) : 0), 0);
    return { id: pet.id, stars: fewestStars(pet, cost, count), active: !pet.spawns.length || pet.spawns.some((s) => count(s.item) > 0), ...(kept ? { kept } : {}) };
  });
}
