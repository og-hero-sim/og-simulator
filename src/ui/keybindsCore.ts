/**
 * The parts of keybinds.ts that settings.ts needs while it loads (no import back to settings: a loop there would
 * run before these are defined and reset every setting, like the colour bug of 2026-12-12).
 */
export const MODS = ['Ctrl', 'Alt', 'Shift'] as const;
export const NAMES: Record<string, string> = { ' ': 'Space', Spacebar: 'Space', ',': 'Comma', '+': 'Plus', Esc: 'Escape', Del: 'Delete', Up: 'ArrowUp', Down: 'ArrowDown', Left: 'ArrowLeft', Right: 'ArrowRight' };


/** A shortcut as typed in storage, tidied ("shift+ctrl+e" → "Ctrl+Shift+E"); null when it isn't one. */
export function normalizeCombo(s: unknown): string | null {
  if (typeof s !== 'string' || !s.trim()) return null;
  const parts = s.split('+').map((x) => x.trim());
  // "Ctrl++" style: a trailing empty part means the Plus key.
  const key = parts.pop() || 'Plus';
  const mods = new Set(parts.map((x) => ({ control: 'Ctrl', ctrl: 'Ctrl', cmd: 'Ctrl', meta: 'Ctrl', alt: 'Alt', option: 'Alt', shift: 'Shift' })[x.toLowerCase()]));
  if (mods.has(undefined)) return null;
  const k = NAMES[key] ?? key;
  return [...MODS.filter((m) => mods.has(m)), k.length === 1 ? k.toUpperCase() : k].join('+');
}

/** Stored overrides, cleaned: known actions only, each a list of shortcuts (an empty list = no shortcut). */
export function cleanKeybinds(raw: unknown): Record<string, string[]> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, string[]> = {};
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(v)) continue;
    // Unknown ids are kept too: a newer version of the site may have them.
    out[id] = [...new Set(v.map(normalizeCombo).filter((x): x is string => !!x))];
  }
  return out;
}

