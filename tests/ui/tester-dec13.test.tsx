// @vitest-environment jsdom
/** Tester's Discord suggestions (user, 2026-12-13): turn around the clicked tile, compact row size, hide the sidebar. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildLoadout } from '../../src/engine/loadout';
import { DEFAULT_SETTINGS, getSettings, setSettings } from '../../src/ui/settings';
import { turnInBag, turnedCells, defFor } from '../../src/ui/state/bagEdit';
import { withIds, type UiLayout } from '../../src/ui/state/layoutOps';
import { setPointerCell } from '../../src/ui/state/pointerCell';
import { makeData, makeProfile } from '../helpers';

const data = makeData();
const profile = makeProfile(data);
const FULL = Array.from({ length: 32 }, () => 1);
const ui = (placements: { id: string; item: string; x: number; y: number }[]): UiLayout =>
  withIds({ bag: { width: 8, height: 4, mask: FULL }, placements } as never) as UiLayout;
const lo = (l: UiLayout) => buildLoadout(data, profile, l as Parameters<typeof buildLoadout>[2]);

afterEach(() => {
  cleanup();
  setPointerCell(null);
  setSettings({ ...DEFAULT_SETTINGS });
});
beforeEach(() => localStorage.clear());

describe('turning a placed item around the tile you click', () => {
  it('the clicked cell stays put through every turn', () => {
    setSettings({ placedSquarePivot: 'cursor', placedOtherPivot: 'cursor' });
    const l = ui([{ id: 's', item: 'sword', x: 3, y: 1 }]);
    const loadout = lo(l);
    let p = { id: 's', item: 'sword', x: 3, y: 1, rotation: 0 as 0 | 90 | 180 | 270 };
    const cells0 = turnedCells(defFor(loadout, { kind: 'placed', id: 's', item: 'sword' }), 0)!;
    expect(cells0.length).toBeGreaterThan(1);
    const clicked = { x: cells0[1]!.x + p.x, y: cells0[1]!.y + p.y };
    setPointerCell(clicked);
    for (let k = 0; k < 4; k++) {
      p = { ...p, ...turnInBag(loadout, p) };
      const now = turnedCells(defFor(loadout, { kind: 'placed', id: 's', item: 'sword' }), p.rotation)!;
      expect(now.some((c) => c.x + p.x === clicked.x && c.y + p.y === clicked.y)).toBe(true);
    }
    expect(p).toMatchObject({ x: 3, y: 1, rotation: 0 });
  });

  it('with the pointer off the item it turns around its centre, and the setting is kept', async () => {
    setSettings({ placedOtherPivot: 'cursor' });
    setPointerCell({ x: 7, y: 3 });
    const l = ui([{ id: 's', item: 'sword', x: 3, y: 1 }]);
    const a = turnInBag(lo(l), { id: 's', item: 'sword', x: 3, y: 1, rotation: 0 });
    setSettings({ placedOtherPivot: 'center' });
    const b = turnInBag(lo(l), { id: 's', item: 'sword', x: 3, y: 1, rotation: 0 });
    expect(a).toEqual(b);
    expect(JSON.parse(localStorage.getItem('og-sim/settings')!).placedOtherPivot).toBe('center');
    localStorage.setItem('og-sim/settings', JSON.stringify({ placedSquarePivot: 'cursor' }));
    const { vi } = await import('vitest');
    vi.resetModules();
    const fresh = await import('../../src/ui/settings');
    expect(fresh.getSettings().placedSquarePivot).toBe('cursor');
  });
});

describe('Settings and the top bar', () => {
  const open = async () => {
    const { App } = await import('../../src/ui/App');
    const { browserStore } = await import('../../src/ui/saves');
    render(<App store={browserStore(localStorage)} />);
    return import('../../src/ui/settings');
  };

  it('"around the tile you click" is offered for items in the bag; pictures per row is a slider in the Items box', async () => {
    const { getSettings } = await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }, { timeout: 10000 }));
    const dialog = screen.getByRole('dialog', { name: 'Settings' });
    const selects = within(dialog).getAllByRole('combobox', { name: 'Other items' });
    const placed = selects[selects.length - 1] as HTMLSelectElement;
    expect([...placed.options].map((o) => o.textContent)).toContain('around the tile you click');
    fireEvent.change(placed, { target: { value: 'cursor' } });
    expect(getSettings().placedOtherPivot).toBe('cursor');
    // It moved from here to the box it's about (Discord suggestion, 2026-12-31).
    expect(within(dialog).queryByRole('slider', { name: 'Pictures per row' })).toBeNull();
    const slider = within(screen.getByRole('region', { name: 'Items' })).getByRole('slider', { name: 'Pictures per row' });
    fireEvent.change(slider, { target: { value: '9' } });
    expect(getSettings().compactCols).toBe(9);
    expect(document.documentElement.style.getPropertyValue('--compact-cols')).toBe('9');
    // All the way left: every item on one screen again. The list view has no pictures per row.
    fireEvent.change(slider, { target: { value: '2' } });
    expect(getSettings().compactCols).toBe(0);
    fireEvent.click(within(screen.getByRole('region', { name: 'Items' })).getByRole('radio', { name: 'List view' }));
    expect(screen.queryByRole('slider', { name: 'Pictures per row' })).toBeNull();
  }, 30000);

  it('the sidebar folds away and back, remembered', async () => {
    const { getSettings } = await open();
    const hide = await screen.findByRole('button', { name: 'Hide sidebar' }, { timeout: 10000 });
    expect(document.querySelector('.sidebar')).toBeTruthy();
    fireEvent.click(hide);
    expect(document.querySelector('.sidebar')).toBeNull();
    expect(document.querySelector('.shell')!.className).toContain('no-sidebar');
    expect(getSettings().sidebarHidden).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Show sidebar' }));
    expect(document.querySelector('.sidebar')).toBeTruthy();
  }, 30000);
});

describe('Checks pill', () => {
  it('shows error and warning counts, and opens the full list on a click (user, 2026-12-13: no Checks box)', async () => {
    const { IssuesPanel } = await import('../../src/ui/components/StatsPanel');
    const issues = [
      { level: 'error', code: 'x', message: 'Broken thing' },
      { level: 'warning', code: 'y', message: 'Odd thing' },
      { level: 'warning', code: 'z', message: 'Other odd thing' },
    ] as never;
    render(<IssuesPanel issues={issues} onSelect={() => {}} />);
    const box = screen.getByRole('region', { name: 'Checks' });
    expect(within(box).getByLabelText('1 error, 2 warnings')).toBeTruthy();
    expect(box.querySelector('.check-count.error')!.textContent).toBe('1');
    expect(box.querySelector('.check-count.warn')!.textContent).toBe('2');
    expect(box.textContent).not.toMatch(/Broken thing/);
    fireEvent.click(within(box).getByRole('button', { name: 'Show Checks' }));
    expect(box.textContent).toMatch(/Broken thing/);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(box.textContent).not.toMatch(/Broken thing/);
  });
});
