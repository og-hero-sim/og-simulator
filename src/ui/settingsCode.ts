/**
 * Settings as a code to share (Discord suggestion, 2026-12-29): every setting that isn't the default, where the Build
 * page's boxes are, which are folded and which show pictures. No builds and nothing of the account.
 */
import { rereadFolded } from './components/Panel';
import { rereadBoxViews } from './components/SlotTiles';
import { DEFAULT_SETTINGS, SETTINGS_VERSION, type Settings, setSettings } from './settings';

const START = 'OGS1.';
const VIEW_KEYS = /^og-sim\/(box-view|folded)\/[a-z._-]{1,40}$/;
/** About the numbers or a tool that's on, not about how the site looks. */
const NOT_SHARED: (keyof Settings)[] = ['maxEverything', 'colorEdit'];

export interface SharedSettings {
  settings: Partial<Settings>;
  views: Record<string, string>;
}

export function settingsCode(settings: Settings): string {
  const changed = Object.entries(settings).filter(([k, v]) => !NOT_SHARED.includes(k as keyof Settings) && JSON.stringify(v) !== JSON.stringify(DEFAULT_SETTINGS[k as keyof Settings]));
  const views: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)!;
    if (VIEW_KEYS.test(k)) views[k] = localStorage.getItem(k)!;
  }
  const text = JSON.stringify({ v: SETTINGS_VERSION, s: Object.fromEntries(changed), b: views });
  const bytes = new TextEncoder().encode(text);
  return START + btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** What a code holds; null when it isn't a settings code. The settings themselves are checked by setSettings. */
export function readSettingsCode(code: string): SharedSettings | null {
  const c = code.trim();
  if (!c.startsWith(START)) return null;
  try {
    const bytes = Uint8Array.from(atob(c.slice(START.length).replace(/-/g, '+').replace(/_/g, '/')), (x) => x.charCodeAt(0));
    const raw = JSON.parse(new TextDecoder().decode(bytes)) as { s?: unknown; b?: unknown };
    if (!raw || typeof raw.s !== 'object' || !raw.s) return null;
    const settings = Object.fromEntries(Object.entries(raw.s).filter(([k]) => k in DEFAULT_SETTINGS && !NOT_SHARED.includes(k as keyof Settings))) as Partial<Settings>;
    // Somebody else's colours: only plain selectors, nothing that could load a file.
    if (Array.isArray(settings.colorRules)) settings.colorRules = settings.colorRules.filter((r) => typeof r?.sel === 'string' && !/[@;<\\{}]|url\s*\(/i.test(r.sel));
    const views = Object.fromEntries(Object.entries((raw.b ?? {}) as Record<string, unknown>).filter(([k, v]) => VIEW_KEYS.test(k) && typeof v === 'string' && v.length < 12)) as Record<string, string>;
    return { settings, views };
  } catch {
    return null;
  }
}

/** Uses them in place of mine: what the code doesn't name goes back to its default, as it is for whoever made it. */
export function applySettings({ settings, views }: SharedSettings) {
  const mine = Object.fromEntries(Object.entries(DEFAULT_SETTINGS).filter(([k]) => !NOT_SHARED.includes(k as keyof Settings))) as Partial<Settings>;
  setSettings({ ...mine, ...settings });
  try {
    for (const k of Object.keys(localStorage)) if (VIEW_KEYS.test(k)) localStorage.removeItem(k);
    for (const [k, v] of Object.entries(views)) localStorage.setItem(k, v);
  } catch {
    /* a convenience only */
  }
  rereadFolded();
  rereadBoxViews();
}
