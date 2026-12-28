/**
 * Migrations between saved-file versions. Each step takes the raw YAML object of one version and returns
 * the raw object of the next; they're chained up to SAVE_VERSION. Never edit a step once released: add a
 * new one (and fixtures in tests/fixtures/saves/<version>/).
 *
 * Version 1 (no `version` field; until 2026-10-18): profile/profile.yaml held the whole setup (hero with
 * stars, links and blessings, gear, pets, owned skins with stars, equipped skins, quests done, HP / ATK /
 * Block). A layout's `setup` was put into whatever the profile had when the layout was loaded, so parts a
 * layout didn't save came from the profile.
 * Version 2: the account keeps only heroes' stars and links, and auras; each build keeps the rest.
 * Version 3 (2026-10-19): blessings, pets' and skins' stars, and HP / ATK / Block are account-wide again; a
 * build keeps its hero, gear, which pets and skins it brings, the bag (and storage) and the battle.
 * Version 4 (2026-10-20): the battle settings can name a chapter, and a typed-in enemy's attacks can inflict
 * statuses on hit and deal a % of max HP. Nothing older changes meaning.
 * Version 5 (2026-10-20): a build's skin can have its skill forced on (quest_forced). Nothing older changes.
 * Version 6 (2026-10-20): a typed-in attack's on-hit status can be gained by the attacker (self). Nothing older changes.
 * Version 7 (2026-11-06): the account can hold Combat Training and calculate HP / ATK / Block from it (stat_mode).
 * Left out = typed in, as before, so nothing older changes.
 * Version 8 (2026-11-06): Feline Mage is called Meow Mage in game, so its ids are renamed (the hero, its
 * blessings and its skin). Nothing else changes.
 * Version 9 (2026-12-12): a build can play a second hero at the same time (partner_hero, double-up event
 * modes). Left out = one hero, so nothing older changes.
 * Version 10 (2026-12-12): some items' shapes were corrected (RESHAPED_ITEMS_V10). A placed copy keeps the cells it
 * had and grows at the end its rotation points away from the dots (user, 2026-12-12); readBuild moves it to the
 * storage box if the new cells are blocked (reshape.ts).
 * Version 11 (2026-12-13): an artifact can be not owned ("-", user 2026-12-13). In the account, a weapon not
 * listed in `artifacts` now means not owned; before, it meant 0★. So an older account gets every artifact it
 * didn't list (ARTIFACT_WEAPONS_V10) at 0★, and plays exactly as before. Builds don't change.
 * Version 12 (2026-12-24): a build's pet can have lasting spawns from earlier rounds (kept: Large Venomous Spiders).
 * Left out = none, so nothing older changes.
 * Version 13 (2026-12-28): a build can say which game mode it was made for (game_mode). Left out = any, so nothing
 * older changes.
 * Version 14 (2026-12-28): Violet Assassin takes up 3x2, not a T (RESHAPED_ITEMS_V14). A placed copy keeps the T's
 * stem and fills the column on one side of it, or on the other side if that one is blocked; readBuild moves it to
 * the storage box if neither side is free (reshape.ts).
 */
import { DEFAULT_BASIC_STATS } from './files';
import { type Cell, type Rotation, rotateCell } from '../bag';
import type { SaveNote } from './salvage';

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? []) === JSON.stringify(b ?? []);

/** The version a raw file says it is: no `version` = 1 (files from before versioning). */
export function versionOf(raw: unknown): number {
  const v = isObj(raw) ? raw.version : undefined;
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 ? v : 1;
}

// ------------------------------------------------------------------ v1 → v2

/** v1 profile → v2 account. The whole v1 profile is kept (migrated_from_v1) for v1 builds that still need it. */
export function accountV1toV2(raw: Raw, notes: SaveNote[]): Raw {
  const heroes = list(raw.heroes).map((h) => (isObj(h) ? { id: h.id, stars: h.stars, ...(h.links !== undefined ? { links: h.links } : {}) } : h));
  const moved = ['blessings', 'gear', 'pets', 'skins', 'HP / ATK / Block'].filter((k) =>
    k === 'blessings' ? list(raw.heroes).some((h) => isObj(h) && isObj(h.blessings) && list(h.blessings.equipped).length > 0) : k === 'HP / ATK / Block' ? isObj(raw.basic_stats) : k === 'gear' ? isObj(raw.gear) : list(raw[k]).length > 0,
  );
  if (moved.length)
    notes.push({ level: 'info', message: `Account file updated to version 2: ${moved.join(', ')} are now saved with each build. Your old profile is kept inside the account file, so older builds load exactly as before.` });
  return {
    version: 2,
    heroes,
    ...(raw.auras !== undefined ? { auras: raw.auras } : {}),
    ...(raw.aura !== undefined ? { aura: raw.aura } : {}),
    migrated_from_v1: structuredClone(raw),
  };
}

/**
 * v1 build → v2 build, with v1's rule: whatever the build didn't save comes from the v1 profile it was used
 * with (`v1Profile`; null = not known, those parts start empty and a note says so).
 */
export function buildV1toV2(raw: Raw, v1Profile: Raw | null, notes: SaveNote[]): Raw {
  const s: Raw = isObj(raw.setup) ? raw.setup : {};
  const base: Raw = v1Profile ?? {};
  const fromProfile = (key: string, what: string, instead: string): unknown => {
    if (s[key] !== undefined) return s[key];
    if (v1Profile && base[key] !== undefined) return structuredClone(base[key]);
    notes.push({ level: 'warning', message: `This old build didn't save its ${what}, and the profile it was used with isn't known: ${instead}.` });
    return undefined;
  };
  const setupHero = isObj(s.hero) ? s.hero : null;
  const hero = (typeof raw.hero === 'string' ? raw.hero : null) ?? (typeof setupHero?.id === 'string' ? setupHero.id : null) ?? (typeof base.active_hero === 'string' ? base.active_hero : null);
  const profileHero = list(base.heroes).find((h): h is Raw => isObj(h) && h.id === hero) ?? null;
  const ownHero = setupHero && setupHero.id === hero ? setupHero : null;
  const blessings = ownHero?.blessings ?? profileHero?.blessings;
  if (ownHero && list(ownHero.links).length > 0 && !same(ownHero.links, profileHero?.links))
    notes.push({ level: 'warning', message: `Skill links are account-wide now: this build had ${JSON.stringify(ownHero.links)}, the Profile tab has ${JSON.stringify(profileHero?.links ?? [])} (used from now on).` });

  const equipped = list(s.equipped_skins ?? base.equipped_skins).filter((x): x is string => typeof x === 'string');
  const quests = list(s.skin_quests_done ?? base.skin_quests_done);
  const owned = list(base.skins).filter(isObj);
  const skins = equipped.flatMap((id) => {
    const o = owned.find((x) => x.id === id);
    // v1 only used an equipped skin I owned; keep it that way.
    if (!o) {
      notes.push({ level: 'warning', message: `Skin "${id}" was equipped but not owned in the profile, so it did nothing; removed from this build.` });
      return [];
    }
    return [{ id, stars: o.stars, quest_done: quests.includes(id) }];
  });

  const detailed = s.detailed_stats ?? base.detailed_stats;
  const out: Raw = { version: 2 };
  for (const [k, v] of Object.entries(raw)) if (k !== 'setup' && k !== 'hero' && k !== 'version') out[k] = v;
  out.hero = hero;
  if (blessings !== undefined) out.blessings = structuredClone(blessings);
  const gear = fromProfile('gear', 'gear', 'no gear equipped');
  if (gear !== undefined) out.gear = gear;
  const pets = fromProfile('pets', 'pets', 'no pets');
  if (pets !== undefined) out.pets = pets;
  out.skins = skins;
  const basic = fromProfile('basic_stats', 'HP / ATK / Block', `set to ${DEFAULT_BASIC_STATS.hp} / ${DEFAULT_BASIC_STATS.atk} / ${DEFAULT_BASIC_STATS.initial_block}, enter yours`);
  if (basic !== undefined) out.basic_stats = basic;
  if (isObj(detailed) && Object.keys(detailed).length > 0) out.detailed_stats = structuredClone(detailed);
  return out;
}

// ------------------------------------------------------------------ v2 → v3

/**
 * v2 account → v3. A version-2 account had no blessings, pet or skin stars or HP / ATK / Block (each build had
 * them); if it came from version 1, they're taken from the version-1 profile kept inside it. Otherwise they
 * start empty and the app fills them from the first build that has them (saves/legacy.ts).
 */
export function accountV2toV3(raw: Raw, notes: SaveNote[]): Raw {
  const v1 = isObj(raw.migrated_from_v1) ? raw.migrated_from_v1 : null;
  const v1Heroes = list(v1?.heroes).filter(isObj);
  const heroes = list(raw.heroes).map((h) => {
    if (!isObj(h)) return h;
    const b = v1Heroes.find((x) => x.id === h.id)?.blessings;
    return isObj(b) && list(b.equipped).length > 0 ? { ...h, blessings: structuredClone(b) } : h;
  });
  const out: Raw = { ...raw, version: 3, heroes };
  if (v1) {
    const pets = list(v1.pets).filter(isObj).map((p) => ({ id: p.id, stars: p.stars }));
    if (pets.length) out.pets = pets;
    const skins = list(v1.skins).filter(isObj).map((x) => ({ id: x.id, stars: x.stars }));
    if (skins.length) out.skins = skins;
    if (isObj(v1.basic_stats)) out.stats = structuredClone(v1.basic_stats);
  }
  notes.push({
    level: 'info',
    message: `Account file updated to version 3: Dragon's Blessings, pet and skin stars, and HP / ATK / Block are account-wide now (Profile tab)${v1 ? ', taken from your old profile' : "; they're filled in from your builds as you open them"}.`,
  });
  return out;
}

/** v2 build → v3: what's account-wide now goes to `legacy` (it wins until the app moves it into the account). */
export function buildV2toV3(raw: Raw, notes: SaveNote[] = []): Raw {
  const out: Raw = { ...raw, version: 3 };
  const legacy: Raw = {};
  const pets = list(raw.pets);
  const skins = list(raw.skins);
  // A version-2 build without blessings had none, whatever the hero had elsewhere.
  if (isObj(raw.blessings)) legacy.blessings = raw.blessings;
  else if (typeof raw.hero === 'string') legacy.blessings = { level: 1, equipped: [] };
  const starsOk = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0;
  pets.forEach((p, i) => {
    if (isObj(p) && p.stars !== undefined && !starsOk(p.stars))
      notes.push({ level: 'warning', message: `pets[${i}] (${String(p.id)}): ${JSON.stringify(p.stars)} isn't a number of stars, so it plays at your Profile's stars for it.` });
  });
  const petStars = pets.filter((p): p is Raw => isObj(p) && starsOk(p.stars)).map((p) => ({ id: p.id, stars: p.stars }));
  if (petStars.length) legacy.pets = petStars;
  const skinStars = skins.filter((x): x is Raw => isObj(x) && x.stars !== undefined).map((x) => ({ id: x.id, stars: x.stars }));
  if (skinStars.length) legacy.skins = skinStars;
  legacy.basic_stats = isObj(raw.basic_stats) ? raw.basic_stats : structuredClone(DEFAULT_BASIC_STATS);
  delete out.blessings;
  delete out.basic_stats;
  if (raw.pets !== undefined) out.pets = pets.map((p) => (isObj(p) ? Object.fromEntries(Object.entries(p).filter(([k]) => k !== 'stars')) : p));
  if (raw.skins !== undefined) out.skins = skins.map((x) => (isObj(x) ? Object.fromEntries(Object.entries(x).filter(([k]) => k !== 'stars')) : x));
  out.legacy = legacy;
  return out;
}

// ------------------------------------------------------------------ v3 → v4

/** v3 → v4 (account or build): only new optional settings, so nothing to change but the number. */
export function v3toV4(raw: Raw): Raw {
  return { ...raw, version: 4 };
}

// ------------------------------------------------------------------ v4 → v5

/** v4 → v5 (account or build): one new optional setting, so nothing to change but the number. */
export function v4toV5(raw: Raw): Raw {
  return { ...raw, version: 5 };
}

// ------------------------------------------------------------------ v5 → v6

/** v5 → v6 (account or build): one new optional setting, so nothing to change but the number. */
export function v5toV6(raw: Raw): Raw {
  return { ...raw, version: 6 };
}

// ------------------------------------------------------------------ v6 → v7

/** v6 → v7 (account or build): new optional account settings (training, stat_mode), so nothing to change but the number. */
export function v6toV7(raw: Raw): Raw {
  return { ...raw, version: 7 };
}

// ------------------------------------------------------------------ v7 → v8

/** Ids renamed in version 8 (user, 2026-11-06: the wiki's "Feline Mage" is "Meow Mage" in game). */
export const RENAMED_IDS_V8: Readonly<Record<string, string>> = {
  feline_mage: 'meow_mage',
  feline_mage_meow: 'meow_mage_meow',
  feline_mage_item_haste: 'meow_mage_item_haste',
  feline_mage_cool_splash: 'meow_mage_cool_splash',
};

/** Every string (and key) that is exactly an old id gets the new one, wherever it is in the file. */
function renameIds(v: unknown, map: Readonly<Record<string, string>>): unknown {
  if (typeof v === 'string') return map[v] ?? v;
  if (Array.isArray(v)) return v.map((x) => renameIds(x, map));
  if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [map[k] ?? k, renameIds(x, map)]));
  return v;
}

/** v7 → v8 (account or build): Feline Mage's ids become Meow Mage's. */
export function v7toV8(raw: Raw): Raw {
  return { ...(renameIds(raw, RENAMED_IDS_V8) as Raw), version: 8 };
}

// ------------------------------------------------------------------ v8 → v9

/** v8 → v9 (account or build): one new optional build setting (partner_hero), so nothing to change but the number. */
export function v8toV9(raw: Raw): Raw {
  return { ...raw, version: 9 };
}

// ------------------------------------------------------------------ v9 → v10

/**
 * Items whose shape changed in version 10, old and new footprint drawn on the same grid (the cells both share
 * are the same cells of the item). Sage Staff, Harpoon and Golden Harpoon: 4 cells long in game, not 3 (user, 2026-12-12).
 */
export const RESHAPED_ITEMS_V10: Readonly<Record<string, { name: string; from: string; to: string }>> = {
  staff_of_the_sage: { name: 'Staff of the Sage', from: '.o.o / o#o. / .#.. / .#..', to: '.o.o / o#o. / .#.. / .#.. / .#..' },
  harpoon: { name: 'Harpoon', from: '. / # / # / # / o', to: '# / # / # / # / o' },
  golden_harpoon: { name: 'Golden Harpoon', from: '. / # / # / # / o', to: '# / # / # / # / o' },
};

/** A placement whose item was reshaped: where it is now and the bag cells it gained. */
export interface ReshapedPlacement {
  item: string;
  x: number;
  y: number;
  rotation: Rotation;
  added: Cell[];
  /** What the notes say about the new shape, after the item's name ("is one cell longer now"). */
  change: string;
  /** Other places for the new shape, tried in order when the new cells are blocked. */
  alternatives?: { x: number; y: number; added: Cell[] }[];
}

const shapeCells = (footprint: string): Cell[] =>
  footprint.split('/').flatMap((row, y) => [...row.trim()].flatMap((ch, x) => (ch === '#' ? [{ x, y }] : [])));

/** Absolute cells of a shape drawn as in RESHAPED_ITEMS_V10, placed like the bag places it (rotated, bounding box at the origin). */
function placed(footprint: string, x: number, y: number, rotation: Rotation): Cell[] {
  const rot = shapeCells(footprint).map((c) => rotateCell(c, rotation));
  const minX = Math.min(...rot.map((c) => c.x));
  const minY = Math.min(...rot.map((c) => c.y));
  return rot.map((c) => ({ x: c.x - minX + x, y: c.y - minY + y }));
}

/**
 * Where a reshaped item's origin goes so the cells it shares with its old shape stay put: for a staff that grows
 * at its bottom, nothing changes unturned, but turned 180° (dots at the bottom) it grows upwards.
 */
export function reshapedOrigin(change: { from: string; to: string }, x: number, y: number, rotation: Rotation): { x: number; y: number; added: Cell[] } {
  const before = placed(change.from, 0, 0, rotation);
  const after = placed(change.to, 0, 0, rotation);
  // Any cell both shapes share must land on the same bag cell.
  const to = shapeCells(change.to);
  const inBoth = (a: Cell) => to.findIndex((c) => c.x === a.x && c.y === a.y);
  const i = shapeCells(change.from).findIndex((c) => inBoth(c) >= 0);
  const j = inBoth(shapeCells(change.from)[i]!);
  const nx = x + before[i]!.x - after[j]!.x;
  const ny = y + before[i]!.y - after[j]!.y;
  const old = new Set(placed(change.from, x, y, rotation).map((c) => `${c.x},${c.y}`));
  return { x: nx, y: ny, added: placed(change.to, nx, ny, rotation).filter((c) => !old.has(`${c.x},${c.y}`)) };
}

/** v9 → v10 (build): reshaped items in the bag keep their cells and grow at the far end (see RESHAPED_ITEMS_V10). */
export function buildV9toV10(raw: Raw, notes: SaveNote[], reshaped: ReshapedPlacement[] = [], what = 'Build'): Raw {
  const out: Raw = { ...raw, version: 10 };
  if (!Array.isArray(raw.placements)) return out;
  const grown = new Set<string>();
  out.placements = raw.placements.map((p) => {
    if (!isObj(p) || typeof p.item !== 'string' || !Object.hasOwn(RESHAPED_ITEMS_V10, p.item)) return p;
    if (typeof p.x !== 'number' || typeof p.y !== 'number') return p;
    const rotation = (p.rotation ?? 0) as Rotation;
    if (![0, 90, 180, 270].includes(rotation)) return p;
    const r = reshapedOrigin(RESHAPED_ITEMS_V10[p.item]!, p.x, p.y, rotation);
    reshaped.push({ item: p.item, x: r.x, y: r.y, rotation, added: r.added, change: 'is one cell longer now' });
    grown.add(RESHAPED_ITEMS_V10[p.item]!.name);
    return { ...p, x: r.x, y: r.y };
  });
  if (grown.size) notes.push({ level: 'info', message: `${what}: ${[...grown].join(', ')} ${grown.size > 1 ? 'are' : 'is'} one cell longer now, to match the game; each copy in the bag grew at the end away from its dots.` });
  return out;
}

/** v9 → v10 (account): nothing changes but the number. */
export function accountV9toV10(raw: Raw): Raw {
  return { ...raw, version: 10 };
}

/** The weapons that had an artifact when version 10 was current (frozen: an older account had each at 0★ unless it listed it). */
export const ARTIFACT_WEAPONS_V10: readonly string[] = ['spiral_spear', 'elderwood_bow', 'staff_of_vitality', 'meteor_hammer', 'primal_flame'];

/** v10 → v11 (account): every artifact it didn't list was at 0★, so it's listed at 0★ (not listed means not owned now). */
export function accountV10toV11(raw: Raw): Raw {
  const had = list(raw.artifacts);
  const listed = new Set(had.flatMap((a) => (isObj(a) && typeof a.id === 'string' ? [a.id] : [])));
  const added = ARTIFACT_WEAPONS_V10.filter((id) => !listed.has(id)).map((id) => ({ id, stars: 0 }));
  return { ...raw, artifacts: [...had, ...added], version: 11 };
}

/** v10 → v11 (build): nothing changes but the number. */
export function buildV10toV11(raw: Raw): Raw {
  return { ...raw, version: 11 };
}

// ------------------------------------------------------------------ v11 → v12

/** v11 → v12 (account or build): one new optional setting on a build's pets (kept), so nothing to change but the number. */
export function v11toV12(raw: Raw): Raw {
  return { ...raw, version: 12 };
}

// ------------------------------------------------------------------ v12 → v13

/** v12 → v13 (account or build): one new optional build setting (game_mode), so nothing to change but the number. */
export function v12toV13(raw: Raw): Raw {
  return { ...raw, version: 13 };
}

// ------------------------------------------------------------------ v13 → v14

/**
 * Items whose shape changed in version 14, drawn as in RESHAPED_ITEMS_V10. `to`: the ways the new shape can lie over
 * the old one, best first. Violet Assassin: 3x2 in game, not a T (user, 2026-12-28).
 */
export const RESHAPED_ITEMS_V14: Readonly<Record<string, { change: string; name: string; from: string; to: readonly string[] }>> = {
  violet_assassin: { name: 'Violet Assassin', change: 'takes up 3x2 cells now', from: '### / .#. / .#.', to: ['##. / ##. / ##.', '.## / .## / .##'] },
};

/** v13 → v14 (build): reshaped items in the bag stay over their old cells (see RESHAPED_ITEMS_V14). */
export function buildV13toV14(raw: Raw, notes: SaveNote[], reshaped: ReshapedPlacement[] = [], what = 'Build'): Raw {
  const out: Raw = { ...raw, version: 14 };
  if (!Array.isArray(raw.placements)) return out;
  const said = new Set<string>();
  out.placements = raw.placements.map((p) => {
    if (!isObj(p) || typeof p.item !== 'string' || !Object.hasOwn(RESHAPED_ITEMS_V14, p.item)) return p;
    if (typeof p.x !== 'number' || typeof p.y !== 'number') return p;
    const { x, y } = p as { x: number; y: number };
    const rotation = (p.rotation ?? 0) as Rotation;
    if (![0, 90, 180, 270].includes(rotation)) return p;
    const { name, change, from, to } = RESHAPED_ITEMS_V14[p.item]!;
    const [first, ...alternatives] = to.map((shape) => reshapedOrigin({ from, to: shape }, x, y, rotation));
    reshaped.push({ item: p.item, ...first!, rotation, change, alternatives });
    said.add(`${name} ${change}`);
    return { ...p, x: first!.x, y: first!.y };
  });
  for (const s of said) notes.push({ level: 'info', message: `${what}: ${s}, to match the game. Check its place in the bag.` });
  return out;
}

/** v13 → v14 (account): nothing changes but the number. */
export function accountV13toV14(raw: Raw): Raw {
  return { ...raw, version: 14 };
}
