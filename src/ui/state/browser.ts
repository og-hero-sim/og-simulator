/** Item browser entries and filters (SPEC §8): search by name; filter by class, hero, rarity, tag, kind. */
import type { GameData, Gear, Item } from '../../engine/loader';
import { RARITIES } from '../../engine/model';

export type EntryKind = 'item' | 'gear' | 'pet_spawn';

export interface BrowserEntry {
  id: string;
  name: string;
  /** Community nicknames (items' `aliases:`), searched too. */
  aliases: string[];
  kind: EntryKind;
  rarity: string | null;
  tags: string[];
  /** Empty = any class. */
  classes: string[];
  hero: string | null;
  /** Wiki data I haven't confirmed (the entry or any field). */
  unverified: boolean;
  needsShape: boolean;
  /** Effects only written as text so far. */
  textOnly: boolean;
  /** Shop price in coins (null: not known, or gear). */
  value: number | null;
  def: Item | Gear;
}

export interface BrowserFilter {
  text: string;
  /** '' = all. 'supply' = starting equipment available to the active hero. */
  kind: '' | EntryKind | 'supply';
  cls: string;
  hero: string;
  rarity: string;
  tag: string;
}

/** The hero filter's "Shared items" choice: only items that aren't any hero's exclusive (user, 2026-12-13). */
export const NO_EXCLUSIVES = '-shared';

export const EMPTY_FILTER: BrowserFilter = { text: '', kind: '', cls: '', hero: '', rarity: '', tag: '' };

export function browserEntries(data: GameData): BrowserEntry[] {
  const items: BrowserEntry[] = [...data.items.values()].map((i) => ({
    id: i.id,
    name: i.name,
    aliases: i.aliases,
    kind: i.kind === 'pet_spawn' ? 'pet_spawn' : 'item',
    rarity: i.rarity,
    tags: i.tags,
    classes: i.class_restriction,
    hero: i.hero_exclusive ?? null,
    unverified: !i.verified,
    needsShape: i.shape === null,
    textOnly: i.effects.length === 0 && i.effect_text !== '',
    value: i.value_unknown ? null : i.value,
    def: i,
  }));
  const gear: BrowserEntry[] = [...data.gear.values()].map((g) => ({
    id: g.id,
    name: g.name,
    aliases: [],
    kind: 'gear',
    rarity: null,
    tags: g.tags,
    classes: [],
    hero: null,
    unverified: !g.verified,
    needsShape: g.shape === null,
    textOnly: g.effects.length === 0,
    value: null,
    def: g,
  }));
  return [...items, ...gear].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * What the Items box lists: things you buy. Gear goes in through the Gear box, and pet or skin spawns are put in the
 * bag by their pet or skin, never bought (user, 2026-12-14: "remove pet items from the shop").
 */
export function shopEntries(data: GameData): BrowserEntry[] {
  return browserEntries(data).filter((e) => e.kind === 'item' && (e.def as Item).kind === 'item');
}

/**
 * Search by name, word by word (user, 2026-10-20): "h b" finds Hunter's Bow, every word typed being the start of
 * a word of the name, in order. Text that appears in the name (or id) as typed matches too.
 * Abbreviations too (tester, 2026-12-12): a typed word can stand for the starts of several words in a row, so
 * "hb" or "hunb" finds Hunter's Bow, "ssp" Spiral Spear's "S… Sp…" names. Words of the name can be skipped.
 * `abbrev` false (Settings, user 2026-12-12) turns that off: only the word-by-word search and text as typed.
 */
export function nameMatches(name: string, query: string, id = '', abbrev = true): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const n = name.toLowerCase();
  if (n.includes(q) || (id && id.includes(q))) return true;
  const words = n.replace(/['’]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  const typed = q.replace(/['’]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  if (!typed.length) return false;
  // fits(t, w): typed[t..] can be read as prefixes of words[w..], in order, each typed word starting a new name word.
  const seen = new Set<string>();
  const fits = (t: number, pos: number, w: number): boolean => {
    if (t === typed.length) return true;
    const tok = typed[t]!;
    if (pos === tok.length) return fits(t + 1, 0, w);
    const key = `${t},${pos},${w}`;
    if (seen.has(key)) return false;
    seen.add(key);
    for (let j = w; j < words.length; j++) {
      const word = words[j]!;
      // Abbreviations off (Settings): each typed word must start one word of the name, whole.
      for (let k = Math.min(word.length, tok.length - pos); k >= (abbrev ? 1 : tok.length - pos); k--) {
        if (word.startsWith(tok.slice(pos, pos + k)) && fits(t, pos + k, j + 1)) return true;
      }
    }
    return false;
  };
  return fits(0, 0, 0);
}

/** With a search typed: names that contain it as typed come first, abbreviation matches after (each group keeps its order). */
export function directFirst<T extends { name: string }>(list: T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return list;
  const direct = list.filter((e) => e.name.toLowerCase().includes(q));
  return direct.length === list.length ? list : [...direct, ...list.filter((e) => !e.name.toLowerCase().includes(q))];
}

/**
 * The search finds an entry by its name, or (abbreviations on) by one of its community nicknames, data `aliases:`
 * ("BBB" → Shadow Hunter, "Staves" → every staff; user, 2026-12-12).
 */
export function searchMatches(e: Pick<BrowserEntry, 'name' | 'id' | 'aliases'>, query: string, abbrev = true): boolean {
  return nameMatches(e.name, query, e.id, abbrev) || (abbrev && e.aliases.some((a) => nameMatches(a, query)));
}

export function filterEntries(entries: BrowserEntry[], f: BrowserFilter, supplyIds: ReadonlySet<string> = new Set(), abbrev = true): BrowserEntry[] {
  const text = f.text.trim().toLowerCase();
  return entries.filter((e) => {
    if (text && !searchMatches(e, text, abbrev)) return false;
    if (f.kind === 'supply') {
      if (!supplyIds.has(e.id)) return false;
    } else if (f.kind && e.kind !== f.kind) return false;
    // A class filter keeps items usable by that class (including universal ones).
    // A double-up build filters by both classes ("warrior+ranger").
    if (f.cls && e.classes.length > 0 && !e.classes.some((c) => f.cls.split('+').includes(c))) return false;
    if (f.hero === NO_EXCLUSIVES) {
      if (e.hero) return false;
    } else if (f.hero && e.hero !== f.hero) return false;
    if (f.rarity && e.rarity !== f.rarity) return false;
    if (f.tag && !e.tags.includes(f.tag)) return false;
    return true;
  });
}

export function allTags(entries: BrowserEntry[]): string[] {
  return [...new Set(entries.flatMap((e) => e.tags))].sort();
}

/** How the item list is ordered: by name, by value (cheapest first, unknown last), or by rarity (common first). */
export type BrowserSort = 'name' | 'value' | 'rarity';

export function sortEntries<T extends Pick<BrowserEntry, 'name' | 'value' | 'rarity'>>(entries: readonly T[], sort: BrowserSort): T[] {
  const byName = (a: T, b: T) => a.name.localeCompare(b.name);
  const rank = (r: string | null) => (r ? RARITIES.indexOf(r as (typeof RARITIES)[number]) : -1);
  const list = [...entries];
  if (sort === 'value') return list.sort((a, b) => (a.value ?? Infinity) - (b.value ?? Infinity) || byName(a, b));
  if (sort === 'rarity') return list.sort((a, b) => rank(a.rarity) - rank(b.rarity) || byName(a, b));
  return list.sort(byName);
}
