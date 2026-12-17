// @vitest-environment jsdom
/**
 * The Item box on the wide Build page opens over the left side, never over the item list or the bag, and placing an
 * item doesn't open its details (user, 2026-12-14).
 */
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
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
import { setSettings } from '../../src/ui/settings';
import { FLOAT_GAP, floatBox, sameBox } from '../../src/ui/itemFloat';

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  setSettings({ itemClick: 'place', itemDetails: 'hover' });
});

const rect = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });

describe('where the Item box floats', () => {
  it('over the sidebar and the left column, from the column top to the screen bottom, ending before the bag', () => {
    const b = floatBox(rect(0, 53, 200, 1000), rect(216, 160, 452, 990), rect(464, 160, 1028, 990), 1000);
    expect(b).toEqual({ left: FLOAT_GAP, top: 160, width: 464 - FLOAT_GAP - FLOAT_GAP, height: 1000 - FLOAT_GAP - 160 });
    expect(b.left + b.width).toBeLessThan(464);
  });

  it('with the sidebar hidden, just over the left column', () => {
    const b = floatBox(null, rect(16, 160, 252, 990), rect(264, 160, 828, 990), 900);
    expect(b.left).toBe(16 + FLOAT_GAP);
    expect(b.left + b.width).toBe(264 - FLOAT_GAP);
    expect(b.height).toBe(900 - FLOAT_GAP - 160);
  });

  it('never a negative size', () => {
    const b = floatBox(null, rect(500, 990, 600, 1000), rect(400, 160, 800, 990), 900);
    expect(b.width).toBe(0);
    expect(b.height).toBe(0);
    expect(sameBox(b, { ...b })).toBe(true);
    expect(sameBox(b, { ...b, top: 1 })).toBe(false);
  });

  it('the stylesheet pins it in place on wide screens and no longer puts it over the Items box', () => {
    const css = readFileSync(join(ROOT, 'src/ui/styles.css'), 'utf8');
    expect(css).toMatch(/\.main\.build\.slim-left > \.item-float \{ position: fixed;/);
    expect(css).not.toMatch(/\.main\.build\.slim-left > \.item-float \{ grid-column: 3;/);
    expect(css).not.toMatch(/peek-list/);
  });
});

describe('placing an item', () => {
  const start = async (build = 'version: 4\nhero: erwen\nplacements: []\n') => {
    const store = browserStore(localStorage);
    await store.writeAccount('version: 4\nheroes: [{ id: erwen, stars: 9 }]\n');
    await store.writeBuild('bows', build);
    lastBuild.set('bows');
    render(<App store={store} />);
    await screen.findByLabelText('Hero for this build', {}, { timeout: 10000 });
  };
  const row = (name: string) => {
    fireEvent.change(screen.getByLabelText('Search items'), { target: { value: name } });
    return [...document.querySelectorAll<HTMLElement>('.list-row')].find((r) => r.querySelector('.name')?.textContent === name)!;
  };
  const cellsOf = (name: string) => [...screen.getByRole('grid', { name: 'Backpack' }).querySelectorAll<HTMLElement>('.item-cell')].filter((c) => c.title.startsWith(name));
  const details = () => document.querySelector('[aria-label="Item details"]');
  const ptr = (el: Element, type: string, x: number, y: number) => fireEvent(el, new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
  const wait = (ms: number) => act(() => new Promise((r) => setTimeout(r, ms)));

  it('clicking a list row puts it in the bag without opening its details; clicking it in the bag later does', async () => {
    await start('version: 4\nhero: erwen\nplacements: [{ id: r1, item: rock, x: 7, y: 5 }]\n');
    const r = row("Hunter's Bow");
    fireEvent.mouseEnter(r);
    fireEvent.click(r);
    await wait(450);
    expect(cellsOf("Hunter's Bow").length).toBeGreaterThan(0);
    expect(details()).toBeNull();
    // Hovering it in the bag later shows it (the pointer came from the list, not from a drop on it).
    fireEvent.mouseLeave(r);
    fireEvent.mouseEnter(cellsOf("Hunter's Bow")[0]!);
    expect(details()?.textContent).toMatch(/Hunter's Bow/);
    fireEvent.mouseLeave(cellsOf("Hunter's Bow")[0]!);
    // Selecting another item and then it again: its details show and stay.
    fireEvent.click(cellsOf('Rock')[0]!);
    expect(details()?.textContent).toMatch(/Rock/);
    fireEvent.click(cellsOf("Hunter's Bow")[0]!);
    expect(details()?.textContent).toMatch(/Hunter's Bow/);
  }, 30000);

  it('dragging an item from the list into the bag: no details on release, even with the pointer on it', async () => {
    await start();
    const r = row('Rock');
    const grid = screen.getByRole('grid', { name: 'Backpack' });
    ptr(r, 'pointerdown', 5, 5);
    ptr(grid, 'pointermove', 45, 45);
    ptr(grid, 'pointerup', 45, 45);
    expect(cellsOf('Rock')).toHaveLength(1);
    fireEvent.mouseEnter(cellsOf('Rock')[0]!);
    await wait(50);
    expect(details()).toBeNull();
    // Once the pointer has left it, hovering it shows its details as usual.
    fireEvent.mouseLeave(cellsOf('Rock')[0]!);
    fireEvent.mouseEnter(cellsOf('Rock')[0]!);
    expect(details()?.textContent).toMatch(/Rock/);
  }, 30000);

  it('hovering a list row still shows its details', async () => {
    await start();
    fireEvent.mouseEnter(row('Rock'));
    await wait(450);
    expect(details()?.textContent).toMatch(/Rock/);
  }, 30000);
});
