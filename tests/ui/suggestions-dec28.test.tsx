// @vitest-environment jsdom
/** The player suggestions of 2026-12-27 and 28: game mode on a build, the bag / items border, the haste switch, the hero window, phones. */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadGameDataFromDir, readDataDir } from '../../src/engine/loader-node';
import { gameModeOf } from '../../src/engine/saves';
import { cooldownWithHaste } from '../../src/engine/stats';
import { goTo } from './nav';

const ROOT = join(__dirname, '..', '..');
vi.mock('../../src/ui/api', () => ({
  fetchSnapshot: vi.fn(async () => ({ data: readDataDir(join(ROOT, 'data')), profile: null, layouts: [] })),
  downloadText: vi.fn(),
  saveManualEntry: vi.fn(),
  deleteManualEntry: vi.fn(),
}));
import { App } from '../../src/ui/App';
import { imageUrl } from '../../src/ui/staticData';
import { ColumnDrag, itemsWidth, MIN_BAG } from '../../src/ui/components/ColumnDrag';
import { Sidebar, versionText } from '../../src/ui/components/Sidebar';
import { plainText } from '../../src/ui/keywordIcons';
import { browserStore, lastBuild } from '../../src/ui/saves';
import { MIN_ITEMS } from '../../src/ui/settings';

const data = loadGameDataFromDir(join(ROOT, 'data')).data;
const hadMedia = window.matchMedia;
afterEach(() => {
  cleanup();
  window.matchMedia = hadMedia;
});
beforeEach(() => localStorage.clear());
const phone = () => {
  window.matchMedia = ((q: string) => ({ matches: q.includes('max-width: 820px'), media: q, addEventListener: () => {}, removeEventListener: () => {} })) as never;
};

async function start() {
  const store = browserStore(localStorage);
  await store.writeAccount('version: 13\nheroes: [{ id: erwen, stars: 9 }]\n');
  await store.writeBuild('arena one', 'version: 13\nhero: erwen\nplacements: []\ngame_mode: arena\n');
  await store.writeBuild('bows', 'version: 13\nhero: erwen\nplacements: [{ id: b1, item: hunters_bow, x: 0, y: 0 }]\n');
  await store.writeBuild('raid one', 'version: 13\nhero: erwen\nplacements: []\ngame_mode: raid\n');
  lastBuild.set('bows');
  render(<App store={store} />);
  return store;
}
const loaded = () => screen.findByLabelText('Hero for this build', {}, { timeout: 15000 });

describe('the game mode of a saved build', () => {
  const rows = () => within(screen.getByRole('listbox', { name: 'Saved builds' })).getAllByRole('option').map((r) => r.querySelector('.picker-name')!.textContent).slice(1);
  const openList = () => fireEvent.click(document.querySelector('.picker-button')!);

  it("lists the open mode's builds first and each other mode's under its own heading", async () => {
    await start();
    await loaded();
    openList();
    await waitFor(() => expect(screen.getAllByTitle(/^Made for/)).toHaveLength(2));
    expect(rows()).toEqual(['arena one', 'raid one', 'bows']);
    goTo('Build', 'Raid');
    if (!screen.queryByRole('listbox', { name: 'Saved builds' })) openList();
    expect(rows()).toEqual(['raid one', 'arena one', 'bows']);
    expect([...document.querySelectorAll('.picker-heading')].map((h) => h.textContent)).toEqual(['Made for Raid', 'Made for Arena', 'Any mode']);
  }, 30000);

  it('can be changed without renaming, and stays when the build is saved again', async () => {
    const store = await start();
    await loaded();
    openList();
    fireEvent.click(screen.getByRole('button', { name: 'Rename bows' }));
    const ask = within(screen.getByRole('dialog', { name: 'Rename "bows"' }));
    expect(ask.getByRole('radio', { name: 'Any mode' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(ask.getByRole('radio', { name: 'Double Up' }));
    fireEvent.click(ask.getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect(gameModeOf(await store.readBuild('bows'))).toBe('double_up'));
    // Changed and saved again: still for Double Up.
    fireEvent.change(screen.getByLabelText('Hero for this build'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Save "bows"?' })).getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect(await store.readBuild('bows')).not.toMatch(/hero: erwen/));
    expect(gameModeOf(await store.readBuild('bows'))).toBe('double_up');
  }, 30000);
});

describe('the border between the bag and the items', () => {
  it('never makes a box too narrow', () => {
    expect(itemsWidth(700, 1400)).toBe(700);
    expect(itemsWidth(50, 1400)).toBe(MIN_ITEMS);
    expect(itemsWidth(2000, 1400)).toBe(1400 - MIN_BAG);
  });
  it('is dragged with the mouse, moved with the arrows and put back with a double click', () => {
    const onWidth = vi.fn();
    render(<ColumnDrag room={() => ({ room: 1400, items: 600 })} onWidth={onWidth} />);
    const border = screen.getByRole('separator');
    const at = (type: 'pointerDown' | 'pointerMove' | 'pointerUp', x: number) => fireEvent(border, new MouseEvent(type.toLowerCase(), { bubbles: true, clientX: x, button: 0 }));
    at('pointerDown', 800);
    at('pointerMove', 700);
    expect(onWidth).toHaveBeenLastCalledWith(700);
    at('pointerUp', 700);
    at('pointerMove', 500);
    expect(onWidth).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(border, { key: 'ArrowRight' });
    expect(onWidth).toHaveBeenLastCalledWith(584);
    fireEvent.doubleClick(border);
    expect(onWidth).toHaveBeenLastCalledWith(null);
  });
});

it('Haste for a while adds to the Haste an item already has, down to the shortest cooldown', () => {
  // 2s at +25% is 1.6s; 35% more makes +60%.
  expect(cooldownWithHaste(2, 1.6, 35)).toBeCloseTo(2 / 1.6);
  expect(cooldownWithHaste(2, 1.6, 900, 0.5)).toBe(0.5);
  expect(cooldownWithHaste(2, 0, 35)).toBe(0);
});

it("an item boosted for a while shows its faster cooldown", async () => {
  const store = browserStore(localStorage);
  await store.writeAccount('version: 13\nheroes: [{ id: erwen, stars: 9 }]\n');
  await store.writeBuild('b', 'version: 13\nhero: erwen\ngear: { weapon: null, shield: { id: celestial_shield, rarity: legendary, tier: 0, level: 0 }, rings: [], gloves: [] }\nplacements: [{ id: s1, item: celestial_shield, x: 0, y: 0 }, { id: b1, item: hunters_bow, x: 4, y: 0 }]\n');
  lastBuild.set('b');
  render(<App store={store} />);
  await loaded();
  fireEvent.click(document.querySelector('.bag .item-cell[title^="Hunter"]')!);
  const boost = document.querySelector<HTMLElement>('.idr-boost')!;
  const [now, boosted] = [...boost.textContent!.matchAll(/([\d.]+)s/g)].map((m) => Number(m[1]));
  expect(boosted).toBeLessThan(now!);
  // Nothing to switch: the time is right there (Discord suggestion, 2026-12-28).
  expect(within(boost).queryByRole('button')).toBeNull();
  expect(within(boost).queryByRole('switch')).toBeNull();
}, 30000);

it("the marks of the game's own emphasis never show", () => {
  expect(plainText('Every 2s: Lose _x_ HP')).toBe('Every 2s: Lose x HP');
  expect(plainText('snake_case stays')).toBe('snake_case stays');
});

describe('heroes', () => {
  it('have a picture for each skill whose file is there, and the text says x% like the game', () => {
    const icons = [...data.heroes.values()].flatMap((h) => h.skills.map((s) => (s as { icon?: string }).icon)).filter((i): i is string => !!i);
    expect(icons.length).toBeGreaterThanOrEqual(40);
    for (const i of icons) expect(imageUrl(i), i).toBeTruthy();
    expect(data.heroes.get('bjorn')!.skills[1]!.text).toMatch(/deal x% DMG/);
  });
  it('their window has Blessings and Skills in boxes of their own, with no skill links to pick', async () => {
    await start();
    await loaded();
    goTo('Profile');
    fireEvent.click(screen.getByRole('button', { name: 'Open Erwen' }));
    const win = screen.getByRole('dialog', { name: 'Erwen' });
    expect(win.querySelectorAll('.hero-part')).toHaveLength(2);
    expect(win.querySelectorAll('.hero-skill img').length).toBeGreaterThanOrEqual(2);
    expect(within(win).queryByText(/Skill links/i)).toBeNull();
  }, 30000);
});

describe('phones', () => {
  it('list the blessing slots on the page, have a trash can by the storage, and change mode on the Opponent step', async () => {
    phone();
    await start();
    const step = async (name: RegExp) => fireEvent.click(await within(await waitFor(() => document.querySelector<HTMLElement>('nav.steps') ?? Promise.reject(new Error('no steps')), { timeout: 15000 })).findByRole('button', { name }));
    await step(/Hero/);
    expect(document.querySelectorAll('.blessing-slots.on-page .blessing-slot')).toHaveLength(5);
    await step(/Items/);
    expect(document.querySelector('.storage-slot .bin')).toBeTruthy();
    await step(/Opponent/);
    const modes = within(screen.getByRole('radiogroup', { name: 'Game mode' }));
    fireEvent.click(modes.getByRole('radio', { name: 'Raid' }));
    expect(modes.getByRole('radio', { name: 'Raid' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('region', { name: 'Raid boss' })).toBeTruthy();
  }, 30000);
});

it('the sidebar says when the simulator was last updated', () => {
  const tools = { onExport: () => {}, exportTitle: '', onImport: () => {}, onSettings: () => {} };
  render(<Sidebar section="chapter" mode="chapter" page="bag" onGo={() => {}} tools={tools} onHide={() => {}} version="2026-12-28" />);
  expect(screen.getByText('Updated 28 Dec 2026')).toBeTruthy();
  cleanup();
  render(<Sidebar section="chapter" mode="chapter" page="bag" onGo={() => {}} tools={tools} onHide={() => {}} version="2026-12-28" versionNumber={47} />);
  expect(screen.getByText('v47 · Updated 28 Dec 2026')).toBeTruthy();
  expect(versionText('2027-01-02')).toBe('2 Jan 2027');
});
