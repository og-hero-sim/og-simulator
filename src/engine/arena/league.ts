/**
 * The arena puzzles' leagues (data/arena_leagues.yaml): everyone in a league plays with the same account (stars, artifact,
 * auras, HP and ATK), so only the build decides. A build is a hero, gear, pets, skill links and a bag; its stars and
 * rarities always come from the league, never from the player.
 */
import { placementsOf } from '../bagLines';
import { isSpawnItem, wantedSpawns } from '../combat/spawns';
import { type Slot, slotIssue } from '../enhanced';
import type { GameData, Gear, Hero } from '../loader';
import { type Loadout, buildLoadout } from '../loadout';
import { type ArenaBuild, type LayoutData, type Profile, RARITIES, type Rarity } from '../model';
import { shopItemsFor } from '../optimizer/arrange';
import { parseAbbrev } from '../numbers';
import { Rng } from '../rng';
import { petCost, validateLoadout } from '../validate';
import { type Losses, lossesOf, ratingsOf } from './groups';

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
  /** Dragon's Blessings (a common or class one can be there twice) and skins; their rarity, values and stars are the league's. */
  blessings?: string[];
  skins?: string[];
  /** The slots of the bag its skill enhances (Venom, Cecilia), as picked. */
  slots?: Slot[];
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
  /** How many pieces may be Mythic, or null: the day decides every piece's rarity (`rarity`). */
  mythic: number | null;
  rarity: (gear: string) => Rarity;
  /** Each piece's own rarity and +x, by its place among gearIds (a build with an account of its own, account.ts). */
  piece?: (i: number) => { rarity: Rarity; tier: number };
  /** The weapon's artifact isn't owned. */
  noArtifact?: boolean;
  blessings: number;
  /** The best rarity a blessing may have. */
  blessingRarity: (id: string) => Rarity;
  skin: (id: string) => number;
  /** HP, ATK and Initial Block of its own instead of everyone's. */
  stats?: { hp: number; atk: number; initial_block: number };
}

export const RANDOM = 'random';
export const SKIN_SLOTS = 2;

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
      mythic: null,
      rarity: (g) => {
        const odds = Object.entries(r.gear_rarity) as [Rarity, number][];
        let at = roll(`gear|${g}`) * odds.reduce((a, [, n]) => a + n, 0);
        return odds.find(([, n]) => (at -= n) < 0)?.[0] ?? 'legendary';
      },
      blessings: r.blessings,
      blessingRarity: (b) => r.blessing_rarity[Math.floor(roll(`blessing|${b}`) * r.blessing_rarity.length)]!,
      skin: (s) => between(r.skin_stars, `skin|${s}`),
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
    mythic: l.mythic_gear[1],
    rarity: () => 'legendary',
    blessings: l.blessings.count,
    blessingRarity: () => l.blessings.rarity,
    skin: () => l.skin_stars,
  };
}

/** How many pieces are Mythic. */
export const mythicPieces = (e: Pick<ArenaEntry, 'gear' | 'mythic'>): number => gearIds(e.gear).filter((g) => e.mythic.includes(g)).length;

export const gearIds = (g: ArenaEntry['gear']): string[] => [g.weapon, g.shield, ...g.rings, ...g.gloves].filter((x): x is string => !!x);

/** A blessing as everyone in the league has it: the best rarity it comes in up to the league's, in the middle of what it can roll. Null: it only comes better than that. */
export function blessingOf(data: GameData, limits: Limits, id: string): { id: string; rarity: Rarity; value: number } | null {
  const values = data.blessings.get(id)?.values;
  const top = RARITIES.indexOf(limits.blessingRarity(id));
  const rarity = values && RARITIES.slice(0, top + 1).reverse().find((r) => values[r]);
  if (!rarity) return null;
  const v = values[rarity]!;
  return { id, rarity, value: 'value' in v ? v.value : Math.round((v.min + ((v.max - v.min) * arenaRules(data).blessing_roll_pct) / 100) * 100) / 100 };
}

/** Equipped pieces that aren't in the bag, by their place among gearIds: sold in the shop. */
export function soldGear(e: Pick<ArenaEntry, 'gear' | 'placements'>): number[] {
  const inBag = e.placements.map((p) => p.item);
  return gearIds(e.gear).flatMap((id, i) => {
    const at = inBag.indexOf(id);
    return at < 0 ? [i] : (inBag.splice(at, 1), []);
  });
}

/** Names in one line, each once: "Item Haste ×4, HP". */
export const tallyText = (names: string[]): string =>
  [...new Set(names)].map((n) => `${n}${names.filter((x) => x === n).length > 1 ? ` ×${names.filter((x) => x === n).length}` : ''}`).join(', ');

/** A blessing in words: "All DMG +17.5%". */
export function blessingText(data: GameData, limits: Limits, id: string): string {
  const b = blessingOf(data, limits, id);
  const def = data.blessings.get(id);
  return `${def?.name ?? id}${b ? ` ${b.value > 0 ? '+' : ''}${b.value}${def?.unit === 'pct' ? '%' : def?.unit === 'seconds' ? 's' : ''}` : ''}`;
}

/** The blessings a hero can have: their own, their class's and everyone's. */
export function blessingChoices(data: GameData, hero: string) {
  const me = data.heroes.get(hero);
  return [...data.blessings.values()].filter((b) => (b.kind === 'unique' ? b.hero === hero : b.kind === 'class' ? b.class === me?.class : true));
}

/** The skins with a skill this hero can use. */
export function skinChoices(data: GameData, hero: string) {
  const me = data.heroes.get(hero);
  return [...data.skins.values()].filter(({ skill, enemy_only, available: a }) => !!me && !!skill && !enemy_only && !!a && (a.all || !!a.classes?.includes(me.class) || !!a.heroes?.includes(hero)));
}

/** The blessings and skins of a build that go with another hero or league. */
export function keepSetup(data: GameData, limits: Limits, e: Pick<ArenaEntry, 'hero' | 'blessings' | 'skins'>): Pick<ArenaEntry, 'blessings' | 'skins'> {
  const [bs, ss] = [blessingChoices(data, e.hero), skinChoices(data, e.hero)];
  return {
    blessings: (e.blessings ?? []).filter((id) => bs.some((b) => b.id === id) && blessingOf(data, limits, id)).slice(0, limits.blessings),
    skins: (e.skins ?? []).filter((id) => ss.some((s) => s.id === id)),
  };
}

/** The account a league gives this build. Every hero and pet is owned at the league's stars, so links and starting equipment open the way they would. */
export function profileOf(data: GameData, limits: Limits, e: Pick<ArenaEntry, 'hero' | 'gear' | 'mythic' | 'pets' | 'links' | 'blessings' | 'skins'>): Profile {
  const stats = limits.stats ?? arenaRules(data).stats;
  const ref = (id: string, i: number) => ({ id, ...(limits.piece?.(i) ?? { rarity: limits.mythic !== null && e.mythic.includes(id) ? ('mythic' as const) : limits.rarity(id), tier: 0 }), level: 1 });
  // Their places among gearIds.
  const [shieldAt, ringsAt] = [e.gear.weapon ? 1 : 0, (e.gear.weapon ? 1 : 0) + (e.gear.shield ? 1 : 0)];
  const equipped = (e.blessings ?? []).flatMap((id) => blessingOf(data, limits, id) ?? []);
  const hp = equipped.filter((b) => data.blessings.get(b.id)!.stat === 'hp').reduce((a, b) => a + b.value, 0);
  return {
    // The same for everyone; only the HP blessings a build picks add to it.
    basic_stats: { ...stats, ...(hp ? { hp: Math.round(parseAbbrev(stats.hp) * (1 + hp / 100)) } : {}) },
    detailed_stats: {},
    heroes: [...data.heroes.keys()].map((id) => ({ id, stars: limits.hero(id), links: id === e.hero ? [...e.links] : [], skin: null, ...(id === e.hero && equipped.length ? { blessings: { level: data.config!.blessings.default_level, equipped } } : {}) })),
    active_hero: e.hero,
    gear: { weapon: e.gear.weapon ? ref(e.gear.weapon, 0) : null, shield: e.gear.shield ? ref(e.gear.shield, shieldAt) : null, rings: e.gear.rings.map((id, i) => ref(id, ringsAt + i)), gloves: e.gear.gloves.map((id, i) => ref(id, ringsAt + e.gear.rings.length + i)) },
    pets: e.pets.map((id) => ({ id, stars: limits.pet(id), active: true })),
    owned_pets: [...data.pets.keys()].map((id) => ({ id, stars: limits.pet(id) })),
    artifacts: [...data.gear.values()].filter((g) => g.artifact && !limits.noArtifact).map((g) => ({ id: g.id, stars: limits.artifact(g.id) })),
    relics: [],
    aura: null,
    auras: limits.auras.map((a) => ({ ...a })),
    // A quest about the bag is read from the bag; any other counts as done by now.
    skins: (e.skins ?? []).map((id) => ({ id, stars: limits.skin(id) })),
    equipped_skins: [...(e.skins ?? [])],
    skin_quests_done: [...(e.skins ?? [])],
    // Done earlier in the run, whatever is in the bag now.
    skin_quests_forced: (e.skins ?? []).filter((id) => { const q = data.skins.get(id)?.quest_check; return q?.type === 'bag_value' && q.stays_done; }),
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
    ...extras(profile.heroes.find((h) => h.id === profile.active_hero)?.blessings?.equipped.map((b) => b.id), profile.equipped_skins),
  };
}

/** Only there when there are any, like the enhanced slots. */
const extras = (blessings?: readonly string[], skins?: readonly string[]) => ({ ...(blessings?.length ? { blessings: [...blessings] } : {}), ...(skins?.length ? { skins: [...skins] } : {}) });

/** A build of the data file as an entry. */
export function fromArenaBuild(b: ArenaBuild): ArenaEntry {
  const slots = b.slots?.map((s): Slot => {
    const [x, y] = s.split(' ').map(Number) as [number, number];
    return { x, y };
  });
  return { hero: b.hero, gear: b.gear, mythic: [...b.mythic], pets: [...b.pets], links: [...b.links], placements: placementsOf(b.bag), ...extras(b.blessings, b.skins), ...(slots?.length ? { slots } : {}) };
}

/** The ratings (0 to 1, groups.ts) of a league's builds, in the file's order. */
export const leagueRatings = (builds: readonly Pick<ArenaBuild, 'wins'>[]): number[] => ratingsOf(builds.map((b, i) => builds.map((_, j) => (i === j ? 0.5 : (b.wins?.[j] ?? 50) / 100))));

/** What a build of the data file loses to, by place in its league. */
export const lossesIn = (b: Pick<ArenaBuild, 'wins'>, own: number): Losses =>
  lossesOf(Object.fromEntries((b.wins ?? []).flatMap((x, i) => (i === own ? [] : [[i, x / 100]]))));

export interface Side {
  profile: Profile;
  layout: LayoutData;
}
export const sideOf = (data: GameData, limits: Limits, e: ArenaEntry): Side => ({ profile: profileOf(data, limits, e), layout: { hero: e.hero, placements: e.placements, ...(e.slots?.length ? { enhanced_cells: e.slots } : {}) } });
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

/** A linked skill: its name, whose it is and the stars that open it (two links can come from one hero). */
export function linkInfo(data: GameData, skill: string): { name: string; hero?: Hero; stars?: number } {
  const hero = [...data.heroes.values()].find((h) => h.skill_links.some((l) => l.skill === skill));
  return { name: data.skills.get(skill)?.name ?? skill, hero, stars: hero?.skill_links.find((l) => l.skill === skill)?.stars };
}

/** Why a build can't be played in a league; none = it can. */
export function entryIssues(data: GameData, limits: Limits, e: ArenaEntry): string[] {
  const out: string[] = [];
  const name = (id: string) => data.gear.get(id)?.name ?? data.items.get(id)?.name ?? data.pets.get(id)?.name ?? id;
  if (!data.heroes.has(e.hero)) return ['Pick a hero.'];
  const lo = loadoutOf(data, sideOf(data, limits, e));
  const slot = (id: string | null, s: Gear['slot']) => id === null || data.gear.get(id)?.slot === s;
  if (!slot(e.gear.weapon, 'weapon') || !slot(e.gear.shield, 'shield') || !e.gear.rings.every((r) => slot(r, 'ring')) || !e.gear.gloves.every((r) => slot(r, 'glove'))) out.push('A gear piece is in the wrong slot.');
  const mythic = mythicPieces(e);
  if (limits.mythic !== null && mythic > limits.mythic) out.push(limits.mythic ? `Only ${limits.mythic} piece${limits.mythic === 1 ? '' : 's'} can be Mythic in ${limits.name}, this has ${mythic}.` : `No Mythic gear in ${limits.name}.`);
  const shop = new Set(shopItemsFor(data, lo).map((i) => i.id));
  const equipped = gearIds(e.gear);
  // Pets' items may be put anywhere; the ones left out go in the first free spots when the battle starts.
  const spawns = wantedSpawns(lo);
  for (const p of e.placements) {
    if (p.supply) out.push(`${name(p.item)} can't be starting equipment here.`);
    else if (data.gear.has(p.item)) {
      const at = equipped.indexOf(p.item);
      if (at < 0) out.push(`${name(p.item)} is in the bag but not equipped.`);
      else equipped.splice(at, 1);
    } else if (isSpawnItem(data, p.item)) {
      const more = (spawns.get(p.item) ?? 0) - 1;
      if (more < 0) out.push(`The pets and skins don't bring that many ${name(p.item)}.`);
      spawns.set(p.item, more);
    } else if (!shop.has(p.item)) out.push(`${data.heroes.get(e.hero)!.name} can't buy ${name(p.item)}.`);
  }
  if (new Set(e.pets).size < e.pets.length) out.push('The same pet twice.');
  const points = e.pets.reduce((a, id) => a + (petCost(lo, id, limits.pet(id)) ?? 0), 0);
  const most = data.config!.pets.activation_points;
  if (points > most) out.push(`The pets need ${points} slots; there are ${most}.`);
  const links = linkChoices(data, limits, e.hero);
  if (e.links.length > links.open || new Set(e.links).size < e.links.length || e.links.some((l) => !links.skills.includes(l))) out.push('A skill link is still locked in this league.');
  const own = e.blessings ?? [];
  // The most a hero can have, and unique ones twice: validate.ts below.
  if (own.length > limits.blessings && own.length <= data.config!.blessings.max_per_hero) out.push(`Only ${limits.blessings} blessings.`);
  const [bs, ss] = [blessingChoices(data, e.hero), skinChoices(data, e.hero)];
  for (const id of new Set(own)) {
    const b = bs.find((x) => x.id === id);
    if (!b) out.push(`${data.heroes.get(e.hero)!.name} can't have the blessing ${data.blessings.get(id)?.name ?? id}.`);
    else if (!blessingOf(data, limits, id)) out.push(`The blessing ${b.name} is too rare for ${limits.name}.`);
  }
  const worn = e.skins ?? [];
  if (worn.length > SKIN_SLOTS || new Set(worn).size < worn.length) out.push(`Only ${SKIN_SLOTS} different skins.`);
  for (const id of worn) if (!ss.some((s) => s.id === id)) out.push(`${data.heroes.get(e.hero)!.name} can't use the skin ${data.skins.get(id)?.name ?? id}.`);
  const slots = slotIssue(data, lo.profile, lo.layoutData);
  if (slots) out.push(slots);
  out.push(...validateLoadout(lo, null).filter((i) => i.level === 'error').map((i) => i.message));
  return [...new Set(out)];
}

/** The build without its pets' items: they come by themselves, so they don't make it another build. */
export const bought = (data: GameData, ps: readonly Placement[]): Placement[] => ps.filter((p) => !isSpawnItem(data, p.item));

/** How much of two bags is the same, 0 to 1 (gear included, pets' items not; where things lie doesn't matter). */
export function sameShare(data: GameData, a: Pick<ArenaEntry, 'hero' | 'placements'>, b: Pick<ArenaEntry, 'hero' | 'placements'>): number {
  if (a.hero !== b.hero) return 0;
  const [mine, theirs] = [bought(data, a.placements), bought(data, b.placements)];
  const left = theirs.map((p) => p.item);
  let same = 0;
  for (const p of mine) {
    const i = left.indexOf(p.item);
    if (i >= 0) {
      left.splice(i, 1);
      same++;
    }
  }
  return same / Math.max(1, mine.length, theirs.length);
}
export const isSameBuild = (data: GameData, a: Pick<ArenaEntry, 'hero' | 'placements'>, b: Pick<ArenaEntry, 'hero' | 'placements'>): boolean => sameShare(data, a, b) * 100 >= arenaRules(data).same_build_pct;
