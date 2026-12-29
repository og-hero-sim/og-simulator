/**
 * The bag as a picture (user, 2026-12-12: Export → download a PNG or copy it to the clipboard). Drawn in this
 * simulator's own colours, so the screenshot importer reads it back: empty cells in the sim cell colour, item
 * tiles with their rarity colour over it the way Settings › Rarity colour shows it (a full background, a ring or
 * nothing; tester, 2026-12-28), sprites scaled to fit their cells.
 */
import { isUsable } from '../engine/bag';
import type { Loadout } from '../engine/loadout';
import { SIM_CELL, SIM_RARITY } from '../engine/screenshot/grid';
import { SPRITE_FILL, anchorOf, spriteNudge } from './components/BagGrid';
import { footprintOf } from '../engine/bag';
import { type Settings, getSettings } from './settings';
import { imageUrl } from './staticData';

export const RARITY_INDEX: Record<string, number> = { common: 0, uncommon: 1, rare: 2, epic: 3, legendary: 4, mythic: 5 };
const GEAR = 6;
const BG = '#11151d';

const rgb = (c: readonly number[]) => `rgb(${c.map((v) => Math.round(v)).join(', ')})`;
/** The rarity colour over the empty cell colour, 55% strong unless set otherwise (the bag's normal look). */
export const tileColour = (index: number, strength = 0.55) => SIM_CELL.map((v, i) => v + strength * (SIM_RARITY[index]![i]! - v));

type Side = 'top' | 'right' | 'bottom' | 'left';
const SIDES: [Side, number, number][] = [['top', 0, -1], ['right', 1, 0], ['bottom', 0, 1], ['left', -1, 0]];
type Looks = Pick<Settings, 'itemLook' | 'itemOpacity' | 'gearLook' | 'gearOpacity'>;

/** Where each thing is drawn (also used by the tests, which can't draw). */
export interface BagPicture {
  width: number;
  height: number;
  cells: { x: number; y: number; size: number; colour: string }[];
  /** The rings round items' cells (Settings: rarity colour as a ring), one bar per outer side of a cell. */
  bars: { x: number; y: number; w: number; h: number; colour: string }[];
  sprites: { src: string; cx: number; cy: number; w: number; h: number; rotation: number }[];
}

export function layoutBagPicture(loadout: Loadout, pitch = 48, looks: Looks = getSettings()): BagPicture {
  const { bag, layout } = loadout;
  const pad = Math.round(pitch / 2);
  const gap = Math.max(2, Math.round(pitch / 20));
  const at = (n: number) => pad + n * pitch;
  const tiles = new Map<string, string>();
  const bars: BagPicture['bars'] = [];
  const sprites: BagPicture['sprites'] = [];
  for (const [id, it] of layout.items) {
    const entry = loadout.entries.get(id);
    const def = it.def as { rarity?: string; image?: string; image_size?: { w: number; h: number } };
    // As the bag on screen (BagGrid): gear in the rarity it's equipped at, the plain gear colour only when that isn't
    // known; items in their own rarity (user, 2026-12-12: legendary gear came out teal-green).
    const index = entry?.kind === 'gear' ? (entry.gearRarity ? (RARITY_INDEX[entry.gearRarity] ?? GEAR) : GEAR) : (RARITY_INDEX[def.rarity ?? 'common'] ?? 0);
    const gear = entry?.kind === 'gear';
    // Without a picture the colour is all there is to see, so it's always full (rarityPaint).
    const look = !def.image ? 'full' : gear ? looks.gearLook : looks.itemLook;
    const colour = rgb(tileColour(index, !def.image ? 1 : (gear ? looks.gearOpacity : looks.itemOpacity) / 100));
    const inBag = it.cells.filter((c) => isUsable(bag, c.x, c.y));
    if (look === 'full') for (const c of inBag) tiles.set(`${c.x},${c.y}`, colour);
    if (look === 'ring') {
      const own = new Set(it.cells.map((c) => `${c.x},${c.y}`));
      const joined = (c: { x: number; y: number }, dx: number, dy: number) => own.has(`${c.x + dx},${c.y + dy}`);
      const thick = Math.max(2, Math.round(pitch * 0.075));
      for (const c of inBag) {
        // A bar runs on over the gap to the item's next cell.
        const [l, r, t, b] = [joined(c, -1, 0), joined(c, 1, 0), joined(c, 0, -1), joined(c, 0, 1)].map((j) => (j ? 0 : gap / 2)) as [number, number, number, number];
        const box = { x: at(c.x) + l, y: at(c.y) + t, w: pitch - l - r, h: pitch - t - b };
        for (const [side, dx, dy] of SIDES) {
          if (joined(c, dx, dy)) continue;
          bars.push({
            x: side === 'right' ? box.x + box.w - thick : box.x,
            y: side === 'bottom' ? box.y + box.h - thick : box.y,
            w: dx ? thick : box.w,
            h: dy ? thick : box.h,
            colour,
          });
        }
      }
    }
    if (!def.image || !def.image_size || inBag.length === 0) continue;
    const xs = it.cells.map((c) => c.x);
    const ys = it.cells.map((c) => c.y);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const boxW = Math.max(...xs) - minX + 1;
    const boxH = Math.max(...ys) - minY + 1;
    // The unturned footprint's box, as BagGrid's spriteScale does.
    const turned = it.placement.rotation === 90 || it.placement.rotation === 270;
    const [cw, ch] = turned ? [boxH, boxW] : [boxW, boxH];
    const scale = SPRITE_FILL * Math.min((cw * pitch) / def.image_size.w, (ch * pitch) / def.image_size.h);
    // Leaning to the shape's solid side, as in the bag (a T's sprite sits at its bar).
    const fp = footprintOf(def as Parameters<typeof footprintOf>[0]);
    const nudge = fp ? spriteNudge(anchorOf(fp.cells), cw * pitch, ch * pitch, def.image_size.w * scale, def.image_size.h * scale, it.placement.rotation, pitch * 0.05) : { x: 0, y: 0 };
    sprites.push({
      src: imageUrl(def.image),
      cx: at(minX) + (boxW * pitch) / 2 + nudge.x,
      cy: at(minY) + (boxH * pitch) / 2 + nudge.y,
      w: def.image_size.w * scale,
      h: def.image_size.h * scale,
      rotation: it.placement.rotation,
    });
  }
  const cells: BagPicture['cells'] = [];
  for (let y = 0; y < bag.height; y++)
    for (let x = 0; x < bag.width; x++) {
      if (!isUsable(bag, x, y)) continue;
      cells.push({ x: at(x) + gap / 2, y: at(y) + gap / 2, size: pitch - gap, colour: tiles.get(`${x},${y}`) ?? rgb(SIM_CELL) });
    }
  return { width: bag.width * pitch + 2 * pad, height: bag.height * pitch + 2 * pad, cells, bars, sprites };
}

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Couldn't load ${src}`));
    img.src = src;
  });

/**
 * Draw the bag and return it as a PNG: drawn at 32 px a cell (where the importer reads items most surely) and
 * enlarged `zoom` times with crisp pixels, so it isn't tiny when shared.
 */
export async function bagImageBlob(loadout: Loadout, pitch = 32, zoom = 2): Promise<Blob> {
  const pic = layoutBagPicture(loadout, pitch);
  const canvas = document.createElement('canvas');
  canvas.width = pic.width;
  canvas.height = pic.height;
  const g = canvas.getContext('2d');
  if (!g) throw new Error("This browser can't draw pictures");
  g.fillStyle = BG;
  g.fillRect(0, 0, pic.width, pic.height);
  for (const c of pic.cells) {
    g.fillStyle = c.colour;
    g.fillRect(c.x, c.y, c.size, c.size);
  }
  for (const b of pic.bars) {
    g.fillStyle = b.colour;
    g.fillRect(b.x, b.y, b.w, b.h);
  }
  g.imageSmoothingEnabled = false;
  const images = await Promise.all(pic.sprites.map((s) => loadImage(s.src).catch(() => null)));
  pic.sprites.forEach((s, i) => {
    const img = images[i];
    if (!img) return;
    g.save();
    g.translate(s.cx, s.cy);
    g.rotate((s.rotation * Math.PI) / 180);
    g.drawImage(img, -s.w / 2, -s.h / 2, s.w, s.h);
    g.restore();
  });
  const big = document.createElement('canvas');
  big.width = pic.width * zoom;
  big.height = pic.height * zoom;
  const bg = big.getContext('2d')!;
  bg.imageSmoothingEnabled = false;
  bg.drawImage(canvas, 0, 0, big.width, big.height);
  return new Promise((resolve, reject) => big.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't make the picture"))), 'image/png'));
}

/** Copy a PNG to the clipboard; false where the browser doesn't allow it. */
/** Copy a PNG to the clipboard. A promise is accepted too, so the copy starts within the click (Safari needs that). */
export async function copyImage(blob: Blob | Promise<Blob>): Promise<boolean> {
  try {
    const C = (globalThis as { ClipboardItem?: new (items: Record<string, Blob | Promise<Blob>>) => unknown }).ClipboardItem;
    if (!C || !navigator.clipboard?.write) return false;
    await navigator.clipboard.write([new C({ 'image/png': blob }) as ClipboardItem]);
    return true;
  } catch {
    return false;
  }
}

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
