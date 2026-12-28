// @vitest-environment jsdom
/**
 * Feedback of 2026-11-06: copies keep their rotation, changing a gear piece changes the Gear box too, New build can
 * copy the open build, Shift works from an item (a click toggles it, a drag draws the box), and the Bag box no
 * longer shows the cell count.
 */
import { join } from 'node:path';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
const ptr = (el: Element, type: string, x: number, y: number, extra: MouseEventInit = {}) =>
  fireEvent(el, new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, ...extra }));
const ACCOUNT = 'version: 8\nheroes: [{ id: erwen, stars: 9 }]\n';
const start = async (build = 'version: 8\nhero: erwen\nplacements: []\n') => {
  const store = browserStore(localStorage);
  await store.writeAccount(ACCOUNT);
  await store.writeBuild('bows', build);
  lastBuild.set('bows');
  render(<App store={store} />);
  await screen.findByLabelText('Hero for this build', {}, { timeout: 25000 });
  return store;
};
const grid = () => screen.getByRole('grid', { name: 'Backpack' });
const cellsOf = (name: string) => [...grid().querySelectorAll<HTMLElement>('.item-cell')].filter((c) => c.title.startsWith(name));
/** Each placed item's footprint (cells relative to its top-left), by instance id. */
const shapes = () => {
  const by = new Map<string, { x: number; y: number }[]>();
  for (const c of grid().querySelectorAll<HTMLElement>('.item-cell')) {
    const list = by.get(c.dataset.item!) ?? [];
    list.push({ x: parseFloat(c.style.left), y: parseFloat(c.style.top) });
    by.set(c.dataset.item!, list);
  }
  return [...by.entries()].map(([id, cs]) => {
    const x0 = Math.min(...cs.map((c) => c.x));
    const y0 = Math.min(...cs.map((c) => c.y));
    return { id, shape: cs.map((c) => `${c.x - x0},${c.y - y0}`).sort().join(' ') };
  });
};
const key = (k: string) => act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: k, ctrlKey: true, bubbles: true })));

describe('feedback 2026-11-06', () => {
  it('Ctrl+D: the copy is turned like the original', async () => {
    await start('version: 8\nhero: erwen\nplacements: [{ id: "hunters_bow#1", item: hunters_bow, x: 0, y: 0, rotation: 90 }]\n');
    fireEvent.click(cellsOf("Hunter's Bow")[0]!);
    key('d');
    const s = shapes();
    expect(s).toHaveLength(2);
    expect(s[1]!.shape).toBe(s[0]!.shape);
  }, 45000);

  it('changing a placed gear piece changes the Gear box too, not only the bag', async () => {
    await start('version: 8\nhero: erwen\ngear: { weapon: { id: spiral_spear, rarity: common, tier: 0, level: 1 } }\nplacements: [{ id: "spiral_spear#1", item: spiral_spear, x: 0, y: 0 }]\n');
    const select = screen.getByLabelText('weapon 1') as HTMLSelectElement;
    expect(select.value).toBe('spiral_spear');
    fireEvent.change(select, { target: { value: 'elderwood_bow' } });
    await waitFor(() => expect(cellsOf('Elderwood Bow').length).toBeGreaterThan(0));
    expect(cellsOf('Spiral Spear')).toHaveLength(0);
    expect((screen.getByLabelText('weapon 1') as HTMLSelectElement).value).toBe('elderwood_bow');
  }, 45000);

  it('New build can copy the open build (unsaved changes included) in the temp build; the saved one stays', async () => {
    const store = await start('version: 8\nhero: erwen\nplacements: [{ id: "rock#1", item: rock, x: 0, y: 0 }]\n');
    // An unsaved change: a second rock.
    fireEvent.click(cellsOf('Rock')[0]!);
    key('d');
    expect(cellsOf('Rock')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'New build' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Start a new build?' }));
    // In this order, the last one green and the one before it red (owner, 2026-12-28).
    const buttons = dialog.getAllByRole('button');
    expect(buttons.map((b) => b.textContent)).toEqual(['Cancel', 'Copy this build', 'Start without saving', 'Save and start']);
    expect(buttons.map((b) => b.className)).toEqual(['', '', 'danger', 'primary go']);
    fireEvent.click(buttons[1]!);
    expect(cellsOf('Rock')).toHaveLength(2);
    expect(document.querySelector('.picker-button')!.textContent).toMatch(/Temp build/);
    expect(await store.readBuild('bows')).not.toMatch(/rock#2/);
    // A plain start is an empty bag.
    fireEvent.click(screen.getByRole('button', { name: 'New build' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Start a new build?' })).getByRole('button', { name: 'Start new build' }));
    expect(cellsOf('Rock')).toHaveLength(0);
  }, 45000);

  it('Ctrl+click on an item adds it to the selection (or takes it out); Shift+drag draws the selection box, previewed live', async () => {
    await start('version: 8\nhero: erwen\nplacements: [{ id: "rock#1", item: rock, x: 0, y: 0 }, { id: "rock#2", item: rock, x: 3, y: 0 }]\n');
    const [a] = cellsOf('Rock');
    fireEvent.click(a!);
    const b = cellsOf('Rock').find((c) => c.dataset.item === 'rock#2')!;
    // A real Ctrl+click: press, release, click. No drag starts (user, 2026-12-13: Ctrl adds, not Shift).
    ptr(b, 'pointerdown', 5, 5, { ctrlKey: true });
    expect(document.querySelector('.drag-layer .held, .held-item')).toBeNull();
    act(() => void window.dispatchEvent(new MouseEvent('pointerup', { clientX: 6, clientY: 6, ctrlKey: true })));
    fireEvent.click(b, { ctrlKey: true });
    expect(screen.getByText(/2 items selected/)).toBeTruthy();
    fireEvent.click(cellsOf('Rock').find((c) => c.dataset.item === 'rock#2')!, { ctrlKey: true });
    expect(screen.queryByText(/items selected/)).toBeNull();
    // Shift+drag starting on an item: the box; the items it would take are marked before the release.
    ptr(cellsOf('Rock')[0]!, 'pointerdown', 0, 0, { shiftKey: true });
    expect(grid().querySelector('.box-select')).toBeTruthy();
    act(() => void window.dispatchEvent(new MouseEvent('pointermove', { clientX: 40 * 9, clientY: 40 * 7 })));
    expect(new Set(cellsOf('Rock').filter((c) => c.className.includes('pending-select')).map((c) => c.dataset.item))).toEqual(new Set(['rock#1', 'rock#2']));
    act(() => void window.dispatchEvent(new MouseEvent('pointerup', { clientX: 40 * 9, clientY: 40 * 7 })));
    expect(screen.getByText(/2 items selected/)).toBeTruthy();
    expect(grid().querySelector('.pending-select')).toBeNull();
  }, 45000);

  it('Shift+click two corners selects every item in that rectangle, shown before the second click; a plain click cancels', async () => {
    await start('version: 8\nhero: erwen\nplacements: [{ id: "rock#1", item: rock, x: 0, y: 0 }, { id: "rock#2", item: rock, x: 3, y: 0 }, { id: "rock#3", item: rock, x: 6, y: 3 }]\n');
    const shiftClick = (x: number, y: number) => {
      ptr(grid(), 'pointerdown', x, y, { shiftKey: true });
      act(() => void window.dispatchEvent(new MouseEvent('pointerup', { clientX: x, clientY: y, shiftKey: true })));
    };
    const pend = () => new Set(cellsOf('Rock').filter((c) => c.className.includes('pending-select')).map((c) => c.dataset.item));
    // The tile at x 0: the bag starts one border cell in.
    const at = (cx: number) => (cx + 1) * 40 + 20;
    shiftClick(at(0), at(0));
    expect(screen.getByLabelText('Selection rectangle')).toBeTruthy();
    ptr(grid(), 'pointermove', at(4), at(0));
    expect(pend()).toEqual(new Set(['rock#1', 'rock#2']));
    // A plain click cancels it and selects nothing.
    ptr(grid(), 'pointerdown', at(4), at(0));
    expect(screen.queryByLabelText('Selection rectangle')).toBeNull();
    expect(pend()).toEqual(new Set());
    // Again, then the second corner.
    shiftClick(at(0), at(0));
    ptr(grid(), 'pointermove', at(4), at(1));
    shiftClick(at(4), at(1));
    expect(screen.getByText(/2 items selected/)).toBeTruthy();
    expect(screen.queryByLabelText('Selection rectangle')).toBeNull();
  }, 45000);

  it('"Only items fully in it" (Settings), and Ctrl+Shift for the other choice', async () => {
    await start('version: 8\nhero: erwen\nplacements: [{ id: "rock#1", item: rock, x: 0, y: 0 }, { id: "bow#1", item: hunters_bow, x: 1, y: 0 }]\n');
    const pend = () => new Set([...grid().querySelectorAll<HTMLElement>('.item-cell.pending-select')].map((c) => c.dataset.item));
    const at = (cx: number) => (cx + 1) * 40 + 20;
    // A rectangle over row 0 only: the bow's top tile is in it, its bottom one isn't.
    ptr(grid(), 'pointerdown', at(0), at(0), { shiftKey: true });
    act(() => void window.dispatchEvent(new MouseEvent('pointerup', { clientX: at(0), clientY: at(0), shiftKey: true })));
    ptr(grid(), 'pointermove', at(2), at(0));
    expect(pend()).toEqual(new Set(['rock#1', 'bow#1']));
    ptr(grid(), 'pointerdown', at(2), at(0));
    const { setSettings } = await import('../../src/ui/settings');
    act(() => setSettings({ boxSelect: 'inside' }));
    ptr(grid(), 'pointerdown', at(0), at(0), { shiftKey: true });
    act(() => void window.dispatchEvent(new MouseEvent('pointerup', { clientX: at(0), clientY: at(0), shiftKey: true })));
    ptr(grid(), 'pointermove', at(2), at(0));
    expect(pend()).toEqual(new Set(['rock#1']));
    ptr(grid(), 'pointerdown', at(2), at(0));
    // Ctrl+Shift: the other choice.
    ptr(grid(), 'pointerdown', at(0), at(0), { shiftKey: true, ctrlKey: true });
    act(() => void window.dispatchEvent(new MouseEvent('pointerup', { clientX: at(0), clientY: at(0), shiftKey: true, ctrlKey: true })));
    ptr(grid(), 'pointermove', at(2), at(0));
    expect(pend()).toEqual(new Set(['rock#1', 'bow#1']));
    act(() => setSettings({ boxSelect: 'touch' }));
  }, 45000);

  it("the Bag box doesn't show the cell count (the size menu does)", async () => {
    await start();
    const box = document.querySelector<HTMLElement>('[data-tour="battle.bag"]')!;
    expect(box.textContent).not.toMatch(/\d+ cells/);
    expect(box.textContent).toMatch(/0 placed/);
  }, 45000);
});
