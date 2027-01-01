/**
 * The Rust/WebAssembly screenshot reader (rust/screenshot, speed-up plan part B) reads every real screenshot
 * exactly as the TypeScript one does. One half of the pictures; screenshot-wasm-2.test.ts has the other, side by side.
 */
import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { loadScreenshotWasm, screenshotWasmLoaded, unloadScreenshotWasm } from '../../src/engine/screenshot';
import { WASM, readsTheSame, screenshotHalf } from '../screenshot-wasm';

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

  it.each(screenshotHalf(0))('reads %s exactly like the TypeScript reader', readsTheSame, 300_000);
});
