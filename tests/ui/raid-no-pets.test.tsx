// @vitest-environment jsdom
/** Pets can't be on in raids (owner, 2026-12-25): greyed on the Raid pages, untouched everywhere else. */
import { join } from 'node:path';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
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

const eggs = () => document.querySelectorAll('.item-cell[title*="Egg Sack"]').length;

it('Raid: the Pets box is greyed and says so, and the bag has no egg sacks; Chapters keeps both', async () => {
  const store = browserStore(localStorage);
  await store.writeAccount('version: 12\nheroes: [{ id: raven, stars: 9 }]\npets: [{ id: venomous_spider, stars: 5 }]\n');
  await store.writeBuild('eggs', 'version: 12\nhero: raven\npets: [{ id: venomous_spider }]\nplacements: [{ id: b1, item: hunters_bow, x: 0, y: 0 }]\n');
  lastBuild.set('eggs');
  render(<App store={store} />);
  await screen.findByLabelText('Hero for this build', {}, { timeout: 10000 });
  await waitFor(() => expect(eggs()).toBeGreaterThan(0));
  const before = eggs();
  const slots = () => within(screen.getByRole('list', { name: 'Pet slots' }));
  expect(slots().getByRole('switch', { name: /Activate/ })).toBeTruthy();

  goTo('Build', 'Raid');
  expect(eggs()).toBe(0);
  expect(screen.getByText('Not in raids')).toBeTruthy();
  expect(slots().queryByRole('switch')).toBeNull();
  expect(slots().getAllByRole('listitem').every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
  goTo('Battle', 'Raid');
  expect(eggs()).toBe(0);

  goTo('Build', 'Chapters');
  expect(eggs()).toBe(before);
  expect(slots().getByRole('switch', { name: /Activate/ })).toBeTruthy();
  expect(screen.queryByLabelText('Unsaved changes')).toBeNull();
}, 30000);
