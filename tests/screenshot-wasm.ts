/** The real screenshots, read by the Rust and the TypeScript reader (tests/engine/screenshot-wasm*.test.ts). */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import jpeg from 'jpeg-js';
import { expect } from 'vitest';
import { loadGameDataFromDir } from '../src/engine/loader-node';
import { type RgbaImage, catalogFrom, findBags, loadScreenshotWasm, recognizeItems, unloadScreenshotWasm } from '../src/engine/screenshot';
import { DATA, readPng, spriteLoader } from './screenshot-helpers';

const data = loadGameDataFromDir(DATA).data;
const catalog = catalogFrom([...data.items.values(), ...data.gear.values()], spriteLoader());
const DIR = join(import.meta.dirname, 'fixtures', 'screenshots');
export const WASM = join(import.meta.dirname, '..', 'src', 'engine', 'screenshot', 'og_screenshot.wasm');

const load = (file: string): RgbaImage => {
  if (file.endsWith('.png')) return readPng(join(DIR, file));
  const d = jpeg.decode(readFileSync(join(DIR, file)), { useTArray: true });
  return { width: d.width, height: d.height, data: new Uint8ClampedArray(d.data) };
};
const readAll = (img: RgbaImage) => findBags(img).map((b) => recognizeItems(img, b, catalog, { spriteScale: b.spriteScale }));

/** Every second picture, from the first (0) or the second (1): together they are all of them. */
export const screenshotHalf = (half: 0 | 1): string[] =>
  readdirSync(DIR).filter((f) => /\.(png|jpe?g)$/.test(f)).sort().filter((_, i) => i % 2 === half);

export async function readsTheSame(file: string): Promise<void> {
  const img = load(file);
  unloadScreenshotWasm();
  const ts = readAll(img);
  await loadScreenshotWasm(readFileSync(WASM));
  const rust = readAll(img);
  unloadScreenshotWasm();
  expect(rust).toEqual(ts);
}
