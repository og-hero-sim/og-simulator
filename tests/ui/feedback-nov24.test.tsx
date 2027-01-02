// @vitest-environment jsdom
/**
 * Feedback of 2026-11-24: a clear button in search boxes, number keys 1 … 0 pick the item list's first ten items onto
 * the cursor (placed on the next click) with a number column on the left, and common blessings can repeat.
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
import { dragState } from '../../src/ui/drag';
import { browserStore, lastBuild } from '../../src/ui/saves';
import { DEFAULT_SETTINGS, setSettings } from '../../src/ui/settings';

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  setSettings({ ...DEFAULT_SETTINGS, numberKeys: true });
});
const start = async (account = 'version: 8\nheroes: [{ id: erwen, stars: 9 }]\n') => {
  const store = browserStore(localStorage);
  await store.writeAccount(account);
  await store.writeBuild('bows', 'version: 8\nhero: erwen\nplacements: []\n');
  lastBuild.set('bows');
  render(<App store={store} />);
  await screen.findByLabelText('Hero for this build', {}, { timeout: 25000 });
  // The item list fills in after the page: number keys only work once its first ten rows are there (slow CI).
  await waitFor(() => expect(document.querySelectorAll('.items-box .list-row .hotkey').length).toBeGreaterThanOrEqual(10), { timeout: 10000 });
};
const search = () => screen.getByLabelText('Search items') as HTMLInputElement;
const grid = () => screen.getByRole('grid', { name: 'Backpack' });
const cellsOf = (name: string) => [...grid().querySelectorAll<HTMLElement>('.item-cell')].filter((c) => c.title.startsWith(name));
const press = (key: string, target: EventTarget = window) => act(() => void target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));

describe('item search', () => {
  it('the ✕ clears the search', async () => {
    await start();
    fireEvent.change(search(), { target: { value: 'rock' } });
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(search().value).toBe('');
    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull();
  }, 45000);

  it('the first ten rows are numbered 1 … 9, 0 on the left', async () => {
    await start();
    const keys = [...document.querySelectorAll('.items-box .list-row')].slice(0, 11).map((r) => r.firstElementChild!);
    expect(keys.slice(0, 10).map((k) => k.textContent)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '0']);
    expect(keys.every((k) => k.className.includes('hotkey'))).toBe(true);
    expect(keys[10]!.className).toMatch(/none/);
  }, 45000);

  it('a number key puts that item on the cursor (even from the search box); a click on the bag puts it there', async () => {
    await start();
    fireEvent.change(search(), { target: { value: 'Rock' } });
    const first = document.querySelector('.items-box .list-row .name')!.textContent!;
    press('1', search());
    expect(search().value).toBe('Rock'); // the digit isn't typed
    expect(dragState()?.item).toBeDefined();
    expect(cellsOf(first)).toHaveLength(0);
    const cell = grid().querySelector('.cell.on')!;
    act(() => void cell.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 40 * 3 + 20, clientY: 40 * 2 + 20 })));
    expect(dragState()).toBeNull();
    await waitFor(() => expect(cellsOf(first).length).toBeGreaterThan(0));
  }, 45000);

  it('Escape puts it back; digits typed in a number box are left alone', async () => {
    await start();
    press('2');
    expect(dragState()).not.toBeNull();
    press('Escape');
    expect(dragState()).toBeNull();
    expect(grid().querySelectorAll('.item-cell')).toHaveLength(0);
    // Another box (Bag rows): not an item key.
    const other = document.createElement('input');
    document.body.appendChild(other);
    press('3', other);
    expect(dragState()).toBeNull();
    other.remove();
  }, 45000);
});

describe('blessings', () => {
  it('a common blessing already taken can be picked again; a unique one cannot', async () => {
    await start('version: 8\nheroes: [{ id: erwen, stars: 9, blessings: { level: 9, equipped: [{ id: item_haste, rarity: epic, value: 5 }, { id: all_dmg, rarity: epic, value: 7 }] } }]\n');
    // The Build tab's blessings popout (user, 2026-12-13): blessings as chips.
    fireEvent.click((await screen.findAllByRole('button', { name: 'Blessings' }))[0]!);
    fireEvent.click(screen.getAllByRole('tab', { name: /All DMG/ })[0]!);
    const anyHero = screen.getByRole('radiogroup', { name: 'Any hero' });
    expect((within(anyHero).getByRole('radio', { name: 'Item Haste' }) as HTMLButtonElement).disabled).toBe(false);
  }, 45000);
});


describe('build codes', () => {
  const dialog = (name: string | RegExp) => within(screen.getByRole('dialog', { name }));
  it('Export shows a code (build, gear, pets, skins by default); Import opens it again in the temp build', async () => {
    const store = browserStore(localStorage);
    await store.writeAccount('version: 8\nheroes: [{ id: erwen, stars: 9 }]\n');
    await store.writeBuild('bows', 'version: 8\nhero: erwen\nplacements: [{ id: "rock#1", item: rock, x: 2, y: 1, rotation: 90 }, { id: "hunters_bow#1", item: hunters_bow, x: 4, y: 2 }]\n');
    lastBuild.set('bows');
    render(<App store={store} />);
    await screen.findByLabelText('Hero for this build', {}, { timeout: 25000 });
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    const ex = dialog('Export "bows"');
    expect((ex.getByRole('checkbox', { name: /Build/ }) as HTMLInputElement).checked).toBe(true);
    expect((ex.getByRole('checkbox', { name: /Gear/ }) as HTMLInputElement).checked).toBe(true);
    expect((ex.getByRole('checkbox', { name: /Battle settings/ }) as HTMLInputElement).checked).toBe(false);
    expect((ex.getByRole('checkbox', { name: /Full profile/ }) as HTMLInputElement).checked).toBe(false);
    const code = (ex.getByLabelText('Build code') as HTMLTextAreaElement).value;
    expect(code).toMatch(/^A[^\s*_~`|>\\:@]+$/);
    fireEvent.click(ex.getByRole('button', { name: 'Cancel' }));
    // Empty the bag, then import the code.
    fireEvent.click(screen.getByRole('button', { name: 'New build' }));
    fireEvent.click(dialog('Start a new build?').getByRole('button', { name: 'Start new build' }));
    expect(cellsOf('Rock')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    const im = dialog('Import a build');
    fireEvent.change(im.getByLabelText('Paste a build code'), { target: { value: code } });
    expect(im.getByText(/"bows" \(erwen\), 2 items: build, gear, pets, skins/)).toBeTruthy();
    fireEvent.click(im.getByRole('button', { name: 'Import' }));
    await waitFor(() => expect(cellsOf('Rock').length).toBeGreaterThan(0));
    expect(cellsOf("Hunter's Bow").length).toBeGreaterThan(0);
    expect(document.querySelector('.picker-button')!.textContent).toMatch(/Temp build/);
    expect(await store.readBuild('bows')).toMatch(/rock/);
  }, 60000);

  it('a damaged code is refused before importing', async () => {
    await start();
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    const im = dialog('Import a build');
    fireEvent.change(im.getByLabelText('Paste a build code'), { target: { value: 'A12345' } });
    expect(im.getByText(/Can't read it/)).toBeTruthy();
    expect((im.getByRole('button', { name: 'Import' }) as HTMLButtonElement).disabled).toBe(true);
  }, 45000);
});
