import { type Node as Arrangement, readArrangement, readPuzzleArrangement } from './arrange';
import { cleanKeybinds } from './keybindsCore';
/**
 * App settings (Settings in the sidebar, user 2026-10-20), kept in this browser: whether items visibly turn
 * when rotated and slide into place when dropped (and how long each takes), what an item turns around (in the bag, and while held; square items
 * and the others each have their own choice), and how the rarity colour shows behind items and gear.
 */
import { useSyncExternalStore } from 'react';
import { remember, remembered } from './remember';

/** A corner of the item's cells, or their centre: what stays put when it turns. */
export type Anchor = 'center' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
/** While held, it can also turn around the cursor. */
type Pivot = 'cursor' | Anchor;
export const ANCHORS: Anchor[] = ['center', 'top-left', 'top-right', 'bottom-left', 'bottom-right'];
/** How an item's rarity colour shows behind its picture: a full background, a ring round its cells, or not at all. */
export type RarityLook = 'full' | 'ring' | 'none';
export const RARITY_LOOKS: RarityLook[] = ['full', 'ring', 'none'];

/** The item dots' shape: a circle (as it always was here), a square, or a square on its corner. */
export type DotShape = 'circle' | 'square' | 'diamond';
export const DOT_SHAPES: DotShape[] = ['circle', 'square', 'diamond'];
export const DOT_MIN = 60;
export const DOT_MAX = 160;

export interface Settings {
  /** Items turn smoothly instead of jumping. */
  animateRotation: boolean;
  /** How long a turn takes (ms). */
  rotationMs: number;
  /** A dropped item slides from where it was let go into its place, instead of jumping there. */
  animatePlacing: boolean;
  /** How long that slide takes (ms). */
  placeMs: number;
  /** While dragging: what a square item (as wide as it's tall) turns around. */
  squarePivot: Pivot;
  /** While dragging: what any other item turns around. */
  otherPivot: Pivot;
  /** In the bag (not held): what a square item turns around ('cursor': the cell you clicked, tester 2026-12-12). */
  placedSquarePivot: Pivot;
  /** In the bag (not held): what any other item turns around. */
  placedOtherPivot: Pivot;
  /** Items (not gear): how the rarity colour shows, and how strongly (0–100), normally and when selected. */
  itemLook: RarityLook;
  itemOpacity: number;
  itemSelectedOpacity: number;
  /** The item dots (sockets) on the bag: their shape, and their size in % (Discord suggestion, 2027-01-02). */
  dotShape: DotShape;
  dotSize: number;
  /** Gear: the same. */
  gearLook: RarityLook;
  gearOpacity: number;
  gearSelectedOpacity: number;
  /** Old: a preview of where pets' spawned items go (spawns are shadow items in the bag now, see hideSpawns). Kept so saved settings round-trip. */
  showSpawns: boolean;
  /** Keep pets' and skins' spawned items out of the bag: the battle puts them in the first free spots (user, 2026-12-14). */
  hideSpawns: boolean;
  /** Every battle run picks a new seed by itself. */
  autoSeed: boolean;
  /** The light palette instead of the dark one (dark is the default, user 2026-12-12). */
  lightTheme: boolean;
  /** Your own two colours (user, 2026-12-12): the background and the highlight; null = the dark or light palette. */
  themeColors: ThemeColors | null;
  /** How long the Item box keeps a hovered item's details after the pointer leaves it (ms; user, 2026-12-12: 30% shorter than the old 350). */
  peekLingerMs: number;
  /** Text size per area, in % (user, 2026-12-12): the whole app, then the sidebar, item details and the Battle page on top of it. */
  fontScale: FontScale;
  /** Your own warning and error colours (user, 2026-12-12); null = the theme's. */
  warnColors: WarnColors | null;
  /** Third colour: the skill-link slot's background (null = the game's blue; user, 2026-12-13). */
  linkColor: string | null;
  /** Your changed keyboard shortcuts, by action (keybinds.ts); the rest keep their defaults (user, 2026-12-13). */
  keybinds: Record<string, string[]>;
  /** Which items a selection box takes: any with a tile in it, or only those fully in it. Ctrl+Shift does the other. */
  boxSelect: 'touch' | 'inside';
  /** Profile page: every hero, pet and skin counts as owned at max stars (testers; user 2026-12-13). */
  maxEverything: boolean;
  /** Advanced colours (user, 2026-12-13): Ctrl+click picking is on. */
  colorEdit: boolean;
  /** Advanced colours: each recoloured part (colorEdit.tsx), in order (later ones win). */
  colorRules: ColorRule[];
  /** Item search also finds abbreviations ("hb") and community nicknames ("BBB") (user, 2026-12-12). */
  abbrevSearch: boolean;
  /** The keys 1 … 9 and 0 pick up the item list's first ten items, with their numbers on them (owner, 2027-01-02: "Make it off by default but make it a setting"). */
  numberKeys: boolean;
  /** Pictures per row in the compact (pictures-only) item list (user, 2026-12-13); COMPACT_FIT = as many as it takes to show every item. */
  compactCols: number;
  /** Wide screens: the left sidebar folded away for more room (tester's Discord suggestion, 2026-12-13). */
  sidebarHidden: boolean;
  /** Wide screens: the item list's width in px, dragged with the border beside the bag; null = shared out by itself (tester, 2026-12-27). */
  itemsWidth: number | null;
  /** Wide screens: the Build page's boxes where you put them (arrange.ts); null = their usual places (tester, 2026-12-27). */
  arrangement: Arrangement | null;
  /** The same for the random puzzle and for the arena puzzle, which has a shop (Discord suggestion, 2027-01-02). */
  puzzleArrangement: Arrangement | null;
  arenaArrangement: Arrangement | null;
  /** What a click on an item in the item list does (tester, 2026-12-14); Ctrl+click and Shift+click do the other two (clickAction). */
  itemClick: ItemClick;
  /** When an item's details show in the Item box: on hover, or only on click (tester, 2026-12-14). */
  itemDetails: 'hover' | 'click';
  /** Item details in a box of their own (arranged boxes): the last item stays there after a click away (Discord suggestion, 2027-01-02). */
  keepDetails: boolean;
  /** Bag box: the selected item's name shows under the hint line (tester asked to hide it, user 2026-12-14: a setting, on by default). */
  showSelectedName: boolean;
  /** The item list shows what each item costs (the coin in the Items box; tester, 2026-12-28). */
  shopCosts: boolean;
  /** Where the app's messages show on a computer (owner, 2026-12-28: top right unless changed). */
  messagePlace: MessagePlace;
  /** The Battle page plays a finished fight as an animation (owner, 2026-12-31: "as an optional toggle"). */
  battleAnimations: boolean;
  /** How fast it plays: 1 = as in the game. */
  animationSpeed: number;
}
/** The speeds of the battle animations. */
export const ANIMATION_SPEEDS = [0.1, 0.25, 0.5, 1, 2];
type MessagePlace = 'top-right' | 'bottom-right' | 'bottom';
export const MESSAGE_PLACES: MessagePlace[] = ['top-right', 'bottom-right', 'bottom'];
export const COMPACT_MIN = 3;
/** Pictures per row: whatever fits every item on one screen (fitCols.ts), the default (user, 2026-12-24). */
export const COMPACT_FIT = 0;
/** Up to 20 pictures per row (tester, 2026-12-14: 12 wasn't enough on wide screens). */
export const COMPACT_MAX = 20;

/** A click on an item in the list: put it in the bag, put it on the cursor (the next click puts it down), or nothing (only its details). */
export type ItemClick = 'place' | 'hold' | 'none';
export const ITEM_CLICKS: ItemClick[] = ['place', 'hold', 'none'];
/** The other two, in order: Ctrl+click does the first, Shift+click the second (user, 2026-12-14: "that covers all 3"). */
export function otherClicks(setting: ItemClick): [ItemClick, ItemClick] {
  return ITEM_CLICKS.filter((c) => c !== setting) as [ItemClick, ItemClick];
}
/** What this click does: the setting, or with Ctrl / Shift held one of the other two. */
export function clickAction(setting: ItemClick, mods: { ctrl?: boolean; shift?: boolean }): ItemClick {
  const [ctrl, shift] = otherClicks(setting);
  return mods.ctrl ? ctrl : mods.shift ? shift : setting;
}

interface WarnColors {
  warn: string;
  error: string;
}
/** The themes' own warning colours, where yours start. */
export const DEFAULT_WARN_COLORS: Record<'dark' | 'light', WarnColors> = { dark: { warn: '#f2c14e', error: '#f37474' }, light: { warn: '#b45309', error: '#dc2626' } };

export interface FontScale {
  app: number;
  sidebar: number;
  item: number;
  battle: number;
}
export const FONT_AREAS: (keyof FontScale)[] = ['app', 'sidebar', 'item', 'battle'];
export const FONT_MIN = 70;
export const FONT_MAX = 150;

/** One recoloured part: a CSS selector, which colour, and the new colour. */
export interface ColorRule {
  sel: string;
  prop: 'color' | 'background-color' | 'border-color';
  value: string;
}

interface ThemeColors {
  /** Background: the page; panels and inputs are shades of it. */
  base: string;
  /** Highlight: buttons, the selected tab, links (gold by default). */
  accent: string;
}

/** The dark palette's own two colours, where Custom starts. */
/** The skill-link slot's in-game blue (sampled from the user's screenshot, 2026-12-13). */
/** The item list's filters need at least this much width. */
export const MIN_ITEMS = 300;
export const DEFAULT_LINK_COLOR = '#162357';

export const DEFAULT_THEME_COLORS: ThemeColors = { base: '#0d1017', accent: '#e3a94b' };

// In the bag an item has always kept its top-left corner when turned.
export const DEFAULT_SETTINGS: Settings = { animateRotation: false, rotationMs: 150, animatePlacing: true, placeMs: 120, squarePivot: 'cursor', otherPivot: 'cursor', placedSquarePivot: 'top-left', placedOtherPivot: 'top-left',
  // Pictures have always sat on a 55% background, full when selected.
  itemLook: 'full', itemOpacity: 55, itemSelectedOpacity: 100, gearLook: 'full', gearOpacity: 55, gearSelectedOpacity: 100,
  dotShape: 'circle',
  dotSize: 100,
  showSpawns: false,
  hideSpawns: false,
  autoSeed: false,
  lightTheme: false,
  themeColors: null,
  peekLingerMs: 245,
  fontScale: { app: 100, sidebar: 100, item: 100, battle: 100 },
  warnColors: null,
  linkColor: null,
  abbrevSearch: true,
  numberKeys: false,
  compactCols: COMPACT_FIT,
  sidebarHidden: false,
  itemsWidth: null,
  arrangement: null,
  puzzleArrangement: null,
  arenaArrangement: null,
  itemClick: 'place',
  itemDetails: 'hover',
  keepDetails: false,
  showSelectedName: true,
  shopCosts: false,
  messagePlace: 'top-right',
  battleAnimations: false,
  animationSpeed: 1,
  keybinds: {},
  boxSelect: 'touch',
  maxEverything: false,
  colorEdit: false,
  colorRules: [],
};

const KEY = 'og-sim/settings';
/** Where a stored copy that can't be read is kept, instead of being written over. */
const BACKUP_KEY = 'og-sim/settings-backup';
/**
 * The stored settings' format. Settings are never reset on an update (user, 2026-12-12): a new version only
 * migrates what changed, keeps every key it doesn't know (an older or newer version of the site may use it),
 * and a save changes only the settings you touched, so another tab, or a tab still running an older version,
 * can't put back its own copy of the rest.
 */
export const SETTINGS_VERSION = 2;
const listeners = new Set<() => void>();

type Stored = Record<string, unknown> & { v?: number };

/** The stored object as it is, unknown keys and all; null when there is nothing (or nothing readable). */
function readStored(): Stored | null {
  const text = remembered(KEY);
  if (text === null) return null;
  try {
    const raw = JSON.parse(text) as unknown;
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Stored;
  } catch {
    /* fall through */
  }
  // Unreadable: keep it aside rather than lose it.
  remember(BACKUP_KEY, text);
  return null;
}

/** Brings an older stored copy up to the current format. Each step only renames or reshapes; nothing is dropped. */
function migrateSettings(raw: Stored): Stored {
  const out: Stored = { ...raw };
  // v0 (no version) → v1: same keys; the version is just recorded from now on.
  if (!(typeof out.v === 'number' && out.v >= 1)) out.v = 1;
  // v1 → v2: 6 per row was the default, and saving any setting stored it. It becomes the new default; other numbers stay.
  if (out.v! < 2) {
    if (out.compactCols === 6) out.compactCols = COMPACT_FIT;
    out.v = 2;
  }
  return out;
}

function load(): Settings {
  return fromStored(readStored());
}

function fromStored(stored: Stored | null): Settings {
  try {
    const raw = migrateSettings(stored ?? {}) as Partial<Settings>;
    const pivot = (v: unknown): Pivot => (ANCHORS.includes(v as Anchor) ? (v as Anchor) : 'cursor');
    const anchor = (v: unknown): Pivot => (v === 'cursor' || ANCHORS.includes(v as Anchor) ? (v as Pivot) : 'top-left');
    const look = (v: unknown): RarityLook => (RARITY_LOOKS.includes(v as RarityLook) ? (v as RarityLook) : 'full');
    const pct = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : d);
    return {
      animateRotation: raw.animateRotation === true,
      rotationMs: typeof raw.rotationMs === 'number' && raw.rotationMs >= 0 ? Math.min(2000, raw.rotationMs) : DEFAULT_SETTINGS.rotationMs,
      animatePlacing: raw.animatePlacing !== false,
      placeMs: typeof raw.placeMs === 'number' && raw.placeMs >= 0 ? Math.min(2000, raw.placeMs) : DEFAULT_SETTINGS.placeMs,
      squarePivot: pivot(raw.squarePivot),
      otherPivot: pivot(raw.otherPivot),
      placedSquarePivot: anchor(raw.placedSquarePivot),
      placedOtherPivot: anchor(raw.placedOtherPivot),
      itemLook: look(raw.itemLook),
      itemOpacity: pct(raw.itemOpacity, DEFAULT_SETTINGS.itemOpacity),
      itemSelectedOpacity: pct(raw.itemSelectedOpacity, DEFAULT_SETTINGS.itemSelectedOpacity),
      gearLook: look(raw.gearLook),
      gearOpacity: pct(raw.gearOpacity, DEFAULT_SETTINGS.gearOpacity),
      gearSelectedOpacity: pct(raw.gearSelectedOpacity, DEFAULT_SETTINGS.gearSelectedOpacity),
      dotShape: DOT_SHAPES.includes(raw.dotShape as DotShape) ? (raw.dotShape as DotShape) : 'circle',
      dotSize: typeof raw.dotSize === 'number' && Number.isFinite(raw.dotSize) ? Math.max(DOT_MIN, Math.min(DOT_MAX, Math.round(raw.dotSize))) : DEFAULT_SETTINGS.dotSize,
      showSpawns: raw.showSpawns === true,
      hideSpawns: raw.hideSpawns === true,
      autoSeed: raw.autoSeed === true,
      lightTheme: raw.lightTheme === true,
      peekLingerMs: typeof raw.peekLingerMs === 'number' && Number.isFinite(raw.peekLingerMs) ? Math.max(0, Math.min(1000, Math.round(raw.peekLingerMs))) : DEFAULT_SETTINGS.peekLingerMs,
      fontScale: Object.fromEntries(
        FONT_AREAS.map((k) => {
          const v = (raw.fontScale as Partial<FontScale> | undefined)?.[k];
          return [k, typeof v === 'number' && Number.isFinite(v) ? Math.max(FONT_MIN, Math.min(FONT_MAX, Math.round(v))) : 100];
        }),
      ) as unknown as FontScale,
      warnColors: raw.warnColors && isHex(raw.warnColors.warn) && isHex(raw.warnColors.error) ? { warn: raw.warnColors.warn, error: raw.warnColors.error } : null,
      linkColor: isHex(raw.linkColor) ? raw.linkColor : null,
      abbrevSearch: raw.abbrevSearch !== false,
      numberKeys: raw.numberKeys === true,
      sidebarHidden: raw.sidebarHidden === true,
      itemsWidth: typeof raw.itemsWidth === 'number' && Number.isFinite(raw.itemsWidth) ? Math.max(MIN_ITEMS, Math.round(raw.itemsWidth)) : null,
      arrangement: readArrangement(raw.arrangement),
      puzzleArrangement: readPuzzleArrangement(raw.puzzleArrangement, false),
      arenaArrangement: readPuzzleArrangement(raw.arenaArrangement, true),
      itemClick: ITEM_CLICKS.includes(raw.itemClick as ItemClick) ? (raw.itemClick as ItemClick) : 'place',
      itemDetails: raw.itemDetails === 'click' ? 'click' : 'hover',
      keepDetails: raw.keepDetails === true,
      showSelectedName: raw.showSelectedName !== false,
      shopCosts: raw.shopCosts === true,
      messagePlace: MESSAGE_PLACES.includes(raw.messagePlace as MessagePlace) ? (raw.messagePlace as MessagePlace) : 'top-right',
      battleAnimations: raw.battleAnimations === true,
      animationSpeed: ANIMATION_SPEEDS.includes(raw.animationSpeed as number) ? (raw.animationSpeed as number) : 1,
      keybinds: cleanKeybinds(raw.keybinds),
      boxSelect: raw.boxSelect === 'inside' ? 'inside' : 'touch',
      maxEverything: raw.maxEverything === true,
      colorEdit: raw.colorEdit === true,
      colorRules: Array.isArray(raw.colorRules)
        ? (raw.colorRules as unknown[]).filter((r): r is ColorRule => {
            const x = r as Partial<ColorRule> | null;
            return !!x && typeof x.sel === 'string' && !/[{}]/.test(x.sel) && ['color', 'background-color', 'border-color'].includes(x.prop as string) && isHex(x.value);
          })
        : [],
      compactCols: typeof raw.compactCols === 'number' && Number.isFinite(raw.compactCols) && raw.compactCols !== COMPACT_FIT ? Math.max(COMPACT_MIN, Math.min(COMPACT_MAX, Math.round(raw.compactCols))) : DEFAULT_SETTINGS.compactCols,
      themeColors: raw.themeColors && isHex(raw.themeColors.base) && isHex(raw.themeColors.accent) ? { base: raw.themeColors.base, accent: raw.themeColors.accent } : null,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

let current: Settings = load();

/** Puts the chosen palette on the page (styles.css: dark by default, [data-theme='light'] for light). */
function applyTheme(s: Settings = current) {
  const root = globalThis.document?.documentElement;
  if (!root) return;
  // Text sizes: styles.css multiplies every font size by these.
  root.style.setProperty('--fs-app', String(s.fontScale.app / 100));
  root.style.setProperty('--fs-side', String(s.fontScale.sidebar / 100));
  root.style.setProperty('--fs-item', String(s.fontScale.item / 100));
  root.style.setProperty('--fs-battle', String(s.fontScale.battle / 100));
  root.dataset.dots = s.dotShape;
  root.style.setProperty('--dot', `${s.dotSize / 100}`);
  if (s.compactCols === COMPACT_FIT) root.style.removeProperty('--compact-cols');
  else root.style.setProperty('--compact-cols', String(s.compactCols));
  if (s.linkColor) root.style.setProperty('--link-slot', s.linkColor);
  else root.style.removeProperty('--link-slot');
  // Warning colours: yours over the theme's, with the same faint background.
  if (s.warnColors) {
    root.style.setProperty('--warn', s.warnColors.warn);
    root.style.setProperty('--warn-bg', rgba(s.warnColors.warn, 0.12));
    root.style.setProperty('--error', s.warnColors.error);
    root.style.setProperty('--error-bg', rgba(s.warnColors.error, 0.13));
  } else for (const k of ['--warn', '--warn-bg', '--error', '--error-bg']) root.style.removeProperty(k);
  for (const k of Object.keys(themeVars(DEFAULT_THEME_COLORS))) root.style.removeProperty(k);
  if (s.themeColors) {
    const vars = themeVars(s.themeColors);
    for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
    if (luminance(s.themeColors.base) > 0.45) root.dataset.theme = 'light';
    else delete root.dataset.theme;
    return;
  }
  if (s.lightTheme) root.dataset.theme = 'light';
  else delete root.dataset.theme;
}

// A function declaration (hoisted): load() runs at module start, above this line. As a const it threw there whenever
// colours were stored, and the catch reset every setting on each page load (user, 2026-12-12).
function isHex(v: unknown): v is string {
  return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
}
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (c: number[]) => `#${c.map((x) => Math.round(Math.max(0, Math.min(255, x))).toString(16).padStart(2, '0')).join('')}`;
/** Blend a towards b by t (0–1). */
const mix = (a: string, b: string, t: number) => toHex(rgb(a).map((x, i) => x + (rgb(b)[i]! - x) * t));
const rgba = (hex: string, a: number) => `rgba(${rgb(hex).join(', ')}, ${a})`;
/** Relative brightness, 0 (black) to 1 (white). */
export const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex).map((x) => {
    const c = x / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};

/** The page's colour variables (styles.css) made from the two colours: surfaces are shades of the background. */
function themeVars({ base, accent }: ThemeColors): Record<string, string> {
  const light = luminance(base) > 0.45;
  const toward = light ? '#000000' : '#ffffff';
  const text = light ? '#1d2330' : '#e8ebf1';
  return {
    '--bg': base,
    '--bg-glow': mix(base, accent, 0.08),
    '--panel': mix(base, toward, light ? 0.03 : 0.05),
    '--panel-2': mix(base, toward, light ? 0.06 : 0.09),
    '--input-bg': mix(base, light ? '#ffffff' : '#000000', 0.25),
    '--cell': mix(base, toward, light ? 0.1 : 0.13),
    '--cell-off': mix(base, light ? '#000000' : '#000000', light ? 0.22 : 0.3),
    '--text': text,
    '--muted': mix(text, base, 0.38),
    '--border': rgba(mix(base, toward, 0.6), 0.16),
    '--border-strong': rgba(mix(base, toward, 0.6), 0.3),
    '--accent': accent,
    '--accent-soft': rgba(accent, 0.15),
    '--on-accent': luminance(accent) > 0.35 ? '#1d1508' : '#ffffff',
  };
}
applyTheme();

export const getSettings = (): Settings => current;

export function setSettings(patch: Partial<Settings>) {
  // Start from what's stored now (another tab may have changed it), change only the patched settings.
  const stored = migrateSettings(readStored() ?? (JSON.parse(JSON.stringify(current)) as Stored));
  const next: Stored = { ...stored, ...(JSON.parse(JSON.stringify(patch)) as Stored), v: Math.max(SETTINGS_VERSION, typeof stored.v === 'number' ? stored.v : 0) };
  current = fromStored(next);
  applyTheme();
  remember(KEY, JSON.stringify(next));
  listeners.forEach((l) => l());
}

/** Picks up a change saved by another tab (or read again after storage changed). */
export function reloadSettings() {
  current = load();
  applyTheme();
  listeners.forEach((l) => l());
}

globalThis.window?.addEventListener?.('storage', (e: StorageEvent) => {
  if (e.key === KEY || e.key === null) reloadSettings();
});

export function useSettings(): Settings {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
    () => current,
  );
}
