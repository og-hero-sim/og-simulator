// @vitest-environment jsdom
/** Text size sliders in Settings (user, 2026-12-12): the whole app, then the sidebar, item details and the Battle page. */
import { readFileSync } from 'node:fs';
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
import { browserStore } from '../../src/ui/saves';
import { DEFAULT_SETTINGS, getSettings, setSettings } from '../../src/ui/settings';

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  setSettings({ ...DEFAULT_SETTINGS });
});
const css = readFileSync(join(ROOT, 'src/ui/styles.css'), 'utf8');

describe('text size', () => {
  it('every font size in the stylesheet follows the sliders; each area multiplies the whole-app size', () => {
    expect(css).not.toMatch(/font-size:\s*[0-9.]+px\s*;/);
    expect(css).toMatch(/\.sidebar \{ --fs: calc\(var\(--fs-app\) \* var\(--fs-side\)\)/);
    expect(css).toMatch(/\.item-drawer \{ --fs: calc\(var\(--fs-app\) \* var\(--fs-item\)\)/);
    expect(css).toMatch(/\.battle-tab \{ --fs: calc\(var\(--fs-app\) \* var\(--fs-battle\)\)/);
  });

  it('is checked when read back (70–150%, 100 by default)', async () => {
    expect(DEFAULT_SETTINGS.fontScale).toEqual({ app: 100, sidebar: 100, item: 100, battle: 100 });
    localStorage.setItem('og-sim/settings', JSON.stringify({ fontScale: { app: 400, sidebar: 10, item: 'x' } }));
    vi.resetModules();
    const fresh = await import('../../src/ui/settings');
    expect(fresh.getSettings().fontScale).toEqual({ app: 150, sidebar: 70, item: 100, battle: 100 });
  });

  it('four sliders in Settings set the sizes on the page, with Reset', async () => {
    render(<App store={browserStore(localStorage)} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }, { timeout: 10000 }));
    const card = within(screen.getByRole('dialog', { name: 'Settings' })).getByRole('region', { name: 'Text size' });
    const sliders = within(card).getAllByRole('slider');
    expect(sliders.map((s) => s.getAttribute('aria-label'))).toEqual(['Text size: Everything', 'Text size: Sidebar', 'Text size: Item details', 'Text size: Battle page']);
    fireEvent.change(sliders[0]!, { target: { value: '120' } });
    fireEvent.change(sliders[2]!, { target: { value: '85' } });
    expect(getSettings().fontScale).toMatchObject({ app: 120, item: 85 });
    const root = document.documentElement.style;
    expect(root.getPropertyValue('--fs-app')).toBe('1.2');
    expect(root.getPropertyValue('--fs-item')).toBe('0.85');
    fireEvent.click(within(card).getByRole('button', { name: 'Reset' }));
    expect(getSettings().fontScale.app).toBe(100);
    expect(root.getPropertyValue('--fs-app')).toBe('1');
  }, 30000);
});
