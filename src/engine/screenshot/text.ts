/**
 * Reads one line of the game's text from a picture: every way to lay the font's letters (glyphs.ts) along the line is
 * compared with the picture, and the closest wins. No network, no AI service.
 */
import { GLYPHS, GLYPH_DOWN, GLYPH_SIZE, GLYPH_UP } from './glyphs';
import { type RgbaImage, resampleArea } from './image';

export type FontName = keyof typeof GLYPHS;
export { GLYPH_SIZE };

/** How much of each pixel is text (0 to 1), row by row, with letters GLYPH_SIZE px high. */
export interface InkMap {
  width: number;
  height: number;
  ink: Float32Array;
}

/** The rectangle (picture px) as ink, scaled so that letters `fontPx` high become GLYPH_SIZE. */
export function inkMap(img: RgbaImage, x: number, y: number, w: number, h: number, fontPx: number, inkOf: (r: number, g: number, b: number) => number): InkMap {
  const k = GLYPH_SIZE / fontPx;
  const width = Math.max(1, Math.round(w * k));
  const height = Math.max(1, Math.round(h * k));
  const small = resampleArea(img, x, y, w, h, width, height);
  const ink = new Float32Array(width * height);
  for (let i = 0; i < ink.length; i++) ink[i] = inkOf(small.data[i * 4]!, small.data[i * 4 + 1]!, small.data[i * 4 + 2]!);
  return { width, height, ink };
}

interface Shape {
  ch: string;
  /** Columns from the pen to the next letter. */
  width: number;
  /** Extra cost: a letter squeezed or spread by a pixel. */
  extra: number;
  /** Ink, column by column, GLYPH_UP + GLYPH_DOWN rows each. */
  ink: Float32Array;
}

const ROWS = GLYPH_UP + GLYPH_DOWN;
/** Every letter costs a little, so that dirt isn't read as many thin letters. */
const LETTER_COST = 1;
const SQUEEZE_COST = 0.6;
/** This many empty columns or more are a space. */
const SPACE = 4;
/** The error of a line read well (one row off gives twice that). */
const CLOSE = 0.2;

const shapes = new Map<FontName, Shape[]>();
function shapesOf(font: FontName): Shape[] {
  const known = shapes.get(font);
  if (known) return known;
  const out: Shape[] = [];
  for (const [ch, [left, cols, advance, packed]] of Object.entries(GLYPHS[font])) {
    const hex = packed.replace(/[g-z]/g, (c) => '0'.repeat(c.charCodeAt(0) - 102));
    const lo = Math.floor(advance);
    const hi = Math.ceil(advance);
    for (let width = Math.max(1, lo - 1); width <= hi + 1; width++) {
      const ink = new Float32Array(width * ROWS);
      for (let c = 0; c < cols; c++) {
        const x = left + c;
        if (x < 0 || x >= width) continue;
        for (let y = 0; y < ROWS; y++) ink[x * ROWS + y] = parseInt(hex[y * cols + c]!, 16) / 15;
      }
      out.push({ ch, width, extra: LETTER_COST + (width < lo || width > hi ? SQUEEZE_COST : 0), ink });
    }
  }
  shapes.set(font, out);
  return out;
}

/** The text of a line whose letters stand on row `baseline` (of the ink map), and how far it is from the picture (0 = exact, per inked pixel). */
export function readLine(map: InkMap, baseline: number, font: FontName, allowed?: string): { text: string; error: number } {
  const all = shapesOf(font);
  const set = allowed ? all.filter((s) => allowed.includes(s.ch)) : all;
  const n = map.width;
  const top = baseline - GLYPH_UP;
  // Columns laid out like the shapes'.
  const cols = new Float32Array(n * ROWS);
  const empty = new Float64Array(n);
  let total = 0;
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < ROWS; y++) {
      const row = top + y;
      const v = row >= 0 && row < map.height ? map.ink[row * n + x]! : 0;
      cols[x * ROWS + y] = v;
      empty[x]! += v * v;
    }
    total += empty[x]!;
  }
  if (total < 5) return { text: '', error: 0 };
  const best = new Float64Array(n + 1).fill(Infinity);
  const from: ({ x: number; ch: string } | undefined)[] = new Array(n + 1);
  best[0] = 0;
  for (let x = 0; x < n; x++) {
    const here = best[x]!;
    if (here + empty[x]! < best[x + 1]!) {
      best[x + 1] = here + empty[x]!;
      from[x + 1] = { x, ch: '' };
    }
    // No letter starts where nothing is inked nearby.
    if (empty[x]! < 0.02 && (x + 2 >= n || empty[x + 1]! + empty[x + 2]! < 0.02)) continue;
    const at = x * ROWS;
    for (const s of set) {
      const to = x + s.width;
      if (to > n) continue;
      const limit = best[to]! - here - s.extra;
      let sum = 0;
      for (let i = 0; i < s.ink.length && sum < limit; i++) {
        const d = cols[at + i]! - s.ink[i]!;
        sum += d * d;
      }
      if (sum < limit) {
        best[to] = here + s.extra + sum;
        from[to] = { x, ch: s.ch };
      }
    }
  }
  let text = '';
  let gap = 0;
  for (let x = n; x > 0; ) {
    const f = from[x]!;
    if (f.ch === '') gap++;
    else {
      if (gap >= SPACE && text) text = ` ${text}`;
      gap = 0;
      text = f.ch + text;
    }
    x = f.x;
  }
  return { text, error: best[n]! / total };
}

/** readLine, with the letters' foot searched a few rows round `baseline`. */
export function readLineNear(map: InkMap, baseline: number, font: FontName, slack = 2, allowed?: string): { text: string; error: number } {
  let best = readLine(map, Math.round(baseline), font, allowed);
  for (let d = 1; d <= slack; d++) {
    // One row off reads badly, so a close match is the right row or next to it.
    if (d > 1 && best.error < CLOSE) break;
    for (const row of [Math.round(baseline) - d, Math.round(baseline) + d]) {
      const r = readLine(map, row, font, allowed);
      if (r.error < best.error) best = r;
    }
  }
  return best;
}
