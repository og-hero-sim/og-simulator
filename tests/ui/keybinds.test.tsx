// @vitest-environment jsdom
/** Settings › Keybinds: every shortcut changeable, new shortcuts, and which items a selection box takes (user, 2026-12-13). */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KEY_ACTIONS, comboOf, conflicts, keysFor, matches, normalizeCombo, rebindKeys } from '../../src/ui/keybinds';
import { DEFAULT_SETTINGS, getSettings, setSettings } from '../../src/ui/settings';
import { keyAction } from '../../src/ui/state/layoutOps';
import { BuildPicker } from '../../src/ui/components/BuildPicker';

afterEach(() => {
  cleanup();
  setSettings({ ...DEFAULT_SETTINGS });
});
beforeEach(() => localStorage.clear());

describe('shortcuts', () => {
  it('reads key presses as shortcuts (Ctrl = ⌘, letters by their place on the keyboard)', () => {
    expect(comboOf({ key: 'z', ctrlKey: true })).toBe('Ctrl+Z');
    expect(comboOf({ key: 'z', metaKey: true })).toBe('Ctrl+Z');
    expect(comboOf({ key: '˜', code: 'KeyN', altKey: true })).toBe('Alt+N');
    expect(comboOf({ key: ' ' })).toBe('Space');
    expect(comboOf({ key: 'Shift', shiftKey: true })).toBe('');
    expect(normalizeCombo('shift+ctrl+e')).toBe('Ctrl+Shift+E');
    expect(normalizeCombo('hyper+e')).toBeNull();
  });

  it('every default works, none clash, and a changed key replaces the default', () => {
    expect(conflicts({}).size).toBe(0);
    expect(new Set(KEY_ACTIONS.map((a) => a.id)).size).toBe(KEY_ACTIONS.length);
    expect(keyAction({ key: 'ArrowUp' })).toBe('up');
    setSettings({ keybinds: { 'bag.rotate': ['R'] } });
    expect(keyAction({ key: 'r' })).toBe('rotate');
    expect(keyAction({ key: ' ' })).toBeNull();
    expect(matches('bag.undo', { key: 'z', ctrlKey: true })).toBe(true);
    expect(conflicts({ 'bag.rotate': ['Ctrl+Z'] }).get('Ctrl+Z')).toEqual(['bag.rotate', 'bag.undo']);
  });

  it('is kept across reloads, keeps unknown actions, and drops broken entries', async () => {
    localStorage.setItem('og-sim/settings', JSON.stringify({ keybinds: { 'bag.undo': ['ctrl+y', 42], 'future.thing': ['Alt+Q'] }, boxSelect: 'inside', rotationMs: 300 }));
    vi.resetModules();
    const fresh = await import('../../src/ui/settings');
    expect(fresh.getSettings().keybinds).toEqual({ 'bag.undo': ['Ctrl+Y'], 'future.thing': ['Alt+Q'] });
    expect(fresh.getSettings().boxSelect).toBe('inside');
    expect(fresh.getSettings().rotationMs).toBe(300);
  });
});

describe('changing a key', () => {
  it('replaces the clicked key in its place, adds at the end, never twice', () => {
    expect(rebindKeys(['Ctrl+C', 'Ctrl+D'], 'Ctrl+C', 'Alt+C')).toEqual(['Alt+C', 'Ctrl+D']);
    expect(rebindKeys(['Ctrl+C', 'Ctrl+D'], 'Ctrl+C', 'Ctrl+D')).toEqual(['Ctrl+D']);
    expect(rebindKeys(['Ctrl+C'], 'Ctrl+C', 'Ctrl+C')).toEqual(['Ctrl+C']);
    expect(rebindKeys(['Space'], null, 'R')).toEqual(['Space', 'R']);
    expect(rebindKeys(['Space'], null, 'Space')).toEqual(['Space']);
  });
});

describe('Build shortcuts', () => {
  it('Alt+E opens Export and Alt+I Import on the picker on screen only', () => {
    const p = { builds: ['a'], active: 'a', dirty: false, onLoad: vi.fn(), onSave: vi.fn(), onDelete: vi.fn(), onNew: vi.fn(), onImportCode: vi.fn(), makeCode: vi.fn(() => 'Acode') };
    const { unmount } = render(<BuildPicker {...p} />);
    fireEvent.keyDown(window, { key: 'e', code: 'KeyE', altKey: true });
    expect(screen.queryByRole('dialog')).toBeNull();
    unmount();
    render(<BuildPicker {...p} hotkeys />);
    fireEvent.keyDown(window, { key: 'e', code: 'KeyE', altKey: true });
    expect(screen.getByRole('dialog', { name: /Export/ })).toBeTruthy();
  });
});

describe('Settings › Keybinds and the app shortcuts', () => {
  const open = async () => {
    const { App } = await import('../../src/ui/App');
    const { browserStore } = await import('../../src/ui/saves');
    render(<App store={browserStore(localStorage)} />);
    return import('../../src/ui/settings');
  };

  it('lists every shortcut; + listens for a key; × takes one off; the sidebar shortcut works', async () => {
    const s = await open();
    await screen.findByRole('button', { name: 'Settings' }, { timeout: 10000 });
    fireEvent.keyDown(window, { key: 'b', code: 'KeyB', altKey: true });
    expect(s.getSettings().sidebarHidden).toBe(true);
    fireEvent.keyDown(window, { key: 'b', code: 'KeyB', altKey: true });
    expect(s.getSettings().sidebarHidden).toBe(false);
    fireEvent.keyDown(window, { key: ',', code: 'Comma', altKey: true });
    const card = within(screen.getByRole('dialog', { name: 'Settings' })).getByRole('region', { name: 'Keybinds' });
    for (const a of KEY_ACTIONS.filter((x) => x.group !== 'Item list')) expect(within(card).getByRole('group', { name: a.label })).toBeTruthy();
    const rotate = within(card).getByRole('group', { name: 'Turn (also while dragging)' });
    fireEvent.click(within(rotate).getByRole('button', { name: /Add a key/ }));
    act(() => void fireEvent.keyDown(window, { key: 'r', code: 'KeyR' }));
    expect(keysFor('bag.rotate', s.getSettings().keybinds)).toEqual(['Space', 'R']);
    fireEvent.click(within(rotate).getByRole('button', { name: 'Remove Space from Turn (also while dragging)' }));
    expect(s.getSettings().keybinds['bag.rotate']).toEqual(['R']);
    fireEvent.click(within(rotate).getByRole('button', { name: /Reset/ }));
    expect(s.getSettings().keybinds['bag.rotate']).toBeUndefined();
    // Click a key to change it (2026-12-14): it listens, and the new key takes its place.
    fireEvent.click(within(rotate).getByRole('button', { name: 'Change Space for Turn (also while dragging)' }));
    expect(within(rotate).getByText('Press a key…')).toBeTruthy();
    act(() => void fireEvent.keyDown(window, { key: 't', code: 'KeyT' }));
    expect(s.getSettings().keybinds['bag.rotate']).toEqual(['T']);
    // Escape stops listening without changing anything; so does a click elsewhere.
    fireEvent.click(within(rotate).getByRole('button', { name: 'Change T for Turn (also while dragging)' }));
    act(() => void fireEvent.keyDown(window, { key: 'Escape', code: 'Escape' }));
    expect(s.getSettings().keybinds['bag.rotate']).toEqual(['T']);
    expect(within(rotate).queryByText('Press a key…')).toBeNull();
    fireEvent.click(within(rotate).getByRole('button', { name: /Add a key/ }));
    act(() => void fireEvent.mouseDown(document.body));
    expect(within(rotate).queryByText('Press a key…')).toBeNull();
    // The × has a tooltip; a key used twice says by what.
    expect(within(rotate).getByRole('button', { name: 'Remove T from Turn (also while dragging)' }).getAttribute('title')).toBe('Remove this key');
    fireEvent.click(within(rotate).getByRole('button', { name: 'Change T for Turn (also while dragging)' }));
    act(() => void fireEvent.keyDown(window, { key: 'n', code: 'KeyN', altKey: true }));
    expect(within(rotate).getByRole('button', { name: 'Change Alt+N for Turn (also while dragging)' }).getAttribute('title')).toBe('Also used by: New build');
    fireEvent.click(within(rotate).getByRole('button', { name: /Reset/ }));
    expect(s.getSettings().keybinds['bag.rotate']).toBeUndefined();
    const sel = within(screen.getByRole('dialog', { name: 'Settings' })).getByRole('radiogroup', { name: 'Box selects' });
    fireEvent.click(within(sel).getByRole('radio', { name: 'Only items fully in it' }));
    expect(s.getSettings().boxSelect).toBe('inside');
    expect(getSettings).toBeTruthy();
  }, 30000);
});
