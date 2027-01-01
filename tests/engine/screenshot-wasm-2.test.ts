/** The other half of screenshot-wasm.test.ts. */
import { afterAll, describe, it } from 'vitest';
import { unloadScreenshotWasm } from '../../src/engine/screenshot';
import { readsTheSame, screenshotHalf } from '../screenshot-wasm';

afterAll(() => unloadScreenshotWasm());

describe('Rust screenshot reader', () => {
  it.each(screenshotHalf(1))('reads %s exactly like the TypeScript reader', readsTheSame, 300_000);
});
