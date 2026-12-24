// @vitest-environment jsdom
/**
 * The Build page suggestions from the Discord forum (approved 2026-12-24): Clear all asks at its button, popouts close
 * on a click outside, the top bar's controls are in the sidebar, two compared items are readable, and a hero's skill
 * can't have more enhanced slots marked than it enhances.
 */
import { readFileSync } from 'node:fs';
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
import { placeAt } from '../../src/ui/components/Dialog';
import { SlotHost } from '../../src/ui/components/SlotPopout';
import { browserStore, lastBuild } from '../../src/ui/saves';
import { DEFAULT_SETTINGS, setSettings } from '../../src/ui/settings';
import { toggleEnhancedCell } from '../../src/ui/state/bagSizes';

const css = readFileSync(join(ROOT, 'src/ui/styles.css'), 'utf8');
const hadMedia = window.matchMedia;
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.matchMedia = hadMedia;
});
beforeEach(() => {
  localStorage.clear();
  setSettings({ ...DEFAULT_SETTINGS });
});

const start = async (hero: string, heroExtra = '') => {
  const store = browserStore(localStorage);
  await store.writeAccount(`version: 4\nheroes: [{ id: ${hero}, stars: 9${heroExtra} }]\n`);
  await store.writeBuild('mine', `version: 4\nhero: ${hero}\nplacements: [{ id: r1, item: rock, x: 7, y: 5 }]\n`);
  lastBuild.set('mine');
  render(<App store={store} />);
  await screen.findByRole('grid', { name: 'Backpack' }, { timeout: 10000 });
};
const rect = (left: number, top: number, width: number, height: number) => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

describe('Clear all', () => {
  const place = (anchor: DOMRect, h = 80) => {
    const [box, button] = [document.createElement('div'), document.createElement('button')];
    box.getBoundingClientRect = () => rect(0, 0, 230, h);
    button.getBoundingClientRect = () => anchor;
    placeAt(box, button, 1000, 700);
    return { left: parseFloat(box.style.left), top: parseFloat(box.style.top), above: box.classList.contains('above') };
  };
  it('asks right under its button, or right over it with no room below, and never past an edge', () => {
    expect(place(rect(300, 500, 80, 30))).toEqual({ left: 300, top: 536, above: false });
    expect(place(rect(300, 640, 80, 30))).toEqual({ left: 300, top: 554, above: true });
    expect(place(rect(950, 500, 80, 30)).left).toBe(1000 - 6 - 230);
  });

  it('a click elsewhere only closes the question; the red button clears', async () => {
    await start('erwen');
    const items = () => screen.getByRole('grid', { name: 'Backpack' }).querySelectorAll('.item-cell').length;
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    const ask = screen.getByRole('dialog', { name: 'Clear the bag?' });
    expect(ask.parentElement!.className).toContain('at-button');
    fireEvent.mouseDown(ask.parentElement!);
    expect(screen.queryByRole('dialog', { name: 'Clear the bag?' })).toBeNull();
    expect(items()).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Clear the bag?' })).getByRole('button', { name: 'Clear all' }));
    expect(items()).toBe(0);
  }, 30000);
});

describe('a slot popout', () => {
  it('closes at once on a press outside it, not on one inside it or on its slots', () => {
    const onClose = vi.fn();
    render(
      <>
        <button>elsewhere</button>
        <SlotHost open title="Pet 1" onClose={onClose} tiles={<button>slot 2</button>}>
          <span>inside</span>
        </SlotHost>
      </>,
    );
    fireEvent.pointerDown(screen.getByText('inside'));
    fireEvent.pointerDown(screen.getByText('slot 2'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.pointerDown(screen.getByText('elsewhere'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('its unseen margin counts as outside', () => {
    const onClose = vi.fn();
    render(<SlotHost open title="Pet 1" onClose={onClose} tiles={null} />);
    const pop = screen.getByRole('dialog', { name: 'Pet 1' });
    pop.getBoundingClientRect = () => rect(100, 100, 200, 100);
    const press = (x: number, y: number) => fireEvent(pop, new MouseEvent('pointerdown', { bubbles: true, clientX: x, clientY: y }));
    press(150, 150);
    expect(onClose).not.toHaveBeenCalled();
    press(90, 150);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('the sidebar has what the top bar had', () => {
  it('Tutorial, Export account, Import account and Settings, with their pictures', async () => {
    localStorage.setItem('og-sim/guide-done', '1');
    await start('erwen');
    const nav = within(screen.getByRole('navigation', { name: 'Sections' }));
    for (const name of ['Tutorial', 'Export account', 'Settings']) expect(nav.getByRole('button', { name }).querySelector('img')!.getAttribute('src')).toBeTruthy();
    expect(nav.getByLabelText('Import account').parentElement!.querySelector('img')!.getAttribute('src')).toBeTruthy();
    fireEvent.click(nav.getByRole('button', { name: 'Export account' }));
    expect(screen.getByRole('dialog', { name: 'Export your account?' })).toBeTruthy();
  }, 30000);

  it('on a phone, the tour opens the menu for the steps about it and closes it for the others', async () => {
    window.matchMedia = ((q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener: () => {}, removeEventListener: () => {} })) as never;
    localStorage.setItem('og-sim/guide-done', '1');
    render(<App store={browserStore(localStorage)} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Menu' }, { timeout: 10000 }));
    fireEvent.click(screen.getByRole('button', { name: 'Tutorial' }));
    expect(document.querySelector('.sidebar')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Start the tour' }));
    const next = () => fireEvent.click(within(screen.getByRole('dialog', { name: 'Tutorial' })).getByRole('button', { name: 'Next' }));
    next();
    expect(document.querySelector('.sidebar')).toBeTruthy();
    next();
    expect(document.querySelector('.sidebar')).toBeNull();
  }, 30000);

  it('a plain message goes away by itself', async () => {
    await start('erwen');
    vi.useFakeTimers();
    fireEvent.keyDown(screen.getByRole('grid', { name: 'Backpack' }), { key: 'z', ctrlKey: true });
    expect(screen.getByText('Nothing to undo.')).toBeTruthy();
    act(() => void vi.advanceTimersByTime(8000));
    expect(screen.queryByText('Nothing to undo.')).toBeNull();
  }, 30000);
});

describe('comparing two items', () => {
  it('a box too narrow for two readable columns puts one item above the other', () => {
    expect(css).toMatch(/@container compare \(max-width: 419px\) \{\s*\.item-dock\.compare \{ display: flex; flex-direction: column; \}/);
  });
});

describe('enhanced slots', () => {
  it('no more than the skill enhances; a marked one can always be unmarked', () => {
    const one = toggleEnhancedCell([], 1, 1, 1);
    expect(one).toEqual([{ x: 1, y: 1 }]);
    expect(toggleEnhancedCell(one, 2, 2, 1)).toBe(one);
    expect(toggleEnhancedCell(one, 1, 1, 1)).toEqual([]);
    expect(toggleEnhancedCell(one, 1, 1, 0)).toEqual([]);
  });

  it.each([
    ['cecilia', 'Instant Casting', '', 1],
    ['venom', 'Poison Coating', '', 2],
    ['venom', 'Poison Coating', ', blessings: { level: 9, equipped: [{ id: venom_poison_coating, rarity: mythic, value: 2 }] }', 4],
  ])('%s: %s%s marks at most %i', async (hero, skill, extra, max) => {
    await start(hero, extra);
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${skill} slots`) }));
    const cells = () => screen.getByRole('grid', { name: 'Backpack' });
    for (let i = 0; i < 6; i++) fireEvent.click(cells().querySelectorAll('.cell')[i]!);
    expect(cells().querySelectorAll('.cell.enhanced')).toHaveLength(max);
  }, 30000);
});
