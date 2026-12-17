// @vitest-environment jsdom
/** The Item box lets go of a hovered item's details 30% sooner by default (245 ms, was 350), and Settings has a slider for it (user, 2026-12-12). */
import { join } from 'node:path';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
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

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
beforeEach(() => {
  localStorage.clear();
  setSettings({ ...DEFAULT_SETTINGS });
});

const start = async () => {
  const store = browserStore(localStorage);
  await store.writeAccount('version: 4\nheroes: [{ id: erwen, stars: 9 }]\n');
  await store.writeBuild('b', 'version: 4\nhero: erwen\nplacements: [{ id: "frost_spirit#1", item: frost_spirit, x: 0, y: 0 }]\n');
  lastBuild.set('b');
  render(<App store={store} />);
  await screen.findByLabelText('Hero for this build', {}, { timeout: 10000 });
};
const cell = () => [...screen.getByRole('grid', { name: 'Backpack' }).querySelectorAll<HTMLElement>('.item-cell')].find((c) => c.title.startsWith('Frost Spirit'))!;
const details = () => within(screen.getByRole('region', { name: 'Item' })).queryByRole('complementary', { name: 'Item details' });

describe('how long hovered item details linger', () => {
  it('defaults to 245 ms (30% under the old 350) and is checked when read back', async () => {
    expect(DEFAULT_SETTINGS.peekLingerMs).toBe(245);
    localStorage.setItem('og-sim/settings', JSON.stringify({ peekLingerMs: 99999 }));
    vi.resetModules();
    const fresh = await import('../../src/ui/settings');
    expect(fresh.getSettings().peekLingerMs).toBe(1000);
  });

  it('the details go after the set time, and the Settings slider changes it', async () => {
    await start();
    fireEvent.mouseEnter(cell());
    expect(details()?.textContent).toMatch(/Frost Spirit/);
    vi.useFakeTimers();
    fireEvent.mouseLeave(cell());
    act(() => void vi.advanceTimersByTime(200));
    expect(details()).not.toBeNull();
    act(() => void vi.advanceTimersByTime(60));
    expect(details()).toBeNull();
    vi.useRealTimers();

    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const slider = within(screen.getByRole('dialog', { name: 'Settings' })).getByLabelText('Details linger (ms)') as HTMLInputElement;
    expect(slider.type).toBe('range');
    expect(slider.value).toBe('245');
    fireEvent.change(slider, { target: { value: '600' } });
    expect(getSettings().peekLingerMs).toBe(600);
  }, 30000);
});
