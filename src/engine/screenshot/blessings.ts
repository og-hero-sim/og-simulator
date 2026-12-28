/**
 * Reads a hero's Dragon's Blessings from a screenshot of the game's blessing screen, or of a player's profile in the
 * Arena (wider boxes without a lock, and the page scrolls, so any of them can be cut off or missing). Finds the (up to five) boxes by
 * their colour, reads their text, and matches it with the blessings in the data. The percentage the game shows above
 * each box says how good the roll is within its rarity, so it checks the value that was read.
 */
import { type InkMap, inkMap, readLineNear } from './text';
import type { RgbaImage } from './image';

type Rgb = readonly [number, number, number];
const BOX: Rgb = [49, 37, 104];
const TAB: Rgb = [87, 61, 184];
/** Colours near the box's: the empty slot, the row of preset tabs, the panel behind, and the box's own border. */
const NOT_BOX: readonly Rgb[] = [[58, 48, 121], [54, 53, 95], [28, 28, 64], TAB];
/** The panel left of the boxes on the blessing screen. */
const PANEL: Rgb = [27, 26, 65];
const light = (r: number, g: number, b: number) => 0.3 * r + 0.59 * g + 0.11 * b;
/** Between the box's brightness (48) and its border's (82). */
const BORDER_LIGHT = 62;
/** Plain text, [skill] names, values. */
const INKS: readonly Rgb[] = [
  [202, 190, 232],
  [205, 125, 255],
  [255, 206, 26],
];

// Sizes in the game's own pixels when the screen is 1080 wide (a box is 100 high).
const BOX_H = 100;
/** The two screens: how wide a box is inside, how far right of its left side the screen's middle is, and the hero's name plate. */
const OWN_SCREEN = { boxW: 824, middle: 454, plate: [28, 34, 82] as Rgb, plateAbove: 600, namePx: 45, nameFoot: 0.68 };
const ARENA_PROFILE = { boxW: 875, middle: 438, plate: [192, 100, 13] as Rgb, plateAbove: 500, namePx: 53, nameFoot: 0.75 };
type Screen = typeof OWN_SCREEN;
const PICTURE_W = 100;
/** From one box to the next. */
const BOX_STEP = 174;
const MAX_BOXES = 5;
const TEXT_PX = 39.5;

export interface BlessingBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What a box says, before it's matched with the data. */
export interface BlessingText extends BlessingBox {
  /** "Crit DMG +6.97%" */
  text: string;
  /** 23.23, when it could be read. */
  percent: number | null;
}

export interface BlessingShot {
  /** The hero's name on screen ('' when it's not in the picture). */
  heroName: string;
  rows: BlessingText[];
}

const close = (d: Uint8ClampedArray, i: number, c: Rgb, tol: number) => Math.abs(d[i]! - c[0]) < tol && Math.abs(d[i + 1]! - c[1]) < tol && Math.abs(d[i + 2]! - c[2]) < tol;

const far = (d: Uint8ClampedArray, i: number, c: Rgb) => (d[i]! - c[0]) ** 2 + (d[i + 1]! - c[1]) ** 2 + (d[i + 2]! - c[2]) ** 2;

/**
 * The distance between the boxes, and which of them are in line. They stand at equal distances, so together they give the
 * size and each one's place better than one box's own edges do (a smeared edge counts for nothing).
 */
function inLine(boxes: { mid: number; h: number }[]): { start: number; step: number; on: boolean[] } | null {
  const first = boxes[0];
  if (!first) return null;
  let best = { start: first.mid, step: (first.h * BOX_STEP) / BOX_H, on: boxes.map((b) => b === first), n: 1, off: Infinity };
  for (const [i, a] of boxes.entries())
    for (const b of boxes.slice(i + 1))
      for (let k = 1; k < MAX_BOXES; k++) {
        const step = (b.mid - a.mid) / k;
        if (Math.abs((step * BOX_H) / BOX_STEP / ((a.h + b.h) / 2) - 1) > 0.15) continue;
        const offs = boxes.map((c) => Math.abs(c.mid - a.mid - Math.round((c.mid - a.mid) / step) * step));
        const on = offs.map((o) => o < step * 0.04);
        const n = on.filter(Boolean).length;
        // The most boxes in line; then the closest, and over the longest stretch (its step is the most exact).
        const off = (1 + offs.reduce((t, o, j) => (on[j] ? t + o : t), 0)) / k;
        if (n > best.n || (n === best.n && off < best.off)) best = { start: a.mid, step, on, n, off };
      }
  return best;
}

/** The blessing boxes, top to bottom: bands of the box colour, about 8 times as wide as high. */
export function findBlessingBoxes(img: RgbaImage): { boxes: BlessingBox[]; scale: number; screen: Screen } {
  const none = { boxes: [], scale: 0, screen: OWN_SCREEN };
  const { width: W, height: H, data } = img;
  const box = new Uint8Array(W * H);
  const count = new Int32Array(H);
  for (let i = 0; i < box.length; i++) {
    if (!close(data, i * 4, BOX, 26)) continue;
    const d = far(data, i * 4, BOX);
    if (NOT_BOX.some((c) => far(data, i * 4, c) < d)) continue;
    box[i] = 1;
    count[Math.floor(i / W)]!++;
  }
  const most = Math.max(...count);
  if (most < 60) return none;
  const bands: { y: number; end: number }[] = [];
  for (let y = 0; y < H; y++) {
    if (count[y]! < most * 0.3) continue;
    const last = bands[bands.length - 1];
    if (last && y - last.end <= Math.max(2, most * 0.02)) last.end = y + 1;
    else bands.push({ y, end: y + 1 });
  }
  const all = bands.filter((b) => b.end - b.y > most * 0.07 && b.end - b.y < most * 0.2);
  const lined = inLine(all.map((b) => ({ mid: (b.y + b.end) / 2, h: b.end - b.y })));
  if (!lined) return none;
  const rows = all.filter((_, i) => lined.on[i]);
  // The sides, from all the boxes together: the longest run of columns that are mostly the box colour (letters leave
  // small gaps). Pictures cover the left of some, but not of all.
  const high = rows.reduce((n, b) => n + b.end - b.y, 0);
  const h = high / rows.length;
  let run = { x: 0, end: 0 };
  let sides = run;
  for (let x = 0; x < W; x++) {
    let n = 0;
    for (const b of rows) for (let y = b.y; y < b.end; y++) n += box[y * W + x]!;
    if (n < high * 0.35) continue;
    if (x - run.end > h * 0.12) run = { x, end: x + 1 };
    else run.end = x + 1;
    if (run.end - run.x > sides.end - sides.x) sides = run;
  }
  const tallest = Math.max(...rows.map((b) => b.end - b.y));
  if (sides.end - sides.x < tallest * 5.5 || sides.end - sides.x > tallest * 10) return none;
  // Top and bottom by brightness, which small JPEGs keep better than colour: up and down from the middle to the brighter
  // border. The middle value of each row, so text doesn't count.
  const dark = (y: number) => {
    const row: number[] = [];
    for (let i = Math.round(sides.end - (sides.end - sides.x) * 0.6); i < sides.end - h * 0.1; i++) row.push(light(data[(y * W + i) * 4]!, data[(y * W + i) * 4 + 1]!, data[(y * W + i) * 4 + 2]!));
    return row.sort((p, q) => p - q)[row.length >> 1]! < BORDER_LIGHT;
  };
  const exact = rows.map((b) => {
    const mid = Math.round((b.y + b.end) / 2);
    let top = mid;
    let bottom = mid;
    while (top > Math.max(0, mid - h) && dark(top - 1)) top--;
    while (bottom < Math.min(H, mid + h) && dark(bottom)) bottom++;
    return { mid: (top + bottom) / 2, h: bottom - top };
  });
  // A box cut off by the page's edge has its middle in the wrong place: the whole ones say where it would be.
  const usual = (lined.step * BOX_H) / BOX_STEP;
  const boxH = exact.reduce((best, b) => (Math.abs(b.h - usual) < Math.abs(best - usual) ? b.h : best), Infinity);
  const whole = exact.filter((b) => Math.abs(b.h / boxH - 1) < 0.05);
  const { start, step } = inLine(whole) ?? lined;
  const scale = step / BOX_STEP;
  const right = sides.end;
  // The Arena's boxes go further left: there it's box (or a picture), where the blessing screen shows the panel behind.
  let panel = 0;
  let wide = 0;
  let seen = 0;
  for (const { mid } of exact) {
    let inBox = 0;
    let n = 0;
    for (let y = Math.round(mid - 30 * scale); y < mid + 30 * scale; y++)
      for (let x = Math.max(0, Math.round(right - 866 * scale)); x < right - 838 * scale; x++, n++) {
        inBox += box[y * W + x] ?? 0;
        if (close(data, (y * W + x) * 4, PANEL, 20)) panel++;
      }
    if (n && inBox > n * 0.6) wide++;
    seen += n;
  }
  const screen = wide || (seen && panel < seen * 0.2) ? ARENA_PROFILE : OWN_SCREEN;
  const width = screen.boxW * scale;
  const out: BlessingBox[] = [];
  for (let i = 1 - MAX_BOXES; i < MAX_BOXES; i++) {
    const b = { x: right - width, y: start + i * step - (BOX_H / 2) * scale, w: width, h: BOX_H * scale };
    let n = 0;
    let area = 0;
    for (let y = Math.max(0, Math.round(b.y)); y < Math.min(H, b.y + b.h); y++)
      for (let x = Math.max(0, Math.round(b.x + PICTURE_W * scale)); x < Math.min(W, right); x++, area++) n += box[y * W + x]!;
    if (n > BOX_H * scale * (width - PICTURE_W * scale) * 0.4 && n > area * 0.4) out.push(b);
  }
  return { scale, screen, boxes: out.slice(0, MAX_BOXES) };
}

/**
 * How much of a pixel is one of the ink colours over the box colour, and how far it is from any such mix. The colour
 * only says which ink it is: small JPEGs smear colours, but not brightness.
 */
function boxInk(r: number, g: number, b: number): { ink: number; foreign: number } {
  const d = [r - BOX[0], g - BOX[1], b - BOX[2]] as const;
  let of = INKS[0]!;
  let foreign = Infinity;
  for (const c of INKS) {
    const v = [c[0] - BOX[0], c[1] - BOX[1], c[2] - BOX[2]] as const;
    const t = Math.min(1.1, Math.max(0, (d[0] * v[0] + d[1] * v[1] + d[2] * v[2]) / (v[0] * v[0] + v[1] * v[1] + v[2] * v[2])));
    const off = Math.hypot(d[0] - t * v[0], d[1] - t * v[1], d[2] - t * v[2]);
    if (off < foreign) {
      foreign = off;
      of = c;
    }
  }
  const t = (light(r, g, b) - light(...BOX)) / (light(...of) - light(...BOX));
  return { ink: Math.min(1, Math.max(0, (t - 0.05) / 0.95)), foreign };
}

/** Is there a picture (hero, skill or class) at the left of the box? Text there is only in the ink colours. */
function hasPicture(img: RgbaImage, b: BlessingBox, s: number): boolean {
  let foreign = 0;
  let n = 0;
  for (let y = Math.round(b.y + 20 * s); y < b.y + 80 * s; y++)
    for (let x = Math.round(b.x + 8 * s); x < b.x + 95 * s; x++) {
      const i = (y * img.width + x) * 4;
      n++;
      if (boxInk(img.data[i]!, img.data[i + 1]!, img.data[i + 2]!).foreign > 45) foreign++;
    }
  return foreign > n * 0.12;
}

function readBox(img: RgbaImage, b: BlessingBox, s: number): BlessingText {
  const x = b.x + (hasPicture(img, b, s) ? 104 : 8) * s;
  const map = inkMap(img, x, b.y, b.x + b.w - x, BOX_H * s, TEXT_PX * s, (r, g, bl) => {
    const v = boxInk(r, g, bl);
    return v.foreign > 90 ? 0 : v.ink;
  });
  const k = map.height / BOX_H;
  // Two lines have ink above where one line would start.
  let above = 0;
  for (let y = Math.round(12 * k); y < 28 * k; y++) for (let i = 0; i < map.width; i++) if (map.ink[y * map.width + i]! > 0.5) above++;
  const feet = above > 12 ? [40, 88] : [64];
  const text = feet.map((f) => readLineNear(map, f * k, 'text').text).join(' ').trim();
  return { ...b, text, percent: readPercent(img, b, s) };
}

/** The percentage on the violet tab above the box. */
function readPercent(img: RgbaImage, b: BlessingBox, s: number): number | null {
  const top = Math.round(b.y - 42 * s);
  const bottom = Math.round(b.y - 7 * s);
  if (top < 0) return null;
  let left = -1;
  let right = -1;
  for (let x = Math.round(b.x); x < b.x + b.w * 0.75; x++) {
    let n = 0;
    for (let y = top; y < bottom; y++) if (close(img.data, (y * img.width + x) * 4, TAB, 24)) n++;
    if (n < (bottom - top) * 0.3) continue;
    if (left < 0) left = x;
    right = x + 1;
  }
  if (right - left < 60 * s) return null;
  let high = 0;
  for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
    const i = (y * img.width + x) * 4;
    high = Math.max(high, light(img.data[i]!, img.data[i + 1]!, img.data[i + 2]!));
  }
  const base = light(...TAB);
  const map = inkMap(img, left, b.y - 48 * s, right - left, 52 * s, TEXT_PX * s, (r, g, bl) => Math.min(1, Math.max(0, (light(r, g, bl) - base) / (high * 0.95 - base))));
  const { text } = readLineNear(map, (39 * map.height) / 52, 'title', 2, '0123456789.%');
  const m = /(\d{1,3}\.\d\d)\s*%/.exec(text);
  return m && Number(m[1]) <= 100 ? Number(m[1]) : null;
}

/** The hero's name, white on a plate above the boxes (dark blue; in the Arena orange). */
function readHeroName(img: RgbaImage, first: BlessingBox, s: number, screen: Screen): string {
  const mid = first.x + screen.middle * s;
  const x0 = Math.max(0, Math.round(mid - 260 * s));
  const x1 = Math.min(img.width, Math.round(mid + 260 * s));
  let from = -1;
  let to = -1;
  for (let y = 0; y < first.y - screen.plateAbove * s; y++) {
    let n = 0;
    for (let x = x0; x < x1; x++) if (close(img.data, (y * img.width + x) * 4, screen.plate, 14)) n++;
    if (n > 60 * s) {
      if (from < 0 || y - to > 12 * s) from = y;
      to = y + 1;
      if (to - from > 75 * s) break;
    } else if (from >= 0 && to - from > 45 * s) break;
  }
  if (to - from < 45 * s) return '';
  const white = (r: number, g: number, b: number) => (Math.max(r, g, b) - Math.min(r, g, b) > 70 ? 0 : Math.min(1, Math.max(0, (Math.min(r, g) - 40) / 190)));
  const map: InkMap = inkMap(img, x0, from, x1 - x0, to - from, screen.namePx * s, white);
  return readLineNear(map, map.height * screen.nameFoot, 'title', 5).text;
}

export function readBlessingShot(img: RgbaImage): BlessingShot {
  const { boxes, scale, screen } = findBlessingBoxes(img);
  if (!boxes.length) return { heroName: '', rows: [] };
  return { heroName: readHeroName(img, boxes[0]!, scale, screen), rows: boxes.map((b) => readBox(img, b, scale)) };
}
