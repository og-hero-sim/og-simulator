/** "Shared items (no hero exclusives)" in the item list's hero filter (user, 2026-12-13). */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { EMPTY_FILTER, NO_EXCLUSIVES, browserEntries, filterEntries } from '../../src/ui/state/browser';

const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;

describe('shared items filter', () => {
  it('lists only items that are no hero’s exclusive', () => {
    const all = browserEntries(data);
    const shared = filterEntries(all, { ...EMPTY_FILTER, hero: NO_EXCLUSIVES }, new Set(), false);
    expect(shared.length).toBeGreaterThan(0);
    expect(shared.every((e) => !e.hero)).toBe(true);
    expect(shared.length).toBe(all.filter((e) => !e.hero).length);
    expect(all.some((e) => e.hero)).toBe(true);
  });
});
