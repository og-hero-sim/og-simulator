/**
 * The Rust/WebAssembly screenshot reader (rust/screenshot, speed-up plan part B) reads every real screenshot
 * exactly as the TypeScript one does.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import jpeg from 'jpeg-js';
import { afterAll, describe, expect, it } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { type RgbaImage, catalogFrom, findBags, loadScreenshotWasm, recognizeItems, screenshotWasmLoaded, unloadScreenshotWasm } from '../../src/engine/screenshot';
import { DATA, readPng, spriteLoader } from '../screenshot-helpers';

const data = loadGameDataFromDir(DATA).data;
const catalog = catalogFrom([...data.items.values(), ...data.gear.values()], spriteLoader());
const DIR = join(import.meta.dirname, '..', 'fixtures', 'screenshots');
const WASM = join(import.meta.dirname, '..', '..', 'src', 'engine', 'screenshot', 'og_screenshot.wasm');
const load = (file: string): RgbaImage => {
  if (file.endsWith('.png')) return readPng(join(DIR, file));
  const d = jpeg.decode(readFileSync(join(DIR, file)), { useTArray: true });
  return { width: d.width, height: d.height, data: new Uint8ClampedArray(d.data) };
};
const files = readdirSync(DIR).filter((f) => /\.(png|jpe?g)$/.test(f)).sort();
const readAll = (img: RgbaImage) => findBags(img).map((b) => recognizeItems(img, b, catalog, { spriteScale: b.spriteScale }));

afterAll(() => unloadScreenshotWasm());

describe('Rust screenshot reader', () => {
  it('loads from the built .wasm file', async () => {
    expect(await loadScreenshotWasm(readFileSync(WASM))).toBe(true);
    expect(screenshotWasmLoaded()).toBe(true);
    unloadScreenshotWasm();
  });

  it('refuses bytes that are not a module (the TypeScript reader carries on)', async () => {
    expect(await loadScreenshotWasm(new Uint8Array([1, 2, 3]))).toBe(false);
    expect(screenshotWasmLoaded()).toBe(false);
  });

  it.each(files)('reads %s exactly like the TypeScript reader', async (file) => {
    const img = load(file);
    unloadScreenshotWasm();
    const ts = readAll(img);
    await loadScreenshotWasm(readFileSync(WASM));
    const rust = readAll(img);
    unloadScreenshotWasm();
    expect(rust).toEqual(ts);
  }, 300_000);
});
