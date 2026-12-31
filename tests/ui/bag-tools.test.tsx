// @vitest-environment jsdom
/** The buttons under the bag (user, 2026-12-12): a "Screenshot → bag" / "Bag → screenshot" pair, no "Edit cells". */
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
const copyImage = vi.fn(async (_b: unknown) => true);
const picture = new Blob(['png'], { type: 'image/png' });
vi.mock('../../src/ui/bagImage', async (orig) => ({
  ...(await orig<typeof import('../../src/ui/bagImage')>()),
  bagImageBlob: vi.fn(() => Promise.resolve(picture)),
  copyImage: (b: unknown) => copyImage(b),
}));
import { App } from '../../src/ui/App';
import { browserStore, lastBuild } from '../../src/ui/saves';

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  copyImage.mockClear();
});

const start = async (custom = '') => {
  const store = browserStore(localStorage);
  await store.writeAccount('version: 4\nheroes: [{ id: erwen, stars: 9 }]\n');
  await store.writeBuild('b', `version: 4\nhero: erwen\n${custom}placements: [{ id: "rock#1", item: rock, x: 0, y: 0 }]\n`);
  lastBuild.set('b');
  render(<App store={store} />);
  await screen.findByLabelText('Hero for this build', {}, { timeout: 10000 });
};

describe('buttons under the bag', () => {
  it('Bag → screenshot copies the picture in one click', async () => {
    await start();
    // A screenshot into the bag is one of Import's two ways now (Discord suggestion, 2026-12-29).
    fireEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(within(screen.getByRole('dialog', { name: 'Import a build' })).getByRole('button', { name: 'From a screenshot' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: /Bag → screenshot/ }));
    await waitFor(() => expect(copyImage).toHaveBeenCalledTimes(1));
    expect(await copyImage.mock.calls[0]![0]).toBe(picture);
    // A small "Copied!" right under the button, gone after 5 s (user, 2026-12-12).
    const note = await screen.findByText('Copied!');
    expect(note.className).toContain('copied-note');
    expect(note.parentElement!.contains(screen.getByRole('button', { name: /Bag → screenshot/ }))).toBe(true);
    await waitFor(() => expect(screen.queryByText('Copied!')).toBeNull(), { timeout: 6500 });
  }, 30000);

  it('no "Edit cells"; a save with custom cells still loads with them', async () => {
    await start('bag: { mask: [1,1,1,0,0,0,0,0, 1,1,1,0,0,0,0,0, 0,0,0,0,0,0,0,0, 0,0,0,0,0,0,0,0, 0,0,0,0,0,0,0,0, 0,0,0,0,0,0,0,0] }\n');
    expect(screen.queryByRole('button', { name: 'Edit cells' })).toBeNull();
    expect(screen.getByRole('grid', { name: 'Backpack' }).querySelectorAll('.item-cell').length).toBe(1);
  }, 30000);
});
