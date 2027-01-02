// @vitest-environment jsdom
/**
 * Tester's Build page feedback (Discord, user 2026-12-14): click modes for the item list, item details only on
 * click, more pictures per row, Fix all on the checks (popout that scrolls instead of running off screen), gear
 * pickers that float over the page, Place all gear in the Bag box, and no Double up box.
 */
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
import { App } from '../../src/ui/App';
import { IssuesPanel } from '../../src/ui/components/StatsPanel';
import { PicSelect } from '../../src/ui/components/PicSelect';
import { dragState } from '../../src/ui/drag';
import { browserStore, lastBuild } from '../../src/ui/saves';
import { COMPACT_MAX, clickAction, getSettings, otherClicks, setSettings } from '../../src/ui/settings';

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  setSettings({ itemClick: 'place', itemDetails: 'hover' });
});

describe('click modes for the item list', () => {
  it('a click does what is set; Ctrl+click and Shift+click do the other two, in order', () => {
    expect(otherClicks('place')).toEqual(['hold', 'none']);
    expect(otherClicks('hold')).toEqual(['place', 'none']);
    expect(otherClicks('none')).toEqual(['place', 'hold']);
    expect(clickAction('place', {})).toBe('place');
    expect(clickAction('place', { ctrl: true })).toBe('hold');
    expect(clickAction('place', { shift: true })).toBe('none');
    expect(clickAction('none', {})).toBe('none');
    expect(clickAction('none', { ctrl: true })).toBe('place');
    expect(clickAction('none', { shift: true })).toBe('hold');
  });

  it('compact view allows up to 20 pictures per row', () => {
    expect(COMPACT_MAX).toBe(20);
    setSettings({ compactCols: 18 });
    expect(getSettings().compactCols).toBe(18);
    setSettings({ compactCols: 6 });
  });
});

describe('the Build page', () => {
  const start = async (build = 'version: 4\nhero: erwen\nplacements: []\n') => {
    const store = browserStore(localStorage);
    await store.writeAccount('version: 4\nheroes: [{ id: erwen, stars: 9 }]\n');
    await store.writeBuild('bows', build);
    lastBuild.set('bows');
    render(<App store={store} />);
    await screen.findByLabelText('Hero for this build', {}, { timeout: 10000 });
  };
  const row = (name: string) => {
    fireEvent.change(screen.getByLabelText('Search items'), { target: { value: name } });
    return [...document.querySelectorAll<HTMLElement>('.list-row')].find((r) => r.querySelector('.name')?.textContent === name)!;
  };
  const cellsOf = (name: string) => [...screen.getByRole('grid', { name: 'Backpack' }).querySelectorAll<HTMLElement>('.item-cell')].filter((c) => c.title.startsWith(name));
  const box = () => screen.queryByRole('region', { name: 'Item' });

  it('click puts it in the bag; Shift+click only shows it; Ctrl+click puts it on the cursor', async () => {
    await start();
    fireEvent.click(row('Rock'), { shiftKey: true });
    expect(cellsOf('Rock')).toHaveLength(0);
    expect(within(box()!).getByRole('complementary', { name: 'Item details' }).textContent).toMatch(/Rock/);
    fireEvent.click(row('Rock'), { ctrlKey: true });
    expect(cellsOf('Rock')).toHaveLength(0);
    expect(dragState()?.item).toBe('rock');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(dragState()).toBeNull();
    fireEvent.click(row('Rock'));
    expect(cellsOf('Rock')).toHaveLength(1);
  }, 30000);

  it('with "Only show it" set, a click shows the item and puts nothing in the bag; the list says what clicks do', async () => {
    setSettings({ itemClick: 'none' });
    await start();
    expect(document.body.textContent).toMatch(/Click: details only · Ctrl\+click: into the bag · Shift\+click: onto the cursor/);
    fireEvent.click(row('Rock'));
    expect(cellsOf('Rock')).toHaveLength(0);
    expect(within(box()!).getByRole('complementary', { name: 'Item details' }).textContent).toMatch(/Rock/);
    fireEvent.click(row('Rock'), { ctrlKey: true });
    expect(cellsOf('Rock')).toHaveLength(1);
  }, 30000);

  it('item details only on click: hovering an item shows nothing', async () => {
    setSettings({ itemDetails: 'click' });
    await start('version: 4\nhero: erwen\nplacements: [{ id: r1, item: rock, x: 0, y: 0 }]\n');
    fireEvent.mouseEnter(cellsOf('Rock')[0]!);
    fireEvent.mouseEnter(row('Rock'));
    await new Promise((r) => setTimeout(r, 450));
    expect(box()?.querySelector('[aria-label="Item details"]') ?? null).toBeNull();
    setSettings({ itemDetails: 'hover' });
  }, 30000);

  it('Settings › Item list has both choices', async () => {
    await start();
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    const card = within(within(screen.getByRole('dialog', { name: 'Settings' })).getByRole('region', { name: 'Item list' }));
    fireEvent.click(card.getByRole('radio', { name: 'On the cursor' }));
    expect(getSettings().itemClick).toBe('hold');
    expect(card.getByText(/Ctrl\+click: into the bag · Shift\+click: show only/)).toBeTruthy();
    fireEvent.click(card.getByRole('radio', { name: 'Only on click' }));
    expect(getSettings().itemDetails).toBe('click');
  }, 30000);

  it('Fix all in the Checks places equipped gear; Place all gear sits in the Bag box', async () => {
    await start('version: 4\nhero: erwen\ngear:\n  weapon: { id: spiral_spear, rarity: common, tier: 0 }\nplacements: []\n');
    expect(screen.getByRole('button', { name: 'Place all gear (1)' }).closest('[data-tour="battle.gear"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Show Checks/ }));
    const checks = within(screen.getByRole('region', { name: 'Checks' }));
    expect(checks.getByText(/Spiral Spear is equipped but not placed/)).toBeTruthy();
    expect(checks.getByRole('button', { name: 'Place it' })).toBeTruthy();
    fireEvent.click(checks.getByRole('button', { name: 'Fix all' }));
    await waitFor(() => expect(cellsOf('Spiral Spear').length).toBeGreaterThan(0));
    expect(screen.queryByRole('button', { name: /Place all gear/ })).toBeNull();
  }, 30000);

  it('no Double up box in the Hero box', async () => {
    await start();
    expect(screen.queryByLabelText('Double up (2 heroes)')).toBeNull();
  }, 30000);
});

describe('Checks popout', () => {
  const issues = [
    { level: 'error' as const, code: 'overlap', message: 'Rock overlaps Rock.' },
    { level: 'warning' as const, code: 'gear_not_placed', message: 'Spear is not in the bag.' },
  ];
  it('Fix all applies the one-fix checks and marks those that need a pick; the list fits the window and scrolls', () => {
    const run = vi.fn();
    const onFixAll = vi.fn(() => 1);
    render(<IssuesPanel issues={issues} onSelect={vi.fn()} actionsFor={(i) => (i.code === 'overlap' ? [{ label: 'Move to a free spot', run }, { label: 'Move to storage', run }] : [{ label: 'Place it', run }])} onFixAll={onFixAll} />);
    fireEvent.click(screen.getByRole('button', { name: /Show Checks/ }));
    const pop = document.querySelector<HTMLElement>('.checks-pop')!;
    expect(pop.style.maxHeight).toMatch(/px$/);
    expect(parseFloat(pop.style.maxHeight)).toBeLessThanOrEqual(window.innerHeight);
    fireEvent.click(screen.getByRole('button', { name: 'Place it' }));
    expect(run).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Fix all' }));
    expect(onFixAll).toHaveBeenCalled();
    expect(screen.getByText('Pick a fix for the one left')).toBeTruthy();
    expect(screen.getByText('Rock overlaps Rock.').closest('.issue')!.className).toMatch(/choose/);
    expect(screen.getByText('Spear is not in the bag.').closest('.issue')!.className).not.toMatch(/choose/);
  });
});

describe('pickers float over the page', () => {
  it("the open list is fixed to the window, so a box that scrolls (the Gear box) doesn't scroll or cut it", () => {
    render(<PicSelect label="shield 1" value="" options={[{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]} onChange={vi.fn()} />);
    fireEvent.click(document.querySelector('.ps-button')!);
    const pop = document.querySelector<HTMLElement>('.ps-pop')!;
    expect(pop.style.position).toBe('fixed');
    expect(document.querySelector<HTMLElement>('.ps-list')!.style.maxHeight).toMatch(/px$/);
  });

  it('the open list stays under its field in a popout that was moved to fit the window (the ladder\'s "Loses to", 2027-01-02)', () => {
    const box = (left: number, top: number, width: number, height: number) => ({ x: left, y: top, left, top, width, height, right: left + width, bottom: top + height, toJSON: () => '' }) as DOMRect;
    const rects = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.className === 'moved' ? box(200, 150, 640, 400) : box(300, 180, 400, 32);
    });
    const at = (moved: boolean) => {
      render(<div className="moved" style={moved ? { translate: '-500px 0px' } : {}}><PicSelect label="build" value="" options={[{ value: 'a', label: 'A' }]} onChange={vi.fn()} /></div>);
      fireEvent.click(document.querySelector('.ps-button')!);
      const { left, top } = document.querySelector<HTMLElement>('.ps-pop')!.style;
      cleanup();
      return [left, top];
    };
    expect(at(false)).toEqual(['300px', '216px']);
    // "Fixed" counts from the moved box, which starts at 200, 150.
    expect(at(true)).toEqual(['100px', '66px']);
    rects.mockRestore();
  });
});

describe('dragging gear into the bag', () => {
  it("a piece's picture in the Gear box (pictures or list view) starts a drag of that piece", async () => {
    const { loadGameDataFromDir } = await import('../../src/engine/loader-node');
    const { loadProfile } = await import('../../src/engine/loader');
    const { buildLoadout } = await import('../../src/engine/loadout');
    const { LayoutSchema } = await import('../../src/engine/model');
    const { GearEditor } = await import('../../src/ui/components/GearEditor');
    const data = loadGameDataFromDir(join(ROOT, 'data')).data;
    const profile = loadProfile({ path: 'p.yaml', text: 'basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\ngear:\n  rings: [{ id: natures_ring, rarity: epic, tier: 0 }, { id: natures_ring, rarity: rare, tier: 0 }]\nheroes: [{ id: kai, stars: 0 }]\nactive_hero: kai\n' }, data).profile!;
    const loadout = buildLoadout(data, profile, LayoutSchema.parse({ placements: [] }));
    for (const compact of [true, false]) {
      const onDragGear = vi.fn();
      const { unmount } = render(<GearEditor data={data} profile={profile} update={vi.fn()} loadout={loadout} onDragGear={onDragGear} compact={compact} />);
      const pics = compact ? [...document.querySelectorAll('.slot-tile:not(.empty)')] : [...document.querySelectorAll('.ps-button')].filter((b) => b.textContent?.includes("Nature's Ring"));
      expect(pics).toHaveLength(2);
      fireEvent.pointerDown(pics[1]!);
      expect(onDragGear.mock.calls[0]!.slice(1)).toEqual(['natures_ring', 1]);
      unmount();
    }
  });
});
