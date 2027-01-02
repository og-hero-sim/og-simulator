// @vitest-environment jsdom
/**
 * Tester (Discord, 2026-12-14) asked to drop the selected item's name line in the Bag box; the user made it a
 * setting (Settings › Selecting items), on by default so nothing changes for anyone who doesn't touch it.
 */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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
import { DEFAULT_SETTINGS, getSettings, setSettings } from '../../src/ui/settings';

const KEY = 'og-sim/settings';

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  setSettings({ showSelectedName: true });
});

describe('the setting', () => {
  it('is on by default, and an older stored copy without it migrates to on, keeping everything else', async () => {
    expect(DEFAULT_SETTINGS.showSelectedName).toBe(true);
    localStorage.setItem(KEY, JSON.stringify({ rotationMs: 300, lightTheme: true }));
    vi.resetModules();
    const s = await import('../../src/ui/settings');
    expect(s.getSettings()).toMatchObject({ showSelectedName: true, rotationMs: 300, lightTheme: true });
  });

  it('a stored "off" is kept', async () => {
    localStorage.setItem(KEY, JSON.stringify({ v: 1, showSelectedName: false }));
    vi.resetModules();
    const s = await import('../../src/ui/settings');
    expect(s.getSettings().showSelectedName).toBe(false);
  });
});

describe('the Bag box', () => {
  const start = async () => {
    const store = browserStore(localStorage);
    await store.writeAccount('version: 4\nheroes: [{ id: erwen, stars: 9 }]\n');
    await store.writeBuild('bows', 'version: 4\nhero: erwen\nplacements: [{ id: r1, item: rock, x: 0, y: 0 }]\n');
    lastBuild.set('bows');
    render(<App store={store} />);
    await screen.findByLabelText('Hero for this build', {}, { timeout: 10000 });
  };
  const select = () => {
    const cell = [...screen.getByRole('grid', { name: 'Backpack' }).querySelectorAll<HTMLElement>('.item-cell')].find((c) => c.title.startsWith('Rock'))!;
    fireEvent.mouseDown(cell);
    fireEvent.mouseUp(cell);
    fireEvent.click(cell);
  };
  const status = () => document.querySelector('.bag-status')!;

  it('shows the selected item name by default; with the setting off it is gone and the box stays one line', async () => {
    await start();
    select();
    expect(status().querySelector('.selected-name')?.textContent).toBe('Rock');
    setSettings({ showSelectedName: false });
    await screen.findByLabelText('Hero for this build');
    expect(status().querySelector('.selected-name')).toBeNull();
    expect(status().querySelector('.bag-actions')).toBeNull();
    // What the keys do is in the tooltip, not written out (Discord suggestion, 2027-01-02).
    expect(status().textContent).not.toMatch(/Arrows move it/);
    expect(screen.getByTitle(/Arrows move it/)).toBeTruthy();
    expect(status().children).toHaveLength(1);
  }, 30000);

  it('Settings › Selecting items has the checkbox', async () => {
    await start();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const card = within(within(screen.getByRole('dialog', { name: 'Settings' })).getByRole('region', { name: 'Selecting' }));
    const box = card.getByRole('checkbox', { name: /Show the selected item's name/ }) as HTMLInputElement;
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    expect(getSettings().showSelectedName).toBe(false);
  }, 30000);
});
