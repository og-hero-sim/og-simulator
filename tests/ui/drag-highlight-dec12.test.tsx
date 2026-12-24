// @vitest-environment jsdom
/**
 * Feedback of 2026-12-12: while an item is dragged over the bag, the items under it aren't highlighted and show no
 * dots; only the held item's own dots (where it would land) are drawn.
 */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readDataDir } from '../../src/engine/loader-node';

const ROOT = join(__dirname, '..', '..');
vi.mock('../../src/ui/api', () => ({
  fetchSnapshot: vi.fn(async () => ({ data: readDataDir(join(ROOT, 'data')), profile: null, layouts: [] })),
  downloadText: vi.fn(),
  saveManualEntry: vi.fn(),
  deleteManualEntry: vi.fn(),
}));
import { App } from '../../src/ui/App';
import { browserStore, lastBuild } from '../../src/ui/saves';
import { DEFAULT_SETTINGS, setSettings } from '../../src/ui/settings';

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  setSettings({ ...DEFAULT_SETTINGS });
});
const ptr = (el: Element, type: string, x: number, y: number) => fireEvent(el, new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
const grid = () => screen.getByRole('grid', { name: 'Backpack' });
const cellsOf = (name: string) => [...grid().querySelectorAll<HTMLElement>('.item-cell')].filter((c) => c.title.startsWith(name));
const itemDots = () => grid().querySelectorAll('.dot:not(.drop-dot)').length;

describe('dragging over other items', () => {
  it("doesn't show the dots or hover highlight of the item under the held one", async () => {
    const store = browserStore(localStorage);
    await store.writeAccount('version: 10\nheroes: [{ id: erwen, stars: 9 }]\n');
    await store.writeBuild('b', 'version: 10\nhero: erwen\nplacements:\n  - { id: w, item: widow_spider, x: 0, y: 0 }\n  - { id: r, item: rock, x: 5, y: 0 }\n');
    lastBuild.set('b');
    render(<App store={store} />);
    await screen.findByLabelText('Hero for this build', {}, { timeout: 10000 });

    // Not dragging: hovering the spider shows its dots.
    fireEvent.mouseEnter(cellsOf('Widow Spider')[0]!);
    expect(itemDots()).toBeGreaterThan(0);
    expect(cellsOf('Widow Spider')[0]!.className).toMatch(/hovered/);
    fireEvent.mouseLeave(cellsOf('Widow Spider')[0]!);

    // Dragging the rock over the spider: nothing of the spider's is highlighted.
    ptr(cellsOf('Rock')[0]!, 'pointerdown', 5 * 40 + 5, 5);
    ptr(grid(), 'pointermove', 40 + 20, 20);
    fireEvent.mouseEnter(cellsOf('Widow Spider')[0]!);
    const during = { dots: itemDots(), hovered: cellsOf('Widow Spider').some((c) => /hovered|touched/.test(c.className)) };
    ptr(grid(), 'pointerup', 7 * 40 + 20, 5 * 40 + 20);
    expect(during).toEqual({ dots: 0, hovered: false });
  }, 30000);
});
