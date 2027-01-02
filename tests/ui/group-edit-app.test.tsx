// @vitest-environment jsdom
/** Several selected items in the Build tab's bag: arrows move them together, and a move that won't fit is refused. */
import { join } from 'node:path';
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
import { DEFAULT_SETTINGS, setSettings } from '../../src/ui/settings';

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  setSettings({ ...DEFAULT_SETTINGS });
});
const ptr = (el: Element, type: string) => fireEvent(el, new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 0, clientY: 0, button: 0 }));
const start = async () => {
  const store = browserStore(localStorage);
  await store.writeAccount('version: 4\nheroes: [{ id: erwen, stars: 9 }]\n');
  await store.writeBuild('bows', 'version: 4\nhero: erwen\nplacements: []\n');
  lastBuild.set('bows');
  render(<App store={store} />);
  await screen.findByLabelText('Hero for this build', {}, { timeout: 10000 });
};
const pick = (name: string) => {
  fireEvent.change(screen.getByLabelText('Search items'), { target: { value: name } });
  const row = [...document.querySelectorAll('.list-row')].find((r) => r.querySelector('.name')?.textContent === name)!;
  ptr(row, 'pointerdown');
  ptr(row, 'pointerup');
  fireEvent.click(row);
};
const grid = () => screen.getByRole('grid', { name: 'Backpack' });
const cellsOf = (name: string) => [...grid().querySelectorAll<HTMLElement>('.item-cell')].filter((c) => c.title.startsWith(name));
const spots = (name: string) => cellsOf(name).map((c) => `${c.style.left},${c.style.top}`).sort();
const shifted = (s: string[], dx: number) => s.map((p) => p.split(',').map((v, i) => `${parseFloat(v) + (i === 0 ? dx : 0)}px`).join(',')).sort();

describe('several selected items in the bag', () => {
  it('arrows move them together; a move off the bag is refused with a message', async () => {
    await start();
    pick('Rock');
    pick("Hunter's Bow");
    fireEvent.click(cellsOf('Rock')[0]!, { ctrlKey: true });
    expect(screen.getByText(/2 items selected/)).toBeTruthy();
    // Both show in the details, side by side, without a pin (Discord suggestion, 2027-01-02).
    expect(document.querySelectorAll('.item-dock.compare > .item-drawer')).toHaveLength(2);
    expect(document.querySelector('.item-dock .idr-pin.on')).toBeNull();
    const rock = spots('Rock');
    const bow = spots("Hunter's Bow");
    fireEvent.keyDown(grid(), { key: 'ArrowRight' });
    expect(spots('Rock')).toEqual(shifted(rock, 40));
    expect(spots("Hunter's Bow")).toEqual(shifted(bow, 40));
    // The rock went in first, at the top: up is off the bag, so nothing moves.
    const before = [spots('Rock'), spots("Hunter's Bow")];
    fireEvent.keyDown(grid(), { key: 'ArrowUp' });
    expect([spots('Rock'), spots("Hunter's Bow")]).toEqual(before);
    expect(document.body.textContent).toMatch(/Can't move the selected items there/);
    expect(screen.getByText(/2 items selected/)).toBeTruthy();
  }, 30000);

  it('more than two picked one by one are compared two at a time, with arrows; a box drawn around them is a group to move', async () => {
    await start();
    pick('Rock');
    pick("Hunter's Bow");
    pick('Boulder');
    fireEvent.click(cellsOf('Rock')[0]!);
    fireEvent.click(cellsOf("Hunter's Bow")[0]!, { ctrlKey: true });
    fireEvent.click(cellsOf('Boulder')[0]!, { ctrlKey: true });
    const shown = () => [...document.querySelectorAll('.item-dock.compare > .item-drawer h2')].map((n) => n.textContent);
    const before = () => screen.getByRole<HTMLButtonElement>('button', { name: 'The item before' });
    const next = () => screen.getByRole<HTMLButtonElement>('button', { name: 'The next item' });
    expect(shown()).toEqual(["Hunter's Bow", 'Boulder']);
    expect([before().disabled, next().disabled]).toEqual([false, true]);
    fireEvent.click(before());
    expect(shown()).toEqual(['Rock', "Hunter's Bow"]);
    expect([before().disabled, next().disabled]).toEqual([true, false]);
    // Copies of all three are a group to move: no comparing.
    ctrl('d');
    expect(screen.queryByRole('button', { name: 'The next item' })).toBeNull();
  }, 30000);

  const ctrl = (k: string) => act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: k, ctrlKey: true, bubbles: true })));
  const cellPos = (el: HTMLElement) => ({ x: parseFloat(el.style.left) / 40, y: parseFloat(el.style.top) / 40 });

  it('Ctrl+D puts the copy next to the item it copies, not in the first free spot', async () => {
    await start();
    pick('Rock');
    // Move the rock away from the corner, then copy it.
    for (let i = 0; i < 4; i++) fireEvent.keyDown(grid(), { key: 'ArrowRight' });
    fireEvent.keyDown(grid(), { key: 'ArrowDown' });
    const [orig] = cellsOf('Rock').map(cellPos);
    ctrl('d');
    const all = cellsOf('Rock').map(cellPos);
    expect(all).toHaveLength(2);
    const copy = all.find((c) => c.x !== orig!.x || c.y !== orig!.y)!;
    expect(Math.abs(copy.x - orig!.x) + Math.abs(copy.y - orig!.y)).toBe(1);
  }, 30000);

  it('with several selected, each copy goes next to its own original', async () => {
    await start();
    pick('Rock');
    pick('Rock');
    // Two rocks side by side at the top-left (the second one selected); Shift+click adds the first, the pair
    // moves as a group to the middle, then both are copied.
    fireEvent.click(cellsOf('Rock')[0]!, { ctrlKey: true });
    expect(screen.getByText(/2 items selected/)).toBeTruthy();
    for (let i = 0; i < 3; i++) fireEvent.keyDown(grid(), { key: 'ArrowRight' });
    fireEvent.keyDown(grid(), { key: 'ArrowDown' });
    const origs = cellsOf('Rock').map(cellPos);
    ctrl('d');
    const all = cellsOf('Rock').map(cellPos);
    expect(all).toHaveLength(4);
    const copies = all.filter((c) => !origs.some((o) => o.x === c.x && o.y === c.y));
    expect(copies).toHaveLength(2);
    for (const c of copies) expect(Math.min(...origs.map((o) => Math.abs(c.x - o.x) + Math.abs(c.y - o.y)))).toBe(1);
  }, 30000);

  it('Escape lets go of the selection wherever the focus is, and Shift+click focuses the bag for the keys', async () => {
    await start();
    pick('Rock');
    pick('Rock');
    // Focus somewhere else (a button), then Shift+click: Delete-type keys should reach the bag.
    (document.querySelector('button') as HTMLButtonElement).focus();
    fireEvent.click(cellsOf('Rock')[0]!, { ctrlKey: true });
    expect(screen.getByText(/2 items selected/)).toBeTruthy();
    await act(() => new Promise((r) => setTimeout(r, 5)));
    expect(document.activeElement).toBe(grid());
    // Escape from outside the bag (focus on a button) still lets go.
    (document.querySelector('button') as HTMLButtonElement).focus();
    act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(screen.queryByText(/items selected/)).toBeNull();
    expect(grid().querySelectorAll('.item-cell.selected')).toHaveLength(0);
  }, 30000);
});
