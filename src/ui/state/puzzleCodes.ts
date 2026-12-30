/**
 * Regular build codes in the puzzles (owner, 2026-12-30: "let me do regular exports from the puzzles to test the builds
 * in the regular simulator", "imports too"): the same codes as Export and Import on the Build page.
 */
import { parse as parseYaml, stringify } from 'yaml';
import { isSpawnItem } from '../../engine/combat/setup';
import type { GameData } from '../../engine/loader';
import { applySetup, setupFromProfile } from '../../engine/layoutSetup';
import type { LayoutData, Profile } from '../../engine/model';
import { accountOf, encodeOwnBuild, limitsOfAccount, nearestLeague } from '../../engine/arena/account';
import { type ArenaEntry, type Limits, entryOf, gearIds, keepSetup, linkChoices, loadoutOf, mythicPieces, sideOf } from '../../engine/arena/league';
import { shopItemsFor } from '../../engine/optimize';
import type { Slot } from '../../engine/enhanced';
import { type CodeParts, decodeBuildCode, encodeBuildCode, mergeCodeParts } from '../../engine/saves/buildCode';
import { readAccount, readBuild, writeAccount, writeBuild } from '../../engine/saves';
import { safeBuildName } from '../../engine/saves/names';
import type { Stored } from './layoutOps';
import { type Work, tidyWork } from './puzzleBag';

type Raw = Record<string, unknown>;
type Placement = LayoutData['placements'][number];
const fileOf = (l: LayoutData) => parseYaml(writeBuild(l)) as Raw;

/** A puzzle's build as a regular code. Its profile (stars, skill links, blessings, HP, ATK and Block) is the puzzle's. */
export function puzzleBuildCode(name: string, profile: Profile, layout: LayoutData, parts: CodeParts, withAccount: boolean): string {
  const owned = new Set(profile.pets.map((p) => p.id));
  const account: Profile = { ...profile, owned_pets: [...profile.pets.map(({ id, stars }) => ({ id, stars })), ...profile.owned_pets.filter((p) => !owned.has(p.id))] };
  return encodeBuildCode(fileOf({ ...layout, name: safeBuildName(name), setup: setupFromProfile(profile, layout.hero) }), parts, withAccount ? (parseYaml(writeAccount(account, null)) as Raw) : null);
}

/** Read a code's build over `current` (what the code doesn't have stays), and its profile when it has one. */
function readCode(data: GameData, code: string, current: LayoutData): { layout: LayoutData; account: Profile | null } {
  const d = decodeBuildCode(code);
  const { layout: read } = readBuild(stringify(d.build), { data }, 'The build code');
  const { layout } = readBuild(stringify(mergeCodeParts(fileOf(current), fileOf(read), d.parts)), { data }, 'The build code');
  return { layout, account: d.account ? readAccount(stringify(d.account)).profile : null };
}

/**
 * A regular code as an arena build: its stars and rarities become the league's, and what the hero can't have here is
 * left out (`left`, by name). Skill links and blessings are in a code's profile; without one, the same hero keeps those
 * picked here (`bare`).
 */
export function arenaFromCode(data: GameData, limits: Limits, code: string, current: Work): { work: Work; left: string[]; bare: boolean } {
  const { layout, account } = readCode(data, code, { ...sideOf(data, limits, current.entry).layout, setup: setupFromProfile(sideOf(data, limits, current.entry).profile) });
  const hero = layout.hero ?? '';
  if (!data.heroes.has(hero)) throw new Error('it has no hero');
  const same = hero === current.entry.hero;
  const theirs = account ?? { ...sideOf(data, limits, current.entry).profile, active_hero: hero };
  const profile = applySetup(theirs, layout.setup);
  const active = profile.pets.filter((p) => p.active);
  const placements = layout.placements.map((p) => ({ ...p, supply: false }));
  const read = entryOf({ ...profile, active_hero: hero, pets: active }, placements);
  const raw: ArenaEntry = { ...read, ...(account || same ? {} : { links: [], blessings: [] }), ...(layout.enhanced_cells?.length ? { slots: layout.enhanced_cells } : {}) };
  const open = linkChoices(data, limits, hero);
  const entry: ArenaEntry = { ...raw, links: raw.links.filter((l) => open.skills.includes(l)).slice(0, open.open), ...keepSetup(data, limits, raw) };
  // As many Mythic pieces as the league has; the first ones stay.
  const mythic = limits.mythic === null ? [] : limits.mythic >= 6 ? gearIds(entry.gear) : entry.mythic;
  entry.mythic = [];
  for (const g of new Set(mythic)) if (mythicPieces({ gear: entry.gear, mythic: [...entry.mythic, g] }) <= limits.mythic!) entry.mythic.push(g);
  const shop = new Set(shopItemsFor(data, loadoutOf(data, sideOf(data, limits, { ...entry, placements: [] }))).map((i) => i.id));
  const stays = (p: { item: string }) => data.gear.has(p.item) || shop.has(p.item) || isSpawnItem(data, p.item);
  const stored = (layout.storage ?? []) as Stored[];
  const names = (ids: string[], of: ReadonlyMap<string, { name: string }>) => ids.map((id) => of.get(id)?.name ?? id);
  const gone = (from: readonly string[] | undefined, to: readonly string[] | undefined) => (from ?? []).filter((id) => !to?.includes(id));
  const left = [
    ...names([...entry.placements, ...stored].filter((p) => !stays(p)).map((p) => p.item), data.items),
    ...names(gone(raw.links, entry.links), data.skills),
    ...names(gone(raw.blessings, entry.blessings), data.blessings),
    ...names(gone(raw.skins, entry.skins), data.skins),
  ];
  const work = tidyWork(data, limits, { entry: { ...entry, placements: entry.placements.filter(stays) }, stored: stored.filter(stays).map((s) => ({ ...s, supply: false })) });
  return { work, left: [...new Set(left)], bare: !account };
}

const NOTHING: Omit<ArenaEntry, 'hero'> = { gear: { weapon: null, shield: null, rings: [], gloves: [] }, mythic: [], pets: [], links: [], placements: [] };

/** A regular code with its profile as a build with that account's stars, rarities and weapon level, for the build ladder. `bare`: it has no profile. */
export function ownFromCode(data: GameData, code: string): { code: string; left: string[]; bare: boolean } {
  const { layout, account } = readCode(data, code, { placements: [] });
  if (!account) return { code: '', left: [], bare: true };
  const hero = layout.hero ?? '';
  if (!data.heroes.has(hero)) throw new Error('it has no hero');
  const own = { ...applySetup(account, layout.setup), active_hero: hero };
  const profile = { ...own, pets: own.pets.filter((p) => p.active) };
  const a = accountOf(data, profile);
  const limits = limitsOfAccount(data, nearestLeague(data, hero, a.hero), a, entryOf(profile, []));
  const { work, left } = arenaFromCode(data, limits, code, { entry: { hero, ...NOTHING }, stored: [] });
  return { code: encodeOwnBuild(data, a, work.entry), left, bare: false };
}

/** A regular code's bag with the items a random puzzle dealt: each goes where the code has one like it. `others`: the code's items that weren't dealt. */
export function arrangementFromCode(data: GameData, dealt: readonly Placement[], layout: LayoutData, code: string): { placements: Placement[]; slots?: Slot[]; others: number } {
  const { layout: read } = readCode(data, code, { ...layout, placements: [] });
  const rest = [...dealt];
  const placements: Placement[] = [];
  let others = 0;
  for (const { item, x, y, rotation } of read.placements) {
    if (isSpawnItem(data, item)) {
      placements.push({ item, x, y, rotation, supply: false });
      continue;
    }
    const i = rest.findIndex((d) => d.item === item);
    if (i < 0) others++;
    else placements.push({ ...rest.splice(i, 1)[0]!, x, y, rotation });
  }
  if (rest.length === dealt.length) throw new Error('none of its items are in this puzzle');
  return { placements, ...(read.enhanced_cells?.length ? { slots: read.enhanced_cells } : {}), others };
}
