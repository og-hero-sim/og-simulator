/**
 * Keyboard shortcuts (user, 2026-12-13): every one listed in Settings › Keybinds and each can be changed. Your
 * changes are kept in the settings (`keybinds`: only the ones you changed), so new shortcuts added later still
 * get their defaults and nothing you set is reset.
 *
 * A shortcut is written like "Ctrl+Shift+E": Ctrl (⌘ on a Mac counts as Ctrl), Alt, Shift, then the key. Letters
 * and digits are read from the key's place on the keyboard, so Alt and Shift don't change them.
 */
import { NAMES, cleanKeybinds, normalizeCombo } from './keybindsCore';
import { getSettings } from './settings';

export { cleanKeybinds, normalizeCombo };

export interface KeyActionDef {
  id: string;
  label: string;
  group: string;
  keys: string[];
}

const pick = (n: number): KeyActionDef => ({ id: `list.pick${n}`, label: `Pick item ${n} of the list`, group: 'Item list', keys: [String(n % 10)] });

export const KEY_ACTIONS: KeyActionDef[] = [
  { id: 'bag.up', label: 'Move up', group: 'Bag', keys: ['ArrowUp'] },
  { id: 'bag.down', label: 'Move down', group: 'Bag', keys: ['ArrowDown'] },
  { id: 'bag.left', label: 'Move left', group: 'Bag', keys: ['ArrowLeft'] },
  { id: 'bag.right', label: 'Move right', group: 'Bag', keys: ['ArrowRight'] },
  { id: 'bag.rotate', label: 'Turn (also while dragging)', group: 'Bag', keys: ['Space'] },
  { id: 'bag.place', label: 'Put the item in', group: 'Bag', keys: ['Enter'] },
  { id: 'bag.remove', label: 'Remove', group: 'Bag', keys: ['Delete', 'Backspace'] },
  { id: 'bag.cancel', label: 'Let go / cancel', group: 'Bag', keys: ['Escape'] },
  { id: 'bag.undo', label: 'Undo', group: 'Bag', keys: ['Ctrl+Z'] },
  { id: 'bag.copy', label: 'Copy the selection', group: 'Bag', keys: ['Ctrl+C', 'Ctrl+D'] },
  { id: 'bag.cut', label: 'Remove the selection', group: 'Bag', keys: ['Ctrl+X'] },
  ...Array.from({ length: 10 }, (_, i) => pick(i + 1)),
  { id: 'build.save', label: 'Save build', group: 'Build', keys: ['Ctrl+S'] },
  { id: 'build.new', label: 'New build', group: 'Build', keys: ['Alt+N'] },
  { id: 'build.import', label: 'Import a build code', group: 'Build', keys: ['Alt+I'] },
  { id: 'build.export', label: 'Export (code and picture)', group: 'Build', keys: ['Alt+E'] },
  { id: 'build.preview', label: "Build list: show each build's bag", group: 'Build', keys: ['Alt+V'] },
  { id: 'shot.import', label: 'Screenshot → bag (pick or paste a picture)', group: 'Pictures', keys: ['Alt+S'] },
  { id: 'shot.copy', label: 'Copy a picture of the bag', group: 'Pictures', keys: ['Alt+C'] },
  { id: 'shot.download', label: 'Download a picture of the bag (PNG)', group: 'Pictures', keys: ['Alt+D'] },
  { id: 'app.settings', label: 'Settings', group: 'App', keys: ['Alt+Comma'] },
  { id: 'app.sidebar', label: 'Hide / show the sidebar', group: 'App', keys: ['Alt+B'] },
  { id: 'app.topbar', label: 'Hide / show the top bar', group: 'App', keys: ['Alt+T'] },
];

/** Mouse shortcuts and fixed keys: shown in Settings › Keybinds, not changeable. */
export const FIXED_SHORTCUTS: [string, string][] = [
  ['Ctrl+click an item', 'Add it to the selection, or take it out'],
  ['Shift+click, Shift+click', 'Select the items in the rectangle of tiles between the two clicks (a plain click cancels)'],
  ['Shift+drag', 'Draw a selection box'],
  ['Ctrl+Shift+click / drag', 'The same, with the other "which items" choice below'],
  ['Ctrl+V', 'Paste a picture of a bag: opens Screenshot → bag'],
  ['Typing', 'Goes to the item search'],
];

const DEFS = new Map(KEY_ACTIONS.map((a) => [a.id, a]));
export type KeyLike = { key: string; code?: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; shiftKey?: boolean };

/** The key itself, without modifiers ("" for a modifier key alone). */
export function keyName(e: KeyLike): string {
  if (['Control', 'Meta', 'Alt', 'Shift', 'AltGraph', 'OS'].includes(e.key)) return '';
  const code = e.code ?? '';
  const m = /^Key([A-Z])$/.exec(code) ?? /^Digit([0-9])$/.exec(code) ?? /^Numpad([0-9])$/.exec(code);
  if (m) return m[1]!;
  if (code === 'Comma') return 'Comma';
  const k = NAMES[e.key] ?? e.key;
  return k.length === 1 ? k.toUpperCase() : k;
}

/** A key press written as a shortcut, e.g. "Ctrl+Shift+E"; "" for a modifier alone. */
export function comboOf(e: KeyLike): string {
  const k = keyName(e);
  if (!k) return '';
  const mods = [e.ctrlKey || e.metaKey ? 'Ctrl' : '', e.altKey ? 'Alt' : '', e.shiftKey ? 'Shift' : ''].filter(Boolean);
  return [...mods, k].join('+');
}

/** The shortcuts of an action now (yours, else the default). */
export function keysFor(id: string, binds: Record<string, string[]> = getSettings().keybinds): string[] {
  return binds[id] ?? DEFS.get(id)?.keys ?? [];
}

/** Whether a key press is one of the action's shortcuts. */
export function matches(id: string, e: KeyLike, binds?: Record<string, string[]>): boolean {
  const c = comboOf(e);
  return !!c && keysFor(id, binds).includes(c);
}

/** The first of these actions the key press is a shortcut of. */
export function actionOf<T extends string>(ids: readonly T[], e: KeyLike): T | null {
  return ids.find((id) => matches(id, e)) ?? null;
}

/** Shortcuts given to more than one action: combo → action ids. */
export function conflicts(binds: Record<string, string[]>): Map<string, string[]> {
  const by = new Map<string, string[]>();
  for (const a of KEY_ACTIONS) for (const k of keysFor(a.id, binds)) by.set(k, [...(by.get(k) ?? []), a.id]);
  return new Map([...by].filter(([, ids]) => ids.length > 1));
}

/** Not while typing in a field or with a dialog open (other than for keys a dialog doesn't use). */
export function typing(e: { target: EventTarget | null }): boolean {
  const t = e.target as HTMLElement | null;
  return !!t?.closest?.('input, textarea, select, [contenteditable="true"]');
}

/** For showing a shortcut: "Ctrl+Comma" → "Ctrl+,", arrows as arrows. */
export function showCombo(c: string): string {
  return c.replace('Comma', ',').replace('ArrowUp', '↑').replace('ArrowDown', '↓').replace('ArrowLeft', '←').replace('ArrowRight', '→').replace('Plus', '+');
}

/**
 * An action's keys after one is changed: `old` replaced by `combo` in its place (null `old` = add `combo` at the
 * end). A key already in the list isn't added twice.
 */
export function rebindKeys(keys: string[], old: string | null, combo: string): string[] {
  if (old === null) return keys.includes(combo) ? keys : [...keys, combo];
  if (old === combo) return keys;
  return keys.includes(combo) ? keys.filter((k) => k !== old) : keys.map((k) => (k === old ? combo : k));
}
