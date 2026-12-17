// @vitest-environment jsdom
/** Items list filters and the "move to starting equipment" fix (user, 2026-12-12). */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readDataDir } from '../../src/engine/loader-node';
import { goTo } from './nav';

const ROOT = join(__dirname, '..', '..');
vi.mock('../../src/ui/api', () => ({
  fetchSnapshot: vi.fn(async () => ({ data: readDataDir(join(ROOT, 'data')), profile: null, layouts: [] })),
  downloadText: vi.fn(),
  saveManualEntry: vi.fn(),
  deleteManualEntry: vi.fn(),
}));
import { App } from '../../src/ui/App';
import { browserStore, lastBuild } from '../../src/ui/saves';

afterEach(cleanup);
beforeEach(() => localStorage.clear());

async function start() {
  const store = browserStore(localStorage);
  // Raven 1★ unlocks Black Feather as starting equipment; Talin 0★ hasn't unlocked Adrenaline yet.
  await store.writeAccount('version: 4\nheroes: [{ id: erwen, stars: 9 }, { id: raven, stars: 1 }, { id: talin, stars: 0 }]\n');
  await store.writeBuild('bows', 'version: 4\nhero: erwen\nplacements: [{ id: f1, item: black_feather, x: 0, y: 0 }]\n');
  lastBuild.set('bows');
  render(<App store={store} />);
  await screen.findByLabelText('Hero for this build', {}, { timeout: 10000 });
  return store;
}
const heroChoices = () => {
  const items = screen.getByRole('region', { name: 'Items' });
  fireEvent.click(items.querySelector('.ps-button[title="Hero"]') as HTMLElement);
  const names = within(screen.getByRole('listbox', { name: 'Hero choices' }))
    .getAllByRole('option')
    .map((o) => o.textContent);
  fireEvent.click(items.querySelector('.ps-button[title="Hero"]') as HTMLElement);
  return names;
};

describe('items list filters', () => {
  it('the class follows the mode (no Class picker) except in Testing; the hero filter lists unlocked heroes with pictures', async () => {
    await start();
    goTo('Build', 'Chapters');
    const items = screen.getByRole('region', { name: 'Items' });
    expect(within(items).queryByLabelText('Class')).toBeNull();
    const names = heroChoices();
    expect(names.some((n) => /Erwen exclusives/.test(n!))).toBe(true);
    expect(names.some((n) => /Raven exclusives/.test(n!))).toBe(true);
    expect(names.some((n) => /Talin exclusives/.test(n!))).toBe(false);
    expect(names.some((n) => /Barbarian/.test(n!))).toBe(false);
    goTo('Build', 'Testing');
    expect(within(screen.getByRole('region', { name: 'Items' })).getByLabelText('Class')).toBeTruthy();
    expect(heroChoices().some((n) => /Barbarian exclusives/.test(n!))).toBe(true);
  }, 30000);

  it("another hero's exclusive bought in the shop: its red check moves it into starting equipment", async () => {
    await start();
    goTo('Build', 'Chapters');
    const checks = () => screen.getByRole('region', { name: 'Checks' });
    fireEvent.click(within(checks()).getByRole('button', { name: 'Show Checks' }));
    expect(checks().textContent).toMatch(/Raven's exclusive item/);
    fireEvent.click(within(checks()).getByRole('button', { name: 'Move to starting equipment' }));
    await waitFor(() => expect(checks().textContent).not.toMatch(/Raven's exclusive item/));
    expect(within(checks()).queryByRole('button', { name: 'Move to starting equipment' })).toBeNull();
  }, 30000);
});

describe('items list view', () => {
  it('List or Compact (pictures only), for shop items and starting equipment, remembered in this browser', async () => {
    await start();
    goTo('Build', 'Chapters');
    const items = () => screen.getByRole('region', { name: 'Items' });
    // New users start on the pictures-only view (user, 2026-12-13).
    expect(items().querySelector('.list.compact .list-row .icon')).toBeTruthy();
    fireEvent.click(within(items()).getByRole('radio', { name: 'List view' }));
    expect(items().querySelector('.list.compact')).toBeNull();
    fireEvent.click(within(items()).getByRole('radio', { name: 'Compact view' }));
    expect(items().querySelector('.list.compact .list-row .icon')).toBeTruthy();
    expect(localStorage.getItem('og-sim/item-view')).toBe('compact');
    fireEvent.click(within(items()).getByRole('tab', { name: /Starting equipment/ }));
    expect(within(items()).getByLabelText('Starting equipment list').className).toMatch(/compact/);
    fireEvent.click(within(items()).getByRole('radio', { name: 'List view' }));
    expect(items().querySelector('.list.compact')).toBeNull();
    expect(localStorage.getItem('og-sim/item-view')).toBe('list');
  }, 30000);

  it('the bag and the storage share one frame, the storage pulled in over the bag border', async () => {
    await start();
    goTo('Build', 'Chapters');
    const slot = document.querySelector('.bag-and-storage > .storage-slot') as HTMLElement;
    expect(slot.style.getPropertyValue('--bag-m')).toBe('40px');
    expect(slot.querySelector('[aria-label="Storage"]')).toBeTruthy();
  }, 30000);
});
