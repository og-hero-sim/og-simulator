/**
 * Sorting and searching the build ladder (the owner, 2026-12-30: "let the user search for builds matching their inputted mythics and
 * additional mythic copies to make +x weapons", "Don't apply filters by default, but save their previous preferences", "sort builds by
 * elo and search by every metric"). Kept in this browser, and only for this page: the profile doesn't know about it.
 */
import { copiesNeeded, mythicNeeds } from '../../engine/arena/account';
import type { ShownBuild } from '../../engine/arena/ladder';
import { gearIds, linkInfo } from '../../engine/arena/league';
import type { GameData } from '../../engine/loader';
import { nameMatches } from './browser';
import { kindNames } from './ladderKinds';
import { remember, rememberedJson } from '../remember';

interface Metric {
  id: string;
  name: string;
  unit?: '%' | '★' | '+' | 'K';
  title: string;
  /** Null: this build has none, or it isn't known yet. */
  of: (b: ShownBuild) => number | null;
}

const foes = (b: ShownBuild) => b.wins.filter((_, i) => i !== b.at);
const share = (n: number, of: number) => (of ? Math.round((1000 * n) / of) / 10 : null);
const most = (xs: number[]) => (xs.length ? Math.max(...xs) : null);

/** Everything a build can be sorted and searched by, in the order it's listed. */
export const METRICS: readonly Metric[] = [
  { id: 'rating', name: 'Elo', title: 'Like in chess: 400 more means 10 wins for each loss. The top builds are around 2500', of: (b) => b.rating },
  { id: 'beats', name: 'Builds beaten', unit: '%', title: 'How many of the other builds it wins more than half its fights against', of: (b) => share(foes(b).filter((w) => w > 50).length, foes(b).length) },
  { id: 'average', name: 'Average wins', unit: '%', title: 'Fights won against all other builds, each counting the same', of: (b) => share(foes(b).reduce((x, y) => x + y, 0), 100 * foes(b).length) },
  { id: 'worst', name: 'Worst matchup', unit: '%', title: 'Fights won against the build it does worst against', of: (b) => (foes(b).length ? Math.min(...foes(b)) : null) },
  { id: 'cost', name: 'Coins', title: "What the bag's items cost, less what its skins bring in", of: (b) => b.cost ?? null },
  { id: 'achievable', name: 'Achievable', unit: '%', title: 'How much of the bag a good player gets from the shop', of: (b) => b.achievable ?? null },
  { id: 'mythics', name: 'Mythic pieces', title: 'Gear pieces that are Mythic', of: (b) => b.account.gear.filter((g) => g.rarity === 'mythic').length },
  { id: 'plus', name: 'Weapon level', unit: '+', title: "The weapon's +x", of: (b) => (b.entry.gear.weapon ? b.account.gear[0]!.tier : 0) },
  { id: 'hp', name: 'HP', unit: 'K', title: 'Its HP before its HP blessings, from its gear and gear levels', of: (b) => b.limits.stats!.hp / 1000 },
  { id: 'atk', name: 'ATK', unit: 'K', title: 'Its ATK, from its gear and gear levels', of: (b) => b.limits.stats!.atk / 1000 },
  { id: 'hero', name: 'Hero stars', unit: '★', title: "The hero's stars", of: (b) => b.account.hero },
  { id: 'pets', name: 'Pet stars', unit: '★', title: 'The stars of its highest pet', of: (b) => most(Object.values(b.account.pets)) },
  { id: 'skins', name: 'Skin stars', unit: '★', title: 'The stars of its highest skin', of: (b) => most(Object.values(b.account.skins)) },
  { id: 'artifact', name: 'Artifact stars', unit: '★', title: "The stars of its weapon's artifact", of: (b) => b.account.artifact },
  { id: 'auras', name: 'PvP aura stars', unit: '★', title: 'The stars of its highest PvP aura', of: (b) => most(b.account.auras.filter((x) => x !== null)) },
  { id: 'blessings', name: 'Mythic blessings', title: 'Blessings that are Mythic', of: (b) => (b.entry.blessings ?? []).filter((id) => b.account.blessings[id] === 'mythic').length },
];
export const metricOf = (id: string): Metric => METRICS.find((m) => m.id === id) ?? METRICS[0]!;
export const metricText = (m: Metric, v: number | null) => (v === null ? '-' : m.unit === '+' ? `+${v}` : `${Math.round(v)}${m.unit ?? ''}`);

export interface LadderSearch {
  text: string;
  sort: string;
  /** Lowest first. */
  up: boolean;
  /** Lowest and highest allowed, by metric. */
  ranges: Record<string, { min?: number; max?: number }>;
  /** My Mythics: how many of each piece, and the extra copies there are for any weapon. `on`: only builds these can make. */
  mine: { on: boolean; have: Record<string, number>; copies: number };
  /** Only builds that lose more than half their fights against this one, by its code; '' = all (the owner, 2027-01-02). */
  losesTo: string;
  /** Only builds that are all of these kinds (ladderKinds.ts). */
  kinds: string[];
}

export const NO_SEARCH: LadderSearch = { text: '', sort: 'rating', up: false, ranges: {}, mine: { on: false, have: {}, copies: 0 }, losesTo: '', kinds: [] };

const KEY = 'og-sim/ladder-search';
const count = (x: unknown): number => (typeof x === 'number' && Number.isInteger(x) && x > 0 ? x : 0);

export function loadLadderSearch(): LadderSearch {
  const v = rememberedJson<Partial<LadderSearch> | null>(KEY, {});
  if (!v) return NO_SEARCH;
  const ranges = Object.entries(v.ranges ?? {}).flatMap(([id, r]) => {
    const ok = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);
    const [min, max] = [ok(r?.min), ok(r?.max)];
    return METRICS.some((m) => m.id === id) && (min !== undefined || max !== undefined) ? [[id, { ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}) }] as const] : [];
  });
  return {
    text: typeof v.text === 'string' ? v.text : '',
    sort: metricOf(String(v.sort)).id,
    up: v.up === true,
    ranges: Object.fromEntries(ranges),
    mine: { on: v.mine?.on === true, have: Object.fromEntries(Object.entries(v.mine?.have ?? {}).filter(([, n]) => count(n))), copies: count(v.mine?.copies) },
    losesTo: typeof v.losesTo === 'string' ? v.losesTo : '',
    kinds: Array.isArray(v.kinds) ? v.kinds.filter((k) => typeof k === 'string') : [],
  };
}

export function saveLadderSearch(s: LadderSearch): void {
  remember(KEY, JSON.stringify(s));
}

/** Whether my Mythics make this build: every Mythic piece it has, and enough copies for its weapon's +x. They move freely between weapons, so it's one number. */
export function canMake(data: GameData, mine: LadderSearch['mine'], b: ShownBuild): boolean {
  return copiesNeeded(data, b) <= mine.copies && Object.entries(mythicNeeds(b)).every(([id, n]) => (mine.have[id] ?? 0) >= n);
}

/** All names in a build: hero, class, name, kinds, player, items, gear, pets, links, skins and blessings. */
function namesIn(data: GameData, b: ShownBuild): string[] {
  const e = b.entry;
  const hero = data.heroes.get(e.hero)!;
  const of = (ids: readonly string[] | undefined, from: ReadonlyMap<string, { name: string }>) => [...new Set(ids ?? [])].flatMap((id) => from.get(id)?.name ?? []);
  return [
    hero.name, hero.class, b.name, ...kindNames(data, b), ...(b.by ? [b.by] : []),
    ...of(e.placements.map((p) => p.item), data.items), ...of(gearIds(e.gear), data.gear), ...of(e.pets, data.pets), ...of(e.blessings, data.blessings),
    ...e.links.map((l) => linkInfo(data, l).name),
    ...(e.skins ?? []).flatMap((id) => { const s = data.skins.get(id); return s ? [s.name, ...(s.skill ? [s.skill.name] : [])] : []; }),
  ];
}

/** Each part between commas has to be somewhere in the build: as one name, or its words each in a name ("rose spike"). */
function textMatches(names: readonly string[], text: string): boolean {
  const some = (q: string) => names.some((n) => nameMatches(n, q));
  return text.split(',').map((x) => x.trim()).filter(Boolean).every((q) => some(q) || q.split(/\s+/).every(some));
}

/** How many are on in the Filters box. */
export const boxFiltersOn = (s: LadderSearch): number => Object.keys(s.ranges).length + Number(!!s.losesTo) + s.kinds.length;
/** How many filters are on, the text and my Mythics included. */
export const filtersOn = (s: LadderSearch): number => boxFiltersOn(s) + Number(s.mine.on) + Number(!!s.text.trim());

/** The search as it works on these builds: one that has left the ladder can't be lost to any more, and a kind nobody has isn't there to switch off. */
export function searchOn(builds: readonly ShownBuild[], s: LadderSearch): LadderSearch {
  const losesTo = builds.some((b) => b.code === s.losesTo) ? s.losesTo : '';
  const kinds = s.kinds.filter((k) => builds.some((b) => b.kinds?.includes(k)));
  return losesTo === s.losesTo && kinds.length === s.kinds.length ? s : { ...s, losesTo, kinds };
}

/** The builds that fit, sorted; what isn't known goes last, and ties stay in the rating's order. */
export function searchLadder(data: GameData, builds: readonly ShownBuild[], s: LadderSearch): ShownBuild[] {
  const foe = builds.find((b) => b.code === s.losesTo);
  const fits = (b: ShownBuild) =>
    (!foe || b.wins[foe.at]! < 50) &&
    s.kinds.every((k) => b.kinds?.includes(k)) &&
    Object.entries(s.ranges).every(([id, { min, max }]) => {
      const v = metricOf(id).of(b);
      return v !== null && v >= (min ?? -Infinity) && v <= (max ?? Infinity);
    }) &&
    (!s.mine.on || canMake(data, s.mine, b)) &&
    (!s.text.trim() || textMatches(namesIn(data, b), s.text));
  const by = metricOf(s.sort);
  const value = new Map(builds.map((b) => [b, by.of(b)] as const));
  return builds.filter(fits).sort((a, b) => {
    const [x, y] = [value.get(a)!, value.get(b)!];
    if (x === y) return a.place - b.place;
    return x === null ? 1 : y === null ? -1 : s.up ? x - y : y - x;
  });
}
