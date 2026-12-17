/** Fake game screenshots for the screenshot import tests: the bag drawn the way the game draws it. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { type Footprint, type Rotation, orient } from '../src/engine/bag';
import { CELL_COLOURS } from '../src/engine/screenshot/grid';
import { type RgbaImage, blit, createImage, fillRect, rotateImage, scaleNearest } from '../src/engine/screenshot/image';
import { SPRITE_PX_PER_CELL } from '../src/engine/screenshot/match';
import { Rng } from '../src/engine/rng';

export const DATA = join(import.meta.dirname, '..', 'data');

export function readPng(path: string): RgbaImage {
  const png = PNG.sync.read(readFileSync(path));
  return { width: png.width, height: png.height, data: new Uint8ClampedArray(png.data) };
}

export const spriteLoader = () => {
  const cache = new Map<string, RgbaImage>();
  return (image: string) => {
    let s = cache.get(image);
    if (!s) {
      s = readPng(join(DATA, 'images', image));
      cache.set(image, s);
    }
    return s;
  };
};

export interface FakeItem {
  footprint: Footprint;
  sprite: RgbaImage;
  x: number;
  y: number;
  rotation: Rotation;
  /** Drawn greyed out (brightness only, times this), like gear in the pre-battle setup. */
  grey?: number;
  /** The game's own drawing of the item at this turn (already turned), drawn instead of the sprite rotated. */
  drawn?: RgbaImage;
}

/** The sprite in greys (its brightness times `k`). */
export function greyed(img: RgbaImage, k: number): RgbaImage {
  const out = { width: img.width, height: img.height, data: img.data.slice() };
  for (let i = 0; i < out.data.length; i += 4) {
    const l = (0.299 * out.data[i]! + 0.587 * out.data[i + 1]! + 0.114 * out.data[i + 2]!) * k;
    out.data[i] = out.data[i + 1] = out.data[i + 2] = l;
  }
  return out;
}

/** The bag at the game's art size (16 px per cell): chequered purple cells, 1 px gaps, items centred on their cells. */
export function drawBag(cols: number, rows: number, items: FakeItem[], hidden: { x: number; y: number }[] = []): RgbaImage {
  const P = SPRITE_PX_PER_CELL;
  const pad = 6;
  const img = createImage(cols * P + 2 * pad, rows * P + 2 * pad);
  fillRect(img, 0, 0, img.width, img.height, [92, 60, 38]); // wooden frame
  fillRect(img, pad - 1, pad - 1, cols * P + 1, rows * P + 1, [24, 18, 33]); // gaps
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (hidden.some((h) => h.x === c && h.y === r)) continue;
      fillRect(img, pad + c * P, pad + r * P, P - 1, P - 1, CELL_COLOURS[(r + c) % 2]!);
    }
  }
  for (const it of items) {
    const fp = orient(it.footprint, it.rotation);
    const w = Math.max(...fp.cells.map((c) => c.x)) + 1;
    const h = Math.max(...fp.cells.map((c) => c.y)) + 1;
    const s = it.drawn ?? rotateImage(it.grey ? greyed(it.sprite, it.grey) : it.sprite, it.rotation / 90);
    blit(img, s, pad + it.x * P + Math.round((w * P - s.width) / 2), pad + it.y * P + Math.round((h * P - s.height) / 2));
  }
  return img;
}

/** Where cell (0, 0) of a drawBag picture ends up after scaling by `scale` and placing at (x, y). */
export const gridAt = (x: number, y: number, scale: number, cols: number, rows: number) => ({ x: x + 6 * scale, y: y + 6 * scale, pitch: SPRITE_PX_PER_CELL * scale, cols, rows });

/** A screen of the given size with some unrelated UI, the bag scaled by `scale` at (x, y), and a little noise. */
export function screen(bag: RgbaImage, scale: number, w: number, h: number, x: number, y: number, seed = 1): RgbaImage {
  const rng = new Rng(seed);
  const img = createImage(w, h);
  for (let yy = 0; yy < h; yy++) fillRect(img, 0, yy, w, 1, [40 + Math.round((60 * yy) / h), 70, 110]);
  // Unrelated panels and buttons.
  for (let i = 0; i < 25; i++) {
    const c: [number, number, number] = [Math.floor(rng.next() * 255), Math.floor(rng.next() * 200), Math.floor(rng.next() * 60)];
    fillRect(img, Math.floor(rng.next() * w), Math.floor(rng.next() * h), Math.floor(rng.next() * w * 0.2), Math.floor(rng.next() * h * 0.1), c);
  }
  blit(img, scaleNearest(bag, scale), Math.round(x), Math.round(y));
  noise(img, 6, seed + 1);
  return img;
}

/** ± `amount` on every channel (compression and scaling blur stand-in). */
export function noise(img: RgbaImage, amount: number, seed = 7): void {
  const rng = new Rng(seed);
  for (let i = 0; i < img.data.length; i += 4) {
    for (let k = 0; k < 3; k++) img.data[i + k] = img.data[i + k]! + Math.round((rng.next() * 2 - 1) * amount);
  }
}
