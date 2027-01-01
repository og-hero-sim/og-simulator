/** Loading the Rust/WebAssembly screenshot reader. That it reads like the TypeScript one is in screenshot-real-*.test.ts. */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { loadScreenshotWasm, screenshotWasmLoaded, unloadScreenshotWasm } from '../../src/engine/screenshot';
import { WASM, listsWithoutPicture } from '../real-screenshots';

it('loads from the built .wasm file', async () => {
  expect(await loadScreenshotWasm(readFileSync(WASM))).toBe(true);
  expect(screenshotWasmLoaded()).toBe(true);
  unloadScreenshotWasm();
});

it('refuses bytes that are not a module (the TypeScript reader carries on)', async () => {
  expect(await loadScreenshotWasm(new Uint8Array([1, 2, 3]))).toBe(false);
  expect(screenshotWasmLoaded()).toBe(false);
});

it('every list of items checked by eye has its picture', () => {
  expect(listsWithoutPicture()).toEqual([]);
});
