// @vitest-environment jsdom
/** Tester's Discord "Mobile: make it easier to place item in backpack" (user, 2026-12-12). */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../src/ui/App';
import { fitCellSize } from '../../src/ui/app/cellSize';
import { BASE_SIZE, SIZE, setCellSize } from '../../src/ui/components/BagGrid';
import { browserStore, lastBuild } from '../../src/ui/saves';
import { directFirst, nameMatches } from '../../src/ui/state/browser';

afterEach(cleanup);
beforeEach(() => localStorage.clear());

/** Pretend to be a phone (≤ 820 px wide). */
const asPhone = () => {
  const mm = window.matchMedia;
  window.matchMedia = ((q: string) => ({ matches: q.includes('max-width: 820px'), media: q, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, onchange: null, dispatchEvent: () => false })) as typeof window.matchMedia;
  return () => {
    window.matchMedia = mm;
  };
};

describe('item search by abbreviation', () => {
  it('a typed word can stand for the starts of several words', () => {
    expect(nameMatches("Hunter's Bow", 'hb')).toBe(true);
    expect(nameMatches("Hunter's Bow", 'hunb')).toBe(true);
    expect(nameMatches("Hunter's Bow", 'hbow')).toBe(true);
    expect(nameMatches('Advanced Magic: Crystal Fall', 'amcf')).toBe(true);
    expect(nameMatches('Advanced Magic: Crystal Fall', 'cf')).toBe(true); // words can be skipped
    expect(nameMatches('Advanced Magic: Crystal Fall', 'am cf')).toBe(true);
    expect(nameMatches("Hunter's Bow", 'bh')).toBe(false); // in order
    expect(nameMatches("Hunter's Bow", 'hbx')).toBe(false);
    expect(nameMatches('Rock', 'rx')).toBe(false);
  });

  it('the old word-by-word search still works', () => {
    expect(nameMatches("Hunter's Bow", 'h b')).toBe(true);
    expect(nameMatches("Hunter's Bow", 'b h')).toBe(false);
    expect(nameMatches('Advanced Magic: Crystal Fall', 'stal')).toBe(true);
  });

  it('names containing the search as typed come first', () => {
    const list = [{ name: 'Hunting Bag' }, { name: 'Hb Thing' }, { name: "Hunter's Bow" }];
    expect(directFirst(list, 'hb').map((e) => e.name)).toEqual(['Hb Thing', 'Hunting Bag', "Hunter's Bow"]);
    expect(directFirst(list, '')).toBe(list);
  });
});

describe('bag fits a phone screen', () => {
  it('cells shrink to fit the width, never above 40 px or below 16 px', () => {
    expect(fitCellSize(380, 10)).toBe(34); // (380 - 34 px of padding) / 10 cells
    expect(fitCellSize(1200, 10)).toBe(BASE_SIZE);
    expect(fitCellSize(200, 20)).toBe(16);
    expect(fitCellSize(0, 10)).toBe(BASE_SIZE); // hidden: not measured
  });

  it('the cell size is shared, clamped, and read live', () => {
    setCellSize(25.7);
    expect(SIZE).toBe(25);
    setCellSize(100);
    expect(SIZE).toBe(BASE_SIZE);
  });
});

describe('phone layout of the Items & bag step', () => {
  const start = async () => {
    const store = browserStore(localStorage);
    await store.writeAccount('version: 4\nheroes: [{ id: erwen, stars: 9 }]\n');
    await store.writeBuild('bows', 'version: 4\nhero: erwen\nplacements: []\n');
    lastBuild.set('bows');
    render(<App store={store} />);
    fireEvent.click(await screen.findByRole('button', { name: /Items & bag/ }, { timeout: 10000 }));
  };

  it('the item list sits right under the bag, pictures only by default, and the storage is a strip under the bag', async () => {
    const restore = asPhone();
    try {
      await start();
      const bagSide = document.querySelector('.build-bag')!;
      const items = await waitFor(() => within(bagSide as HTMLElement).getByLabelText('Search items'));
      const bagBox = bagSide.querySelector('.bag-box')!;
      const itemsBox = items.closest('.items-box')!;
      expect(bagBox.nextElementSibling).toBe(itemsBox);
      expect((document.querySelector('.build-items') as HTMLElement).style.display).toBe('none');
      expect(screen.getByRole('radio', { name: 'Compact view' }).getAttribute('aria-checked')).toBe('true');
      const storage = screen.getByRole('region', { name: 'Storage' }) as HTMLElement;
      expect(parseFloat(storage.style.width)).toBeGreaterThan(parseFloat(storage.style.height));
      expect(storage.style.marginTop).toBe('0px');
    } finally {
      restore();
    }
  }, 30000);

  it('a saved List choice still wins on a phone', async () => {
    localStorage.setItem('og-sim/item-view', 'list');
    const restore = asPhone();
    try {
      await start();
      await waitFor(() => expect(screen.getByRole('radio', { name: 'List view' }).getAttribute('aria-checked')).toBe('true'));
    } finally {
      restore();
    }
  }, 30000);

  it('on wide screens the list stays in its own column', async () => {
    await start().catch(() => {});
    const items = document.querySelector('.build-items')!;
    expect(items.querySelector('[aria-label="Search items"]')).toBeTruthy();
  }, 30000);
});
