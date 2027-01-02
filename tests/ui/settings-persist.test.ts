// @vitest-environment jsdom
import { swapBoxes, usualPlaces, usualPuzzlePlaces } from '../../src/ui/arrange';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Settings must survive site updates (user, 2026-12-12): colours and other settings kept getting reset.
const KEY = 'og-sim/settings';
const fresh = async () => {
  vi.resetModules();
  return import('../../src/ui/settings');
};

describe('settings persist across updates', () => {
  beforeEach(() => localStorage.clear());

  it('an old stored copy (no version) keeps its colours and gets the version recorded', async () => {
    localStorage.setItem(KEY, JSON.stringify({ themeColors: { base: '#112233', accent: '#ff8800' }, warnColors: { warn: '#aaaa00', error: '#ff0000' }, rotationMs: 300 }));
    const s = await fresh();
    expect(s.getSettings().themeColors).toEqual({ base: '#112233', accent: '#ff8800' });
    expect(s.getSettings().warnColors).toEqual({ warn: '#aaaa00', error: '#ff0000' });
    s.setSettings({ autoSeed: true });
    const stored = JSON.parse(localStorage.getItem(KEY)!);
    expect(stored).toMatchObject({ v: s.SETTINGS_VERSION, autoSeed: true, rotationMs: 300, themeColors: { base: '#112233', accent: '#ff8800' } });
  });

  it('keeps keys it does not know (from an older or newer version of the site)', async () => {
    localStorage.setItem(KEY, JSON.stringify({ v: 99, someFutureSetting: { a: 1 }, lightTheme: true }));
    const s = await fresh();
    s.setSettings({ peekLingerMs: 300 });
    const stored = JSON.parse(localStorage.getItem(KEY)!);
    expect(stored).toMatchObject({ v: 99, someFutureSetting: { a: 1 }, lightTheme: true, peekLingerMs: 300 });
  });

  it('a save only changes the settings touched, so a stale tab cannot put back its old colours', async () => {
    const s = await fresh();
    // This tab loaded with no colours; another tab then picks some.
    localStorage.setItem(KEY, JSON.stringify({ v: 1, themeColors: { base: '#203040', accent: '#00ff88' } }));
    s.setSettings({ showSpawns: true });
    const stored = JSON.parse(localStorage.getItem(KEY)!);
    expect(stored.themeColors).toEqual({ base: '#203040', accent: '#00ff88' });
    expect(s.getSettings().themeColors).toEqual({ base: '#203040', accent: '#00ff88' });
  });

  it('picks up a change saved by another tab', async () => {
    const s = await fresh();
    localStorage.setItem(KEY, JSON.stringify({ v: 1, lightTheme: true }));
    window.dispatchEvent(new StorageEvent('storage', { key: KEY }));
    expect(s.getSettings().lightTheme).toBe(true);
  });

  it('an unreadable stored copy is kept aside, not lost', async () => {
    localStorage.setItem(KEY, '{broken');
    const s = await fresh();
    expect(s.getSettings()).toEqual(s.DEFAULT_SETTINGS);
    expect(localStorage.getItem('og-sim/settings-backup')).toBe('{broken');
  });

  it('a setting can still be cleared (null) and invalid values still fall back', async () => {
    localStorage.setItem(KEY, JSON.stringify({ themeColors: { base: '#112233', accent: '#ff8800' }, itemOpacity: 999 }));
    const s = await fresh();
    expect(s.getSettings().itemOpacity).toBe(100);
    s.setSettings({ themeColors: null });
    expect(s.getSettings().themeColors).toBeNull();
    expect(JSON.parse(localStorage.getItem(KEY)!).themeColors).toBeNull();
  });

  it('every setting changed from its default comes back the same after a reload', async () => {
    let s = await fresh();
    const mine = {
      animateRotation: true, rotationMs: 400, animatePlacing: false, placeMs: 50, squarePivot: 'center', otherPivot: 'top-right',
      placedSquarePivot: 'bottom-left', placedOtherPivot: 'cursor', itemLook: 'ring', itemOpacity: 30, itemSelectedOpacity: 80,
      gearLook: 'none', gearOpacity: 20, gearSelectedOpacity: 70, showSpawns: true, hideSpawns: true, autoSeed: true, lightTheme: true,
      themeColors: { base: '#101820', accent: '#33ccff' }, peekLingerMs: 500, fontScale: { app: 120, sidebar: 90, item: 110, battle: 80 },
      warnColors: { warn: '#ffee00', error: '#ff3300' },
      linkColor: "#123456",
      keybinds: { "bag.rotate": ["R"] } as Record<string, string[]>,
      maxEverything: true,
      colorEdit: true,
      colorRules: [{ sel: "button.primary", prop: "color", value: "#123456" }] as { sel: string; prop: "color"; value: string }[],
      boxSelect: "inside",
      abbrevSearch: false,
      compactCols: 17,
      sidebarHidden: true,
      itemsWidth: 420,
      arrangement: swapBoxes(usualPlaces(), 'bag', 'items'),
      puzzleArrangement: swapBoxes(usualPuzzlePlaces(false), 'play', 'score'),
      arenaArrangement: swapBoxes(usualPuzzlePlaces(true), 'play', 'items'),
      itemClick: 'hold',
      itemDetails: 'click',
      keepDetails: true,
      showSelectedName: false,
      shopCosts: true,
      messagePlace: 'bottom',
      numberKeys: true,
      battleAnimations: true,
      animationSpeed: 0.25,
      dotShape: 'diamond',
      dotSize: 140,
    } as const;
    s.setSettings(mine);
    s = await fresh();
    expect(s.getSettings()).toEqual(mine);
  });
});
