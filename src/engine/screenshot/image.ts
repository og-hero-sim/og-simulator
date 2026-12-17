/**
 * Plain RGBA pictures for reading a bag from a screenshot. No DOM here, so the whole pipeline
 * runs in tests and in the browser alike (the UI turns a pasted or picked picture into one of these).
 */

export interface RgbaImage {
  width: number;
  height: number;
  /** width × height × 4 bytes, row by row, RGBA. */
  data: Uint8ClampedArray;
}

export function createImage(width: number, height: number): RgbaImage {
  return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

/** A copy of the rectangle (clipped to the picture; outside is transparent). */
export function crop(img: RgbaImage, x0: number, y0: number, w: number, h: number): RgbaImage {
  const out = createImage(w, h);
  for (let y = 0; y < h; y++) {
    const sy = y + y0;
    if (sy < 0 || sy >= img.height) continue;
    for (let x = 0; x < w; x++) {
      const sx = x + x0;
      if (sx < 0 || sx >= img.width) continue;
      const s = (sy * img.width + sx) * 4;
      const d = (y * w + x) * 4;
      out.data[d] = img.data[s]!;
      out.data[d + 1] = img.data[s + 1]!;
      out.data[d + 2] = img.data[s + 2]!;
      out.data[d + 3] = img.data[s + 3]!;
    }
  }
  return out;
}

/** Turned clockwise by a quarter turn `quarters` times (screen coordinates, like bag rotation). */
export function rotateImage(img: RgbaImage, quarters: number): RgbaImage {
  const q = ((quarters % 4) + 4) % 4;
  if (q === 0) return { width: img.width, height: img.height, data: img.data.slice() };
  const w = q % 2 ? img.height : img.width;
  const h = q % 2 ? img.width : img.height;
  const out = createImage(w, h);
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      let nx: number;
      let ny: number;
      if (q === 1) [nx, ny] = [img.height - 1 - y, x];
      else if (q === 2) [nx, ny] = [img.width - 1 - x, img.height - 1 - y];
      else [nx, ny] = [y, img.width - 1 - x];
      const s = (y * img.width + x) * 4;
      const d = (ny * w + nx) * 4;
      for (let k = 0; k < 4; k++) out.data[d + k] = img.data[s + k]!;
    }
  }
  return out;
}

/**
 * Resample the rectangle (x0, y0, w, h) of `img` (fractional px allowed) to outW × outH by
 * averaging the area each output pixel covers. Colours are weighted by alpha, so transparent
 * pixels don't darken edges. Works for shrinking and (blocky) enlarging alike.
 */
export function resampleArea(img: RgbaImage, x0: number, y0: number, w: number, h: number, outW: number, outH: number): RgbaImage {
  const out = createImage(outW, outH);
  const sx = w / outW;
  const sy = h / outH;
  for (let oy = 0; oy < outH; oy++) {
    const ya = y0 + oy * sy;
    const yb = ya + sy;
    for (let ox = 0; ox < outW; ox++) {
      const xa = x0 + ox * sx;
      const xb = xa + sx;
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let area = 0;
      for (let py = Math.floor(ya); py < Math.ceil(yb); py++) {
        const wy = Math.min(yb, py + 1) - Math.max(ya, py);
        if (wy <= 0) continue;
        for (let px = Math.floor(xa); px < Math.ceil(xb); px++) {
          const wx = Math.min(xb, px + 1) - Math.max(xa, px);
          if (wx <= 0) continue;
          const wgt = wx * wy;
          area += wgt;
          if (px < 0 || py < 0 || px >= img.width || py >= img.height) continue;
          const i = (py * img.width + px) * 4;
          const al = img.data[i + 3]! / 255;
          r += img.data[i]! * al * wgt;
          g += img.data[i + 1]! * al * wgt;
          b += img.data[i + 2]! * al * wgt;
          a += al * wgt;
        }
      }
      const d = (oy * outW + ox) * 4;
      if (a > 0) {
        out.data[d] = r / a;
        out.data[d + 1] = g / a;
        out.data[d + 2] = b / a;
      }
      out.data[d + 3] = area > 0 ? (255 * a) / area : 0;
    }
  }
  return out;
}

/** Halve the size with a 2×2 alpha-weighted average (odd edges padded with transparency). */
export function halve(img: RgbaImage): RgbaImage {
  return resampleArea(img, 0, 0, img.width + (img.width % 2), img.height + (img.height % 2), Math.ceil(img.width / 2), Math.ceil(img.height / 2));
}

/** Nearest-neighbour enlarge by a whole or fractional factor (how the game draws its pixel art). */
export function scaleNearest(img: RgbaImage, factor: number): RgbaImage {
  const w = Math.max(1, Math.round(img.width * factor));
  const h = Math.max(1, Math.round(img.height * factor));
  const out = createImage(w, h);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(img.height - 1, Math.floor(y / factor));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(img.width - 1, Math.floor(x / factor));
      const s = (sy * img.width + sx) * 4;
      const d = (y * w + x) * 4;
      for (let k = 0; k < 4; k++) out.data[d + k] = img.data[s + k]!;
    }
  }
  return out;
}

/** Paint `src` over `dst` at (x, y) with alpha blending. */
export function blit(dst: RgbaImage, src: RgbaImage, x: number, y: number): void {
  for (let sy = 0; sy < src.height; sy++) {
    const dy = sy + y;
    if (dy < 0 || dy >= dst.height) continue;
    for (let sx = 0; sx < src.width; sx++) {
      const dx = sx + x;
      if (dx < 0 || dx >= dst.width) continue;
      const s = (sy * src.width + sx) * 4;
      const a = src.data[s + 3]! / 255;
      if (a === 0) continue;
      const d = (dy * dst.width + dx) * 4;
      for (let k = 0; k < 3; k++) dst.data[d + k] = src.data[s + k]! * a + dst.data[d + k]! * (1 - a);
      dst.data[d + 3] = 255 - (255 - dst.data[d + 3]!) * (1 - a);
    }
  }
}

/** Fill a rectangle with one opaque colour. */
export function fillRect(img: RgbaImage, x0: number, y0: number, w: number, h: number, rgb: readonly [number, number, number]): void {
  for (let y = Math.max(0, y0); y < Math.min(img.height, y0 + h); y++) {
    for (let x = Math.max(0, x0); x < Math.min(img.width, x0 + w); x++) {
      const d = (y * img.width + x) * 4;
      img.data[d] = rgb[0];
      img.data[d + 1] = rgb[1];
      img.data[d + 2] = rgb[2];
      img.data[d + 3] = 255;
    }
  }
}
