// @vitest-environment jsdom
/** The player suggestions of 2026-12-30 and 31: the build's whole name, gear in a new build, fewer rows on phones. */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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

const hadMedia = window.matchMedia;
afterEach(() => {
  cleanup();
  window.matchMedia = hadMedia;
});
beforeEach(() => localStorage.clear());
const phone = () => {
  window.matchMedia = ((q: string) => ({ matches: q.includes('max-width: 820px'), media: q, addEventListener: () => {}, removeEventListener: () => {} })) as never;
};

const LONG = 'Meow Mage Final Raid with Ice Dogs and the Golden Hammer';
async function start() {
  const store = browserStore(localStorage);
  await store.writeAccount('version: 8\nheroes: [{ id: erwen, stars: 9 }]\n');
  await store.writeBuild(LONG, 'version: 8\nhero: erwen\ngear: { weapon: { id: spiral_spear, rarity: common, tier: 0, level: 1 } }\nplacements: [{ id: "rock#1", item: rock, x: 2, y: 1 }]\n');
  await store.writeBuild('other', 'version: 8\nhero: erwen\nplacements: [{ id: "rock#1", item: rock, x: 0, y: 0 }]\n');
  lastBuild.set(LONG);
  render(<App store={store} />);
  await screen.findByLabelText('Hero for this build', {}, { timeout: 25000 });
}
const cells = (name: string) => document.querySelectorAll(`.item-cell[title^="${name}"]`).length;
const line = (sel: string) => [...document.querySelector(sel)!.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.textContent);

describe('the build bar', () => {
  it('shows the whole name, with only a dot for unsaved changes', async () => {
    await start();
    const button = document.querySelector('.picker-button')!;
    expect(button.querySelector('.name')!.textContent).toBe(LONG);
    fireEvent.click(screen.getByRole('button', { name: /^Place all gear/ }));
    await waitFor(() => expect(within(button as HTMLElement).getByLabelText('Unsaved changes').textContent).toBe('●'));
    expect(button.textContent).not.toMatch(/unsaved/i);
  }, 60000);

  it('on a phone the name has its line to itself, and every button is on the next one', async () => {
    phone();
    await start();
    expect(document.querySelectorAll('.picker-line > button')).toHaveLength(1);
    expect(line('.picker-actions')).toEqual(expect.arrayContaining(['New build', 'Import', 'Export', 'Save']));
  }, 60000);

  it('the switch between names and bag pictures is in the open list', async () => {
    await start();
    expect(screen.queryByRole('radio', { name: 'Build bag pictures' })).toBeNull();
    fireEvent.click(document.querySelector('.picker-button')!);
    fireEvent.click(within(screen.getByRole('listbox', { name: 'Saved builds' })).getByRole('radio', { name: 'Build bag pictures' }));
    expect(document.querySelector('.picker-list.previews')).toBeTruthy();
    // The bags of the builds that aren't open show right away, not only when the list is opened again.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Open other' }).textContent).not.toBe('…'));
  }, 60000);
});

describe('a new build', () => {
  it('has the equipped gear in its bag, and starting over again asks nothing', async () => {
    await start();
    expect(cells('Rock')).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'New build' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Start new build' }));
    await waitFor(() => expect(cells('Rock')).toBe(0));
    expect(cells('Spiral Spear')).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /^Place all gear/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'New build' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(cells('Spiral Spear')).toBeGreaterThan(0);
  }, 60000);
});

describe('phones', () => {
  it('tapping an item stays where it is, so the next one can be tapped', async () => {
    phone();
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    await start();
    scroll.mockClear();
    fireEvent.click(document.querySelector('.items-box .list-row')!);
    await new Promise((r) => setTimeout(r, 30));
    expect(scroll).not.toHaveBeenCalled();
  }, 60000);

  it('the bag size is on the line of the bag buttons', async () => {
    phone();
    await start();
    expect(document.querySelector('.bag-tools select')).toBeTruthy();
    expect(document.querySelector('.bag-foot select')).toBeNull();
  }, 60000);
});
