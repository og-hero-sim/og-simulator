/**
 * A build with an account of its own, for the build ladder (the owner, 2026-12-30: "You need to account for extra weapon levels like
 * mythic+4", "Realistically players don't fit perfectly into our 3 categories"): its own stars, rarities and weapon level instead of
 * a league's. Where a blessing is in its rarity's range stays the same for everyone. HP, ATK and Initial Block come from its gear and,
 * within what that gear can have, from where its levels went (the owner, 2026-12-30: "make sure we can input the stat types we want
 * when entering a build, add a slider from the min to max values for the given gear in the build"), so builds are compared and not how
 * long someone has played.
 *
 *   OGC1.<league>.<account>.<build>
 *
 * The league only fills in what the build doesn't use (the other heroes' stars, for starting equipment). A build that has exactly
 * a league's stars and rarities is written as that league's build (OGL1), so one build has one code.
 */
import type { GameData } from '../loader';
import { type Profile, RARITIES, type Rarity } from '../model';
import { parseAbbrev } from '../numbers';
import { decodeEntry, decodeLeagueBuild, encodeEntry, encodeLeagueBuild } from './code';
import { type ArenaEntry, type Limits, RANDOM, arenaRules, entryIssues, gearIds, leagueList, limitsOf } from './league';

export interface Piece {
  rarity: Rarity;
  /** +x. Only the weapon's does anything in a fight, so the others' are always 0. */
  tier: number;
}

export interface Account {
  /** The hero's stars. */
  hero: number;
  /** Every gear piece, in the order of gearIds. */
  gear: Piece[];
  /** The weapon's artifact; null: not owned. */
  artifact: number | null;
  /** The PvP auras the leagues have, in their order; null: not owned. */
  auras: (number | null)[];
  /** By id. */
  pets: Record<string, number>;
  skins: Record<string, number>;
  blessings: Record<string, Rarity>;
  /** How far HP and ATK are from the lowest to the highest its gear can have, 0 to 100. None: both in the middle. */
  levels?: Levels;
}

export interface Levels {
  hp: number;
  atk: number;
}
export const MIDDLE: Levels = { hp: 50, atk: 50 };

/** Lowest and highest HP and ATK for this gear, and its Initial Block (gear levels don't change that). */
export function statRange(data: GameData, gear: ArenaEntry['gear'], pieces: readonly Piece[]): { hp: [number, number]; atk: [number, number]; initial_block: number } {
  const { stats, gear_stats: g } = arenaRules(data);
  const lines = (stat: string) => sum(gearIds(gear).flatMap((id, i) => (data.gear.get(id)?.stat_lines ?? []).filter((l) => l.stat === stat && RARITIES.indexOf(l.rarity) <= RARITIES.indexOf(pieces[i]!.rarity)).map((l) => l.amount)));
  const of = (base: string | number, stat: string) => (parseAbbrev(base) * (100 + g.other_pct + lines(stat))) / (100 + g.other_pct + g.gear_pct);
  const range = (x: number, [lo, hi]: readonly [number, number]): [number, number] => [(x * lo) / ((lo + hi) / 2), (x * hi) / ((lo + hi) / 2)];
  return { hp: range(of(stats.hp, 'hp_pct'), g.hp_levels), atk: range(of(stats.atk, 'atk_pct'), g.atk_levels), initial_block: Math.round(of(stats.initial_block, 'hp_pct')) };
}

/** The account's HP, ATK and Initial Block (HP blessings come on top, like in a league). */
export function statsOf(data: GameData, a: Pick<Account, 'gear' | 'levels'>, gear: ArenaEntry['gear']): NonNullable<Limits['stats']> {
  const r = statRange(data, gear, a.gear);
  const l = a.levels ?? MIDDLE;
  const at = ([lo, hi]: [number, number], pct: number) => Math.round(lo + ((hi - lo) * pct) / 100);
  return { hp: at(r.hp, l.hp), atk: at(r.atk, l.atk), initial_block: r.initial_block };
}

/** A build that brings its own account (or a league's), ready to fight. */
export interface OwnBuild {
  code: string;
  /** The league it has the account of, or that fills in the rest. */
  league: string;
  /** It's exactly that league's. */
  exact: boolean;
  limits: Limits;
  entry: ArenaEntry;
  account: Account;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const auraIds = (data: GameData) => limitsOf(data, leagues(data)[0]!)!.auras.map((a) => a.id);
const leagues = (data: GameData) => leagueList(data).map((l) => l.id).filter((id) => id !== RANDOM);

/** What a league (or another account) gives this build. */
export function accountIn(data: GameData, limits: Limits, e: ArenaEntry): Account {
  const each = <T>(ids: readonly string[] | undefined, of: (id: string) => T) => Object.fromEntries((ids ?? []).map((id) => [id, of(id)]));
  return {
    hero: limits.hero(e.hero),
    gear: gearIds(e.gear).map((id, i) => pieceOf(limits, e, id, i)),
    artifact: e.gear.weapon && data.gear.get(e.gear.weapon)?.artifact ? limits.artifact(e.gear.weapon) : null,
    auras: auraIds(data).map((id) => limits.auras.find((a) => a.id === id)?.stars ?? null),
    pets: each(e.pets, limits.pet),
    skins: each(e.skins, limits.skin),
    blessings: each(e.blessings, limits.blessingRarity),
  };
}

/** A gear piece's rarity and level under these limits; `i` is its place among gearIds. */
export function pieceOf(limits: Limits, e: Pick<ArenaEntry, 'mythic'>, id: string, i: number): Piece {
  return limits.piece?.(i) ?? { rarity: limits.mythic !== null && e.mythic.includes(id) ? 'mythic' : limits.rarity(id), tier: 0 };
}

/** The account a player's profile has for the build it's set up with. */
export function accountOf(data: GameData, profile: Profile): Account {
  const g = profile.gear;
  const hero = profile.heroes.find((h) => h.id === profile.active_hero);
  const pieces = [g.weapon, g.shield, ...g.rings, ...g.gloves].filter((x) => !!x);
  return {
    hero: hero?.stars ?? 0,
    gear: pieces.map((r) => ({ rarity: r.rarity, tier: r === g.weapon ? (r.tier ?? 0) : 0 })),
    artifact: (g.weapon && data.gear.get(g.weapon.id)?.artifact && profile.artifacts?.find((a) => a.id === g.weapon!.id)?.stars) ?? null,
    auras: auraIds(data).map((id) => profile.auras.find((a) => a.id === id)?.stars ?? null),
    pets: Object.fromEntries(profile.pets.map((p) => [p.id, p.stars])),
    skins: Object.fromEntries(profile.equipped_skins.map((id) => [id, profile.skins.find((s) => s.id === id)?.stars ?? 0])),
    blessings: Object.fromEntries((hero?.blessings?.equipped ?? []).map((b) => [b.id, b.rarity])),
  };
}

/** The best league whose heroes like this one don't have more stars than it: it fills in what an account doesn't say. */
export function nearestLeague(data: GameData, hero: string, stars: number): string {
  const all = leagues(data);
  return all.find((id) => limitsOf(data, id)!.hero(hero) <= stars) ?? all.at(-1)!;
}

/** Limits that give this build its own account. */
export function limitsOfAccount(data: GameData, league: string, a: Account, e: Pick<ArenaEntry, 'hero' | 'gear' | 'links'>): Limits {
  const base = limitsOf(data, league)!;
  // The heroes its links come from have the stars the links need.
  const linked = new Map<string, number>();
  for (const h of data.heroes.values()) for (const l of h.skill_links) if (e.links.includes(l.skill)) linked.set(h.id, Math.max(linked.get(h.id) ?? 0, l.stars));
  const ids = gearIds(e.gear);
  return {
    ...base,
    id: `${league}+${accountCode(a, e as ArenaEntry)}`,
    name: 'its own account',
    stats: statsOf(data, a, e.gear),
    hero: (id) => (id === e.hero ? a.hero : Math.max(base.hero(id), linked.get(id) ?? 0)),
    pet: (id) => a.pets[id] ?? base.pet(id),
    artifact: () => a.artifact ?? 0,
    noArtifact: a.artifact === null,
    auras: auraIds(data).flatMap((id, i) => (a.auras[i] == null ? [] : [{ id, stars: a.auras[i]! }])),
    mythic: null,
    rarity: (id) => a.gear[ids.indexOf(id)]?.rarity ?? 'legendary',
    piece: (i) => a.gear[i] ?? { rarity: 'legendary', tier: 0 },
    blessingRarity: (id) => a.blessings[id] ?? base.blessingRarity(id),
    skin: (id) => a.skins[id] ?? base.skin(id),
  };
}

const star = (n: number | null | undefined) => (n == null ? 'z' : n.toString(36));
const rar = (r: Rarity) => String(RARITIES.indexOf(r));
const at36 = (n: number) => Math.round(n).toString(36).padStart(2, '0');
const levelsCode = (l: Levels | undefined) => (!l || (l.hp === MIDDLE.hp && l.atk === MIDDLE.atk) ? [] : [at36(l.hp) + at36(l.atk)]);
/** hero and artifact - gear, rarity and + of each - auras - pets - skins - blessings, in the build's order; then the HP and ATK sliders when they aren't both in the middle. */
const accountCode = (a: Account, e: Pick<ArenaEntry, 'pets' | 'skins' | 'blessings'>): string =>
  [star(a.hero) + star(a.artifact), a.gear.map((g) => rar(g.rarity) + g.tier).join(''), a.auras.map(star).join(''), (e.pets ?? []).map((id) => star(a.pets[id] ?? 0)).join(''), (e.skins ?? []).map((id) => star(a.skins[id] ?? 0)).join(''), (e.blessings ?? []).map((id) => rar(a.blessings[id] ?? 'common')).join(''), ...levelsCode(a.levels)].join('-');

function readAccount(data: GameData, text: string, e: ArenaEntry): Account | null {
  const parts = text.split('-');
  if (parts.length !== 6 && parts.length !== 7) return null;
  const [who, gear, auras, pets, skins, blessings, own] = parts as [string, string, string, string, string, string, string | undefined];
  const levels = own === undefined ? undefined : /^[a-z0-9]{4}$/.test(own) ? { hp: parseInt(own.slice(0, 2), 36), atk: parseInt(own.slice(2), 36) } : null;
  if (levels === null || (levels && Math.max(levels.hp, levels.atk) > 100)) return null;
  const pieces = gear.match(/../g) ?? [];
  const lengths = [[who, 2], [gear, gearIds(e.gear).length * 2], [auras, auraIds(data).length], [pets, e.pets.length], [skins, e.skins?.length ?? 0], [blessings, e.blessings?.length ?? 0]] as const;
  if (lengths.some(([s, n]) => s.length !== n)) return null;
  const stars = (c: string) => (c === 'z' ? null : parseInt(c, 36));
  const rarity = (c: string) => RARITIES[Number(c)];
  if ([...blessings, ...pieces.map((p) => p[0]!)].some((c) => !rarity(c)) || pieces.some((p) => !/^\d$/.test(p[1]!))) return null;
  const by = <T>(ids: readonly string[] | undefined, s: string, of: (c: string) => T) => Object.fromEntries((ids ?? []).map((id, i) => [id, of(s[i]!)]));
  if (stars(who[0]!) === null) return null;
  return {
    hero: stars(who[0]!)!,
    artifact: stars(who[1]!),
    gear: pieces.map((p) => ({ rarity: rarity(p[0]!)!, tier: Number(p[1]) })),
    auras: [...auras].map(stars),
    pets: by(e.pets, pets, (c) => stars(c) ?? 0),
    skins: by(e.skins, skins, (c) => stars(c) ?? 0),
    blessings: by(e.blessings, blessings, (c) => rarity(c)!),
    ...(levels ? { levels } : {}),
  };
}

const HEAD = 'OGC1';
export const OWN_BUILD_CODE = /^OGC1\.[a-z]{1,20}\.[a-z0-9-]+\.[a-z0-9-]+$/;
const mythicOf = (a: Account, e: Pick<ArenaEntry, 'gear'>) => [...new Set(gearIds(e.gear).filter((_, i) => a.gear[i]?.rarity === 'mythic'))];

/** The one code of a build with this account. */
export function encodeOwnBuild(data: GameData, a: Account, entry: ArenaEntry): string {
  const mine = accountCode(a, entry);
  const e = { ...entry, mythic: mythicOf(a, entry) };
  const same = leagues(data).find((id) => accountCode(accountIn(data, limitsOf(data, id)!, e), e) === mine);
  return same ? encodeLeagueBuild(same, e) : [HEAD, nearestLeague(data, e.hero, a.hero), mine, encodeEntry({ ...e, mythic: [] })].join('.');
}

/** Why an account can't be real; none = it can. */
export function accountIssues(data: GameData, a: Account, e: ArenaEntry): string[] {
  const cfg = data.config!;
  const out: string[] = [];
  gearIds(e.gear).forEach((id, i) => {
    const { rarity, tier } = a.gear[i]!;
    const g = data.gear.get(id);
    if (tier > (cfg.gear.max_tier[rarity] ?? 0)) out.push(`${g?.name ?? id} can't be ${rarity} +${tier}.`);
    if (g?.s_rank && RARITIES.indexOf(rarity) < RARITIES.indexOf(cfg.gear.s_rank_min_rarity as Rarity)) out.push(`${g.name} is never ${rarity}.`);
  });
  if (a.hero > cfg.heroes.max_stars) out.push('The hero has too many stars.');
  if ((a.artifact ?? 0) > cfg.gear.artifact.max_stars) out.push('The artifact has too many stars.');
  a.auras.forEach((s, i) => s !== null && s > (data.auras.get(auraIds(data)[i]!)?.ownership?.by_stars.length ?? 0) && out.push('An aura has too many stars.'));
  for (const id of e.skins ?? []) if ((a.skins[id] ?? 0) > 5) out.push('A skin has too many stars.');
  return out;
}

/** Any build the ladder can have: a league's (OGL1) or one with an account of its own (OGC1). Null: it can't be read, or can't be built any more. */
export function decodeOwnBuild(data: GameData, code: string): OwnBuild | null {
  const l = decodeLeagueBuild(data, code);
  if (l) {
    const limits = limitsOf(data, l.league)!;
    const account = accountIn(data, limits, l.entry);
    return { code, league: l.league, exact: true, limits: { ...limits, stats: statsOf(data, account, l.entry.gear) }, entry: l.entry, account };
  }
  if (!OWN_BUILD_CODE.test(code)) return null;
  const [, league, account, build] = code.split('.') as [string, string, string, string];
  const read = decodeEntry(build);
  const a = read && leagues(data).includes(league) ? readAccount(data, account, read) : null;
  if (!read || !a || !data.heroes.has(read.hero)) return null;
  const limits = limitsOfAccount(data, league, a, read);
  const entry = { ...read, mythic: mythicOf(a, read) };
  return accountIssues(data, a, entry).length || entryIssues(data, limits, entry).length ? null : { code, league, exact: false, limits, entry, account: a };
}

/** The same build with its weapon at +x; null when that rarity doesn't go so high. */
export function withPlus(data: GameData, a: Account, entry: Pick<ArenaEntry, 'gear'>, plus: number): Account | null {
  const w = a.gear[0];
  if (!entry.gear.weapon || !w || plus > (data.config!.gear.max_tier[w.rarity] ?? 0)) return null;
  return { ...a, gear: [{ ...w, tier: plus }, ...a.gear.slice(1)] };
}

/** The Mythic pieces a build needs, by id (two of the same ring: 2). */
export function mythicNeeds(b: Pick<OwnBuild, 'account' | 'entry'>): Record<string, number> {
  const out: Record<string, number> = {};
  gearIds(b.entry.gear).forEach((id, i) => b.account.gear[i]?.rarity === 'mythic' && (out[id] = (out[id] ?? 0) + 1));
  return out;
}

/** The extra Mythic copies in its weapon's +x. */
export function copiesNeeded(data: GameData, b: Pick<OwnBuild, 'account' | 'entry'>): number {
  const w = b.entry.gear.weapon ? b.account.gear[0] : undefined;
  return w?.rarity === 'mythic' ? w.tier * data.config!.gear.mythic_copies_per_plus : 0;
}
