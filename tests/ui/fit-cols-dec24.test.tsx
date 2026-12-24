// @vitest-environment jsdom
/** The item list shows every item of a class without scrolling (user, 2026-12-24). */
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { fitCols, mostPerClass } from '../../src/ui/fitCols';
import { COMPACT_FIT } from '../../src/ui/settings';
import { shopEntries } from '../../src/ui/state/browser';

const KEY = 'og-sim/settings';
/** How tall `count` pictures are at `cols` per row. */
const tall = (count: number, cols: number, width: number) => Math.ceil(count / cols) * ((width - 10 - (cols - 1) * 4) / cols + 4) - 4 + 10;

describe('pictures per row', () => {
  it.each([[740, 645], [357, 400], [472, 438], [344, 506]])('every item fits in a %i×%i list, with the biggest pictures that do', (width, height) => {
    const cols = fitCols(98, width, height);
    expect(tall(98, cols, width)).toBeLessThanOrEqual(height);
    expect(tall(98, cols - 1, width)).toBeGreaterThan(height);
  });

  it('counts the class with the most items', () => {
    const entries = shopEntries(loadGameDataFromDir(join(__dirname, '../../data')).data);
    const of = (c: string) => entries.filter((e) => !e.classes.length || (e.classes as string[]).includes(c)).length;
    expect(mostPerClass(entries)).toBe(Math.max(of('warrior'), of('ranger'), of('wizard')));
    expect(mostPerClass(entries)).toBeLessThan(entries.length);
  });
});

describe('the setting', () => {
  afterEach(() => localStorage.clear());
  const stored = async (value: object | null) => {
    vi.resetModules();
    localStorage.clear();
    if (value) localStorage.setItem(KEY, JSON.stringify(value));
    return (await import('../../src/ui/settings')).getSettings().compactCols;
  };

  it('fits every item to start with; the old default (6) becomes that, a number you chose stays', async () => {
    expect(await stored(null)).toBe(COMPACT_FIT);
    expect(await stored({ compactCols: 6, v: 1 })).toBe(COMPACT_FIT);
    expect(await stored({ compactCols: 9, v: 1 })).toBe(9);
    expect(await stored({ compactCols: 6, v: 2 })).toBe(6);
  });
});
