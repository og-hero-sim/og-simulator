/** The app's keyboard shortcuts, typing into the item search, and clicking away from the selected item. */
import { useEffect, useRef } from 'react';
import type { Page } from '../components/Sidebar';
import { dragJustEnded } from '../drag';
import { comboOf, matches, typing } from '../keybinds';
import type { KeyAction } from '../state/layoutOps';

interface Inputs {
  tab: Page;
  selected: string | null;
  setSelected: (id: string | null) => void;
  setPinned: (key: string | null) => void;
  undo: () => void;
  duplicateSelected: () => void;
  onKey: (action: KeyAction) => void;
  /** What the shortcuts of Settings › Keybinds that work on any page do now, by their id. */
  actions: Record<string, () => void>;
}

export function useShortcuts({ tab, selected, setSelected, setPinned, undo, duplicateSelected, onKey, actions }: Inputs) {
  // Ctrl+C / D copies the selected item, Ctrl+X removes it, Ctrl+Z undoes (user, 2026-10-22): the left hand stays
  // round Ctrl. Not while typing in a field (those keys are the field's own there).
  const shortcuts = useRef({ undo, duplicateSelected, onKey });
  shortcuts.current = { undo, duplicateSelected, onKey };
  useEffect(() => {
    if (tab !== 'bag') return;
    const onDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      // As set in Settings › Keybinds (user, 2026-12-13).
      if (matches('bag.undo', e)) {
        e.preventDefault();
        shortcuts.current.undo();
      } else if (matches('bag.copy', e) && selected) {
        // Copying text on the page stays a copy.
        if (comboOf(e) === 'Ctrl+C' && window.getSelection?.()?.toString()) return;
        e.preventDefault();
        shortcuts.current.duplicateSelected();
      } else if (matches('bag.cut', e) && selected) {
        e.preventDefault();
        shortcuts.current.onKey('remove');
      }
    };
    window.addEventListener('keydown', onDown);
    return () => window.removeEventListener('keydown', onDown);
  }, [tab, selected]);
  // Typing anywhere on the Build tab goes to the item search (user, 2026-10-22), replacing what's there; not
  // while typing in another field, and not keys that do something in the bag (space, arrows, Delete …).
  useEffect(() => {
    if (tab !== 'bag') return;
    const onType = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1 || e.key === ' ') return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('input, textarea, select, [contenteditable="true"]') || document.querySelector('.dialog-backdrop')) return;
      const box = document.querySelector<HTMLInputElement>('.main.build .items-box input[aria-label="Search items"], .main.build .items-box input[aria-label="Search starting equipment"]');
      if (!box) return;
      e.preventDefault();
      box.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, e.key);
      box.dispatchEvent(new Event('input', { bubbles: true }));
      box.setSelectionRange(1, 1);
    };
    window.addEventListener('keydown', onType);
    return () => window.removeEventListener('keydown', onType);
  }, [tab]);
  // App-wide shortcuts (Settings › Keybinds, user 2026-12-13). Not while typing in a field or with a dialog open.
  const hot = useRef<Record<string, () => void>>({});
  hot.current = actions;
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || typing(e) || document.querySelector('.dialog-backdrop')) return;
      const id = Object.keys(hot.current).find((k) => matches(k, e));
      if (!id) return;
      e.preventDefault();
      hot.current[id]!();
    };
    window.addEventListener('keydown', onDown);
    return () => window.removeEventListener('keydown', onDown);
  }, []);
  // Escape lets go of the selection wherever the focus is on the Build tab (user, 2026-12-12: de-selecting felt
  // unreliable), not only with the bag focused; not in a field or a dialog, and a held item's Escape is its own.
  useEffect(() => {
    if (tab !== 'bag' || !selected) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('input, textarea, select, [contenteditable="true"], .bag, .storage') || document.querySelector('.dialog-backdrop')) return;
      setSelected(null);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [tab, selected]);
  // A click anywhere off the selected item lets go of it (user, 2026-10-22): in the bag box or anywhere else,
  // except on its details, the bag's own controls and dialogs.
  useEffect(() => {
    if (tab !== 'bag' || !selected) return;
    const onClickAway = (e: MouseEvent) => {
      if (dragJustEnded() || e.shiftKey) return;
      const t = e.target as HTMLElement | null;
      if (!t?.closest || t.closest('.item-cell, .stored-item, .bag-actions, .list-row, button, select, input, label, [role="complementary"], .item-dock, .dialog-backdrop, .sidebar, .side-rail, .message-toast')) return;
      setSelected(null);
      setPinned(null);
    };
    window.addEventListener('click', onClickAway);
    return () => window.removeEventListener('click', onClickAway);
  }, [tab, selected]);
}
