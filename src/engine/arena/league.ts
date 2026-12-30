/**
 * The arena puzzles' leagues (data/arena_leagues.yaml): everyone in a league plays with the same account (stars, artifact,
 * auras, HP and ATK), so only the build decides. A build is a hero, gear, pets, skill links and a bag; its stars and
 * rarities always come from the league, never from the player.
 */
import { rerollPrice, rerollsFor, shopPrice } from '../economy';
import type { GameData, Gear, Item } from '../loader';
import { type Loadout, buildLoadout } from '../loadout';
import type { ArenaBuild, LayoutData, Profile, Rarity } from '../model';
import { shopItemsFor } from '../optimize';
import { Rng } from '../rng';
import { validateLoadout } from '../validate';
import { type Losses, fieldAverage, lossesOf, ratingsOf } from './groups';

export type Placement = LayoutData['placements'][number];

/** What a player picks. */
export interface ArenaEntry {
  hero: string;
  gear: ArenaBuild['gear'];
  /** Gear that's Mythic (leagues with a fixed number of Mythic pieces). The same piece twice: both are, and both count. */
  mythic: string[];
  pets: string[];
  links: string[];
  placements: Placement[];
}

/** What a league gives everyone. */
export interface Limits {
  id: string;
  name: string;
  color: Rarity;
  hero: (id: string) => number;
  pet: (id: string) => number;
  artifact: (weapon: string) => number;
  auras: { id: string; stars: number }[];
  coins: number;
  /** How many pieces may be Mythic, or null: the day decides every piece's rarity (`rarity`). */
  mythic: number | null;
  rarity: (gear: string) => Rarity;
}

export const RANDOM = 'random';

function arenaOf(data: GameData) {
  if (!data.arena) throw new Error('data/arena_leagues.yaml is missing.');
  return data.arena;
}
export const arenaRules = (data: GameData) => arenaOf(data).rules;

/** Every league, best first, and Random at the end. */
export const leagueList = (data: GameData): { id: string; name: string; color: Rarity }[] =>
  data.arena ? [...data.arena.leagues.map(({ id, name, color }) => ({ id, name, color })), { id: RANDOM, name: data.arena.random.name, color: data.arena.random.color }] : [];

/** A league's limits. Random needs the puzzle's seed: it rolls the stars and rarities. */
export function limitsOf(data: GameData, id: string, seed = ''): Limits | null {
  const arena = data.arena;
  const heroRarity = (h: string) => data.heroes.get(h)?.rarity ?? 'rare';
  if (id === RANDOM && arena) {
    const r = arena.random;
    const roll = (what: string) => new Rng(`${seed}|${what}`).next();
    const between = ([lo, hi]: readonly [number, number], what: string) => lo + Math.floor(roll(what) * (hi - lo + 1));
    return {
      id,
      name: r.name,
      color: r.color,
      hero: (h) => between(r.hero_stars[heroRarity(h)], `hero|${h}`),
      pet: (p) => between(r.pet_stars[data.pets.get(p)?.rarity ?? 'rare'], `pet|${p}`),
      artifact: (w) => between(r.artifact_stars, `artifact|${w}`),
      auras: Object.entries(r.aura_stars).map(([a, range]) => ({ id: a, stars: between(range, `aura|${a}`) })),
      coins: r.coins,
      mythic: null,
      rarity: (g) => {
        const odds = Object.entries(r.gear_rarity) as [Rarity, number][];
        let at = roll(`gear|${g}`) * odds.reduce((a, [, n]) => a + n, 0);
        return odds.find(([, n]) => (at -= n) < 0)?.[0] ?? 'legendary';
      },
    };
  }
  const l = arena?.leagues.find((x) => x.id === id);
  if (!l) return null;
  return {
    id,
    name: l.name,
    color: l.color,
    hero: (h) => l.hero_stars[heroRarity(h)],
    pet: () => l.pet_stars,
    artifact: () => l.artifact_stars,
    auras: Object.entries(l.auras).map(([a, stars]) => ({ id: a, stars })),
    coins: l.coins,
    mythic: l.mythic_gear,
    rarity: () => 'legendary',
  };
}

/** How many pieces are Mythic. */
export const mythicPieces = (e: Pick<ArenaEntry, 'gear' | 'mythic'>): number => gearIds(e.gear).filter((g) => e.mythic.includes(g)).length;

export const gearIds = (g: ArenaEntry['gear']): string[] => [g.weapon, g.shield, ...g.rings, ...g.gloves].filter((x): x is string => !!x);

/** The account a league gives this build. Every hero and pet is owned at the league's stars, so links and starting equipment open the way they would. */
export function profileOf(data: GameData, limits: Limits, e: Pick<ArenaEntry, 'hero' | 'gear' | 'mythic' | 'pets' | 'links'>): Profile {
  const ref = (id: string) => ({ id, rarity: limits.mythic !== null && e.mythic.includes(id) ? ('mythic' as const) : limits.rarity(id), tier: 0, level: 1 });
  return {
    basic_stats: { hp: '1M', atk: '100K', initial_block: 0 },
    detailed_stats: {},
    heroes: [...data.heroes.keys()].map((id) => ({ id, stars: limits.hero(id), links: id === e.hero ? [...e.links] : [], skin: null })),
    active_hero: e.hero,
    gear: { weapon: e.gear.weapon ? ref(e.gear.weapon) : null, shield: e.gear.shield ? ref(e.gear.shield) : null, rings: e.gear.rings.map(ref), gloves: e.gear.gloves.map(ref) },
    pets: e.pets.map((id) => ({ id, stars: limits.pet(id), active: true })),
    owned_pets: [...data.pets.keys()].map((id) => ({ id, stars: limits.pet(id) })),
    artifacts: [...data.gear.values()].filter((g) => g.artifact).map((g) => ({ id: g.id, stars: limits.artifact(g.id) })),
    relics: [],
    aura: null,
    auras: limits.auras.map((a) => ({ ...a })),
    skins: [],
    equipped_skins: [],
    skin_quests_done: [],
  };
}

/** What a player picked, out of a profile and a bag. */
export function entryOf(profile: Profile, placements: readonly Placement[]): ArenaEntry {
  const g = profile.gear;
  const all = [g.weapon, g.shield, ...g.rings, ...g.gloves].filter((x) => !!x);
  return {
    hero: profile.active_hero!,
    gear: { weapon: g.weapon?.id ?? null, shield: g.shield?.id ?? null, rings: g.rings.map((r) => r.id), gloves: g.gloves.map((r) => r.id) },
    mythic: [...new Set(all.filter((r) => r.rarity === 'mythic').map((r) => r.id))],
    pets: profile.pets.map((p) => p.id),
    links: [...(profile.heroes.find((h) => h.id === profile.active_hero)?.links ?? [])],
    placements: placements.map((p) => ({ ...p })),
  };
}

const LINE = (p: Placement) => `${p.item} ${p.x} ${p.y} ${p.rotation}`;
export const bagLines = (ps: readonly Placement[]): string[] => ps.map(LINE);

/** A build of the data file as an entry. */
export function fromArenaBuild(b: ArenaBuild): ArenaEntry {
  const placements = b.bag.map((line, i): Placement => {
    const [item, x, y, rotation] = line.split(' ') as [string, string, string, string];
    return { id: `p${i + 1}`, item, x: Number(x), y: Number(y), rotation: Number(rotation) as Placement['rotation'], supply: false };
  });
  return { hero: b.hero, gear: b.gear, mythic: [...b.mythic], pets: [...b.pets], links: [...b.links], placements };
}

/** The ratings (0 to 1, groups.ts) of a league's builds, in the file's order. */
export const leagueRatings = (builds: readonly ArenaBuild[]): number[] => ratingsOf(builds.map((b, i) => builds.map((_, j) => (i === j ? 0.5 : (b.wins?.[j] ?? 50) / 100))));

/** The rating of a build that isn't one of the league's: the one without a coin limit. */
export const guestRating = (builds: readonly ArenaBuild[], wins: readonly number[]): number =>
  fieldAverage(builds.map((_, i) => (wins[i] ?? 50) / 100), builds.map((b, i) => lossesIn(b, i)), leagueRatings(builds));

/** What a build of the data file loses to, by place in its league. */
export const lossesIn = (b: Pick<ArenaBuild, 'wins'>, own: number): Losses =>
  lossesOf(Object.fromEntries((b.wins ?? []).flatMap((x, i) => (i === own ? [] : [[i, x / 100]]))));

export interface Side {
  profile: Profile;
  layout: LayoutData;
}
export const sideOf = (data: GameData, limits: Limits, e: ArenaEntry): Side => ({ profile: profileOf(data, limits, e), layout: { hero: e.hero, placements: e.placements } });
export const loadoutOf = (data: GameData, s: Side): Loadout => buildLoadout(data, s.profile, s.layout);

/** The skill links this hero can use here: links of the class's other heroes with enough stars, and how many slots are open. */
export function linkChoices(data: GameData, limits: Limits, hero: string): { open: number; skills: string[] } {
  const me = data.heroes.get(hero);
  if (!me) return { open: 0, skills: [] };
  return {
    open: data.config!.heroes.skill_link_stars.filter((s) => s <= limits.hero(hero)).length,
    skills: [...data.heroes.values()].filter((h) => h.class === me.class && h.id !== hero).flatMap((h) => h.skill_links.filter((l) => l.stars <= limits.hero(h.id)).map((l) => l.skill)),
  };
}

/** What a hero pays for these items: their prices, and the rerolls until all of them have turned up (the same item often = many). */
export function shopping(data: GameData, hero: string, items: readonly string[]): { items: number; rerolls: number; total: number } {
  const price = items.reduce((a, id) => a + shopPrice(data, id), 0);
  const rerolls = rerollsFor(data, data.heroes.get(hero)!.class, hero, items);
  return { items: price, rerolls: Math.round(rerolls), total: Math.round(price + rerollPrice(data, rerolls)) };
}
export const shoppingOf = (lo: Loadout) =>
  shopping(lo.data, lo.heroId!, [...lo.entries.values()].filter((e) => e.kind === 'item' && !e.supply && (e.def as Item).kind === 'item').map((e) => e.def.id));

/** Coins the build takes, rerolls included. */
export const coinsOf = (lo: Loadout): number => shoppingOf(lo).total;

/** Why a build can't be played in a league; none = it can. */
export function entryIssues(data: GameData, limits: Limits, e: ArenaEntry): string[] {
  const out: string[] = [];
  const name = (id: string) => data.gear.get(id)?.name ?? data.items.get(id)?.name ?? data.pets.get(id)?.name ?? id;
  if (!data.heroes.has(e.hero)) return ['Pick a hero.'];
  const lo = loadoutOf(data, sideOf(data, limits, e));
  const slot = (id: string | null, s: Gear['slot']) => id === null || data.gear.get(id)?.slot === s;
  if (!slot(e.gear.weapon, 'weapon') || !slot(e.gear.shield, 'shield') || !e.gear.rings.every((r) => slot(r, 'ring')) || !e.gear.gloves.every((r) => slot(r, 'glove'))) out.push('A gear piece is in the wrong slot.');
  const mythic = mythicPieces(e);
  if (limits.mythic !== null && mythic > limits.mythic) out.push(limits.mythic ? `Only ${limits.mythic} pieces can be Mythic in ${limits.name}, this has ${mythic}.` : `No Mythic gear in ${limits.name}.`);
  const shop = new Set(shopItemsFor(data, lo).map((i) => i.id));
  const equipped = gearIds(e.gear);
  for (const p of e.placements) {
    if (p.supply) out.push(`${name(p.item)} can't be starting equipment here.`);
    else if (data.gear.has(p.item)) {
      const at = equipped.indexOf(p.item);
      if (at < 0) out.push(`${name(p.item)} is in the bag but not equipped.`);
      else equipped.splice(at, 1);
    } else if (!shop.has(p.item)) out.push(`${data.heroes.get(e.hero)!.name} can't buy ${name(p.item)}.`);
  }
  if (new Set(e.pets).size < e.pets.length) out.push('The same pet twice.');
  const links = linkChoices(data, limits, e.hero);
  if (e.links.length > links.open || new Set(e.links).size < e.links.length || e.links.some((l) => !links.skills.includes(l))) out.push('A skill link is still locked in this league.');
  // An item no shop shows was named above, and has no price here.
  const cost = shopping(data, e.hero, e.placements.map((p) => p.item).filter((id) => shop.has(id)));
  if (cost.total > limits.coins) out.push(`${cost.total - limits.coins} coins too many: ${cost.items} for items, ${cost.rerolls} rerolls.`);
  out.push(...validateLoadout(lo, null).filter((i) => i.level === 'error').map((i) => i.message));
  return [...new Set(out)];
}

/** How much of two bags is the same, 0 to 1 (gear included; where things lie doesn't matter). */
export function sameShare(a: Pick<ArenaEntry, 'hero' | 'placements'>, b: Pick<ArenaEntry, 'hero' | 'placements'>): number {
  if (a.hero !== b.hero) return 0;
  const left = b.placements.map((p) => p.item);
  let same = 0;
  for (const p of a.placements) {
    const i = left.indexOf(p.item);
    if (i >= 0) {
      left.splice(i, 1);
      same++;
    }
  }
  return same / Math.max(1, a.placements.length, b.placements.length);
}
export const isSameBuild = (data: GameData, a: Pick<ArenaEntry, 'hero' | 'placements'>, b: Pick<ArenaEntry, 'hero' | 'placements'>): boolean => sameShare(a, b) * 100 >= arenaRules(data).same_build_pct;
