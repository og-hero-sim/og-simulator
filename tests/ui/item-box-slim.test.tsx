// @vitest-environment jsdom
/**
 * The slimmer Item box (user, 2026-12-14: "incredibly bloated"): the 5 main stats on one line with their icons, a
 * click on one shows where it comes from; and one connected box (tester: the "Item" title and the card inside it
 * looked disconnected, a box in a box).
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
import { DEFAULT_SETTINGS, setSettings } from '../../src/ui/settings';
import { stylesheet } from '../css';

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  setSettings({ ...DEFAULT_SETTINGS });
});
const start = async () => {
  const store = browserStore(localStorage);
  await store.writeAccount('version: 11\nheroes: [{ id: erwen, stars: 9 }]\n');
  await store.writeBuild('b', 'version: 8\nhero: erwen\ngear: { weapon: { id: spiral_spear, rarity: legendary, tier: 0, level: 1 } }\nplacements: [{ id: "spiral_spear#1", item: spiral_spear, x: 0, y: 0 }]\n');
  lastBuild.set('b');
  render(<App store={store} />);
  await screen.findByLabelText('Hero for this build', {}, { timeout: 25000 });
  const cell = [...screen.getByRole('grid', { name: 'Backpack' }).querySelectorAll<HTMLElement>('.item-cell')].find((c) => c.title.startsWith('Spiral Spear'))!;
  fireEvent.click(cell);
  return screen.getByRole('region', { name: 'Item' });
};

describe('the Item box stats', () => {
  it('DMG, Cooldown, Accuracy, Crit rate and Crit DMG sit on one line, each an icon and its value, no rows', async () => {
    const box = await start();
    const line = box.querySelector('.idr-stats')!;
    const stats = [...line.querySelectorAll('.idr-stat')];
    const names = stats.map((x) => x.getAttribute('title')!.split(':')[0]);
    for (const n of ['DMG', 'Cooldown', 'Accuracy', 'Crit rate', 'Crit DMG']) expect(names).toContain(n);
    for (const x of stats.filter((x) => !x.getAttribute('title')!.startsWith('Skill'))) expect(x.querySelector('img.kw-icon')).toBeTruthy();
    expect(box.querySelectorAll('.idr-row')).toHaveLength(box.querySelectorAll('.idr-artifact .idr-row').length); // only the artifact's stat
    expect(within(box).queryByRole('heading', { name: /^Stats/ })).toBeNull();
  }, 45000);

  it('a click on a stat opens its breakdown under the line; a second click closes it, another stat swaps it', async () => {
    const box = await start();
    const cd = within(box).getByRole('button', { name: /^Cooldown/ });
    expect(cd.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(cd);
    expect(cd.getAttribute('aria-expanded')).toBe('true');
    expect(within(box).getByLabelText('Cooldown: where it comes from').textContent).toMatch(/Base \d/);
    fireEvent.click(within(box).getByRole('button', { name: /^Accuracy/ }));
    expect(within(box).queryByLabelText('Cooldown: where it comes from')).toBeNull();
    expect(within(box).getByLabelText('Accuracy: where it comes from')).toBeTruthy();
    fireEvent.click(within(box).getByRole('button', { name: /^Accuracy/ }));
    expect(box.querySelector('.idr-why')).toBeNull();
  }, 45000);
});

describe('the Item box is one connected box', () => {
  it("the box carries the item's rarity colour (the card has none of its own frame)", async () => {
    const box = await start();
    expect(box.className).toMatch(/\bitem-panel\b/);
    expect(box.className).toMatch(/\bhas-item\b/);
    expect(box.style.getPropertyValue('--rc')).not.toBe('');
    expect(box.style.getPropertyValue('--rc')).not.toBe('var(--border)');
  }, 45000);

  it('styles: no frame or inset on the card, the rarity colour on the whole border (no thicker line on top: Discord suggestion, 2027-01-02), title and card header share one tint', () => {
    const rule = (sel: string) => stylesheet.split('\n').filter((l) => l.startsWith(sel + ' {')).join('\n');
    expect(rule('.panel.item-panel.has-item')).toMatch(/padding: 0/);
    expect(rule('.panel.item-panel.has-item:not(.compare)')).toMatch(/border-color: var\(--rc\)/);
    expect(stylesheet).not.toMatch(/\.item-panel[^{]*\{[^}]*border-top: \dpx solid var\(--rc\)/);
    expect(rule('.panel.item-panel.has-item .item-drawer.docked')).toMatch(/border: none/);
    expect(stylesheet).toMatch(/\.panel\.item-panel\.has-item:not\(\.compare\) > \.panel-head,\n\.panel\.item-panel\.has-item:not\(\.compare\) \.idr-head \{ background/);
  });
});
