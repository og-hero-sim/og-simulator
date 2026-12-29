// @vitest-environment jsdom
/** The sidebar (user, 2026-12-12): Profile, the game modes the pages Build / Battle / Optimize, Developer at the bottom. */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readDataDir } from '../../src/engine/loader-node';
import { currentPage, goTo } from './nav';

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

afterEach(cleanup);
beforeEach(() => localStorage.clear());

async function start() {
  const store = browserStore(localStorage);
  await store.writeAccount('version: 4\nheroes: [{ id: erwen, stars: 9 }]\n');
  await store.writeBuild('bows', 'version: 4\nhero: erwen\nplacements: [{ id: b1, item: hunters_bow, x: 0, y: 0 }]\n');
  lastBuild.set('bows');
  render(<App store={store} />);
  await screen.findByLabelText('Hero for this build', {}, { timeout: 10000 });
}
const side = () => within(screen.getByRole('navigation', { name: 'Sections' }));

describe('sidebar', () => {
  it('lists Profile, the modes, the pages once, and Developer at the bottom; no top tabs', async () => {
    await start();
    expect(document.querySelector('.topbar')).toBeNull();
    const names = (list: string) => within(side().getByRole('list', { name: list })).getAllByRole('button').map((b) => b.textContent);
    const rows = [...screen.getByRole('navigation', { name: 'Sections' }).querySelectorAll('.side-item:not(.side-tool)')].map((b) => b.textContent);
    expect(rows).toEqual(['Developer']);
    expect(names('Game mode')).toEqual(['Chapters', 'Arena', 'Raid', 'Endless Tower', 'Double Up', 'Testing']);
    // Profile and the pages are one list, above the modes (Discord suggestion, 2026-12-28).
    expect(names('Pages')).toEqual(['Profile', 'Build', 'Battle', 'Optimize', 'Puzzle']);
    const lists = side().getAllByRole('list').map((l) => l.getAttribute('aria-label'));
    expect(lists.indexOf('Pages')).toBeLessThan(lists.indexOf('Game mode'));
    // A mode keeps the page you're on (Discord suggestion, 2026-12-27).
    goTo('Optimize');
    fireEvent.click(side().getByRole('button', { name: 'Raid' }));
    expect(currentPage()).toBe('Optimize');
    expect(side().getByRole('button', { name: 'Raid' }).getAttribute('aria-current')).toBe('true');
    goTo('Item editor');
    expect(currentPage()).toBe('Item editor');
    goTo('Profile');
    expect(currentPage()).toBe('Profile');
  }, 30000);

  it("each mode's Battle page shows only that mode, and switching modes doesn't count as an unsaved change", async () => {
    await start();
    goTo('Battle', 'Raid');
    expect(screen.getByRole('region', { name: 'Raid boss' })).toBeTruthy();
    expect(screen.queryByRole('tablist', { name: 'Kind of battle' })).toBeNull();
    goTo('Battle', 'Arena');
    expect(screen.getByLabelText('Opponent build')).toBeTruthy();
    goTo('Build');
    expect(screen.queryByText(/● unsaved/)).toBeNull();
    // The mode is remembered in this browser.
    expect(localStorage.getItem('og-sim/section')).toBe('arena');
  }, 30000);

  it('Testing has Sandbox (anything typed in, any time limit) and Target dummy (damage per second)', async () => {
    await start();
    goTo('Battle', 'Testing');
    const kinds = within(screen.getByRole('tablist', { name: 'Kind of battle' }));
    expect(kinds.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Sandbox', 'Target dummy']);
    expect(kinds.getByRole('tab', { name: 'Sandbox' }).getAttribute('aria-selected')).toBe('true');
    expect((screen.getByLabelText(/Time limit/) as HTMLInputElement).disabled).toBe(false);
    fireEvent.click(kinds.getByRole('tab', { name: 'Target dummy' }));
    expect(screen.getByRole('region', { name: 'Target dummy' }).textContent).toMatch(/never attacks/);
  }, 30000);

  it('Endless Tower and Double Up: "no data yet" stubs, and the fight is blocked', async () => {
    await start();
    goTo('Battle', 'Endless Tower');
    const et = screen.getByRole('region', { name: 'Endless Tower' });
    expect(et.textContent).toMatch(/No monster data yet/);
    expect(within(et).getAllByLabelText(/^Monster \d$/)).toHaveLength(7);
    fireEvent.change(within(et).getByLabelText('Round'), { target: { value: '29' } });
    expect(et.textContent).toMatch(/line 8 · monster 1/);
    expect(screen.getByText(/Endless Tower isn't simulated yet/)).toBeTruthy();
    goTo('Battle', 'Double Up');
    const du = screen.getByRole('region', { name: 'Double Up' });
    expect(du.textContent).toMatch(/same as line 1/);
  }, 30000);

  it('Endless Tower and Double Up pick the second hero; it is the same double-up build as on the Build page', async () => {
    const store = browserStore(localStorage);
    await store.writeAccount('version: 4\nheroes: [{ id: erwen, stars: 9 }, { id: fighter, stars: 4 }]\n');
    await store.writeBuild('bows', 'version: 4\nhero: erwen\nplacements: [{ id: b1, item: hunters_bow, x: 0, y: 0 }]\n');
    lastBuild.set('bows');
    render(<App store={store} />);
    await screen.findByLabelText('Hero for this build', {}, { timeout: 10000 });
    goTo('Battle', 'Endless Tower');
    const et = screen.getByRole('region', { name: 'Endless Tower' });
    expect(et.textContent).toMatch(/First hero.*Erwen/);
    expect(et.textContent).toMatch(/pick a second hero/);
    fireEvent.change(within(et).getByLabelText('Second hero'), { target: { value: 'fighter' } });
    expect((within(et).getByLabelText('Second hero') as HTMLSelectElement).value).toBe('fighter');
    expect(et.textContent).not.toMatch(/This mode plays two heroes at once/);
    // Double Up shows the same pair; its Build page has First and Second hero pickers, no Double up box.
    goTo('Battle', 'Double Up');
    const du = screen.getByRole('region', { name: 'Double Up' });
    expect((within(du).getByLabelText('Second hero') as HTMLSelectElement).value).toBe('fighter');
    goTo('Build', 'Double Up');
    expect(screen.queryByLabelText('Double up (2 heroes)')).toBeNull();
    const hero = screen.getByRole('region', { name: 'Hero' });
    expect(hero.textContent).toMatch(/First hero/);
    expect((within(hero).getByLabelText('Second hero') as HTMLSelectElement).value).toBe('fighter');
  }, 30000);

  it('Endless Tower and Double Up always show both hero pickers, even before a second hero is picked (user, 2026-12-12)', async () => {
    const store = browserStore(localStorage);
    await store.writeAccount('version: 4\nheroes: [{ id: erwen, stars: 9 }, { id: fighter, stars: 4 }]\n');
    await store.writeBuild('bows', 'version: 9\nhero: erwen\nplacements: []\n');
    lastBuild.set('bows');
    render(<App store={store} />);
    await screen.findByLabelText('Hero for this build', {}, { timeout: 10000 });
    for (const mode of ['Endless Tower', 'Double Up']) {
      goTo('Build', mode);
      expect(screen.queryByLabelText('Double up (2 heroes)'), mode).toBeNull();
      expect(screen.getByRole('region', { name: 'Hero' }).querySelector('select[aria-label="Second hero"]'), mode).toBeTruthy();
    }
    // Testing: no Double up box either (user, 2026-12-14); its second hero is optional.
    goTo('Build', 'Testing');
    expect(screen.queryByLabelText('Double up (2 heroes)')).toBeNull();
    const second = screen.getByRole('region', { name: 'Hero' }).querySelector<HTMLSelectElement>('select[aria-label="Second hero"]')!;
    expect(second.value).toBe('');
    expect(second.options[0]!.textContent).toBe('— none (optional) —');
  }, 30000);

  it('a second hero is only offered in Endless Tower, Double Up and Testing; elsewhere a saved second hero sits out', async () => {
    const store = browserStore(localStorage);
    await store.writeAccount('version: 4\nheroes: [{ id: erwen, stars: 9 }, { id: fighter, stars: 4 }]\n');
    await store.writeBuild('bows', 'version: 9\nhero: erwen\npartner_hero: fighter\nplacements: [{ id: b1, item: hunters_bow, x: 0, y: 0 }]\n');
    lastBuild.set('bows');
    render(<App store={store} />);
    await screen.findByLabelText('Hero for this build', {}, { timeout: 10000 });
    goTo('Build', 'Chapters');
    expect(screen.queryByLabelText('Double up (2 heroes)')).toBeNull();
    expect(screen.getByText(/also has Fighter as a second hero/)).toBeTruthy();
    for (const mode of ['Endless Tower', 'Double Up', 'Testing']) {
      goTo('Build', mode);
      expect(screen.getByRole('region', { name: 'Hero' }).querySelector<HTMLSelectElement>('select[aria-label="Second hero"]')!.value, mode).toBe('fighter');
    }
    expect(screen.queryByLabelText('Double up (2 heroes)')).toBeNull();
    goTo('Build', 'Arena');
    expect(screen.queryByLabelText('Second hero')).toBeNull();
  }, 30000);

  it('with the setting on, the two lists are on the page instead: in the Build box, and in a bar on the other pages', async () => {
    setSettings({ navOnPage: true });
    await start();
    expect(side().queryByRole('list', { name: 'Game mode' })).toBeNull();
    const box = within(screen.getByRole('region', { name: 'Build' }));
    fireEvent.click(within(box.getByRole('list', { name: 'Game mode' })).getByRole('button', { name: 'Raid' }));
    fireEvent.click(within(box.getByRole('list', { name: 'Pages' })).getByRole('button', { name: 'Battle' }));
    expect(screen.getByRole('region', { name: 'Raid boss' })).toBeTruthy();
    const bar = document.querySelector<HTMLElement>('.page-nav')!;
    fireEvent.click(within(bar).getByRole('button', { name: 'Build' }));
    expect(document.querySelector('.page-nav')).toBeNull();
    setSettings({ navOnPage: false });
  }, 30000);

  it('the Monster builder sits under Developer (user, 2026-12-12: a dev tool, not a player page)', async () => {
    await start();
    goTo('Monster builder');
    expect(await screen.findByLabelText('Monster name')).toBeTruthy();
    expect(screen.getByRole('grid', { name: 'Monster bag' }).querySelectorAll('[role=gridcell]')).toHaveLength(30);
    expect(currentPage()).toBe('Monster builder');
  }, 30000);
});
