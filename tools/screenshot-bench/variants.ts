// From /tmp/bench/shots: JPEG q60 (as a png, decoded), 0.6× downscale, and a tight crop of the bag area.
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { resampleArea } from '../../src/engine/screenshot/image';
import { readPng } from '../../tests/screenshot-helpers';
const src = '/tmp/bench/shots';
const save = (dir: string, f: string, img: { width: number; height: number; data: Uint8ClampedArray }) => {
  mkdirSync(dir, { recursive: true });
  const p = new PNG({ width: img.width, height: img.height });
  p.data.set(img.data);
  writeFileSync(`${dir}/${f}`, PNG.sync.write(p));
};
for (const f of readdirSync(src).filter((f) => f.endsWith('-full.png'))) {
  const img = readPng(`${src}/${f}`);
  const enc = jpeg.encode({ width: img.width, height: img.height, data: Buffer.from(img.data) }, 60);
  const d = jpeg.decode(enc.data, { useTArray: true });
  save('/tmp/bench/v-jpg', f, { width: d.width, height: d.height, data: new Uint8ClampedArray(d.data) });
  const k = 0.6;
  save('/tmp/bench/v-small', f, resampleArea(img, 0, 0, img.width, img.height, Math.round(img.width * k), Math.round(img.height * k)));
  // the bag's panel area (bag at 281,575 in the 1400×900 layout) cut tight, a few px into the cells
  const cx = 276, cy = 570, cw = 330, ch = 250;
  const out = { width: cw, height: ch, data: new Uint8ClampedArray(cw * ch * 4) };
  for (let y = 0; y < ch; y++) out.data.set(img.data.subarray(((y + cy) * img.width + cx) * 4, ((y + cy) * img.width + cx + cw) * 4), y * cw * 4);
  save('/tmp/bench/v-crop', f, out);
}
