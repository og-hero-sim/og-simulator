// @vitest-environment jsdom
/** Players' suggestions of 29 and 30 December 2026: settings as a code, hold to drag, the artifact on the weapon, animations. */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadProfile } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { LayoutSchema } from '../../src/engine/model';
import { GearEditor } from '../../src/ui/components/GearEditor';
import { HOLD_MS, beginDrag, dragState } from '../../src/ui/drag';
import { useLeaving } from '../../src/ui/leaving';
import { DEFAULT_SETTINGS, getSettings, reloadSettings, setSettings } from '../../src/ui/settings';
import { applySettings, readSettingsCode, settingsCode } from '../../src/ui/settingsCode';

const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
beforeEach(() => {
  localStorage.clear();
  reloadSettings();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('settings as a code', () => {
  it('carries the settings, folded boxes and views to another browser, and nothing else', () => {
    setSettings({ lightTheme: true, shopCosts: true, maxEverything: true });
    localStorage.setItem('og-sim/folded/battle.gear', '1');
    localStorage.setItem('og-sim/box-view/gear', 'compact');
    localStorage.setItem('og-sim/account', 'secret');
    const code = settingsCode(getSettings());
    localStorage.clear();
    reloadSettings();
    setSettings({ abbrevSearch: false });
    const read = readSettingsCode(` ${code}\n`)!;
    expect(JSON.stringify(read)).not.toContain('secret');
    applySettings(read);
    expect(getSettings()).toEqual({ ...DEFAULT_SETTINGS, lightTheme: true, shopCosts: true });
    expect(localStorage.getItem('og-sim/folded/battle.gear')).toBe('1');
    expect(localStorage.getItem('og-sim/box-view/gear')).toBe('compact');
  });
  it("refuses what isn't one, and drops what could load something from elsewhere", () => {
    for (const bad of ['', 'hello', 'OGS1.', 'OGS1.!!!', `OGS1.${btoa('[]')}`]) expect(readSettingsCode(bad), bad).toBeNull();
    const code = `OGS1.${btoa(JSON.stringify({ s: { colorRules: [{ sel: '@import url(//x);a', prop: 'color', value: '#ffffff' }, { sel: '.panel', prop: 'color', value: '#ffffff' }], nonsense: 1 }, b: { 'og-sim/account': 'x' } }))}`;
    expect(readSettingsCode(code)).toEqual({ settings: { colorRules: [{ sel: '.panel', prop: 'color', value: '#ffffff' }] }, views: {} });
  });
});

describe('a finger on an item in the list', () => {
  const press = () => beginDrag({ button: 0, clientX: 10, clientY: 10, pointerType: 'touch' } as never, { kind: 'item', id: 'rock', item: 'rock', rotation: 0, grab: 0, inCell: { x: 0.5, y: 0.5 }, scope: 'build' });
  it('held for a moment picks the item up, and the list under it stays still', () => {
    vi.useFakeTimers();
    press();
    const scrolls = () => fireEvent(window, new Event('touchmove', { cancelable: true }));
    expect(scrolls()).toBe(true);
    vi.advanceTimersByTime(HOLD_MS + 1);
    expect(dragState()?.id).toBe('rock');
    expect(scrolls()).toBe(false);
    fireEvent(window, new MouseEvent('pointerup', { clientX: 10, clientY: 10 }));
    expect(dragState()).toBeNull();
  });
  it('that scrolls the list first (the browser takes the touch over) picks nothing up', () => {
    vi.useFakeTimers();
    press();
    fireEvent(window, new Event('pointercancel'));
    vi.advanceTimersByTime(HOLD_MS + 1);
    expect(dragState()).toBeNull();
  });
});

it("the weapon's picture shows its artifact: its stars, or greyed when it isn't owned", () => {
  const weapon = [...data.gear.values()].find((g) => g.slot === 'weapon' && g.artifact?.icon)!;
  const show = (artifacts: string) => {
    const profile = loadProfile({ path: 'p.yaml', text: `basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\nheroes: [{ id: erwen, stars: 9 }]\nactive_hero: erwen\ngear: { weapon: { id: ${weapon.id}, rarity: epic } }\n${artifacts}` }, data).profile!;
    render(<GearEditor data={data} profile={profile} update={() => {}} loadout={buildLoadout(data, profile, LayoutSchema.parse({ placements: [] }))} compact />);
    const badge = document.querySelector('.slot-artifact')!;
    const out = [document.querySelector('.pic-stars')!.textContent, badge.classList.contains('off')];
    cleanup();
    return out;
  };
  expect(show(`artifacts: [{ id: ${weapon.id}, stars: 4 }]\n`)).toEqual(['★4', false]);
  expect(show('')).toEqual(['★-', true]);
});

describe('closing that shows', () => {
  const Box = ({ text }: { text: string | null }) => {
    const [shown, leaving] = useLeaving(text);
    return shown ? <p className={leaving ? 'leaving' : ''}>{shown}</p> : null;
  };
  afterEach(() => void delete (document as { getAnimations?: unknown }).getAnimations);
  it('stays a moment on its way out; without animations it goes at once', () => {
    vi.useFakeTimers();
    const { rerender, container } = render(<Box text="Saved" />);
    rerender(<Box text={null} />);
    expect(container.textContent).toBe('');
    document.getAnimations = () => [];
    rerender(<Box text="Saved" />);
    rerender(<Box text={null} />);
    expect(screen.getByText('Saved').className).toBe('leaving');
  });
});
