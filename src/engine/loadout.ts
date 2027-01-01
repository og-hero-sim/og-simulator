/**
 * A loadout = game data + my profile + a layout: everything needed before combat (SPEC §6).
 * Resolves layout placements to item / gear definitions and builds the bag layout.
 */
import { artifactStarsOf, gearWithArtifact } from './artifacts';
import { type Bag, BagError, FootprintError, type Layout, type Placement, buildLayout, createBag, fullBag, parseFootprint } from './bag';
import type { GameData, Gear, Hero, Item } from './loader';
import { type ClassId, type LayoutData, type Profile, RARITIES, type Rarity } from './model';

export interface PlacedEntry {
  instanceId: string;
  kind: 'item' | 'gear';
  def: Item | Gear;
  /** Brought as starting equipment. */
  supply: boolean;
  /** Gear only: rarity from the profile's equipped piece. */
  gearRarity?: Rarity;
}

export interface LoadoutIssue {
  level: 'error' | 'warning';
  code: string;
  message: string;
  instanceIds?: string[];
  cells?: { x: number; y: number }[];
  /** The gear piece, skin, pet or hero the check is about, when it isn't a bag item (for its one-click fixes). */
  ref?: string;
  /** The skill link it's about (`ref` is the hero who has it). */
  link?: string;
}

export interface Loadout {
  data: GameData;
  profile: Profile;
  heroId: string | null;
  hero: Hero | null;
  /** Double-up builds: the second hero (null = one hero). Never the same as `hero`. */
  partnerId: string | null;
  partner: Hero | null;
  bag: Bag;
  layout: Layout;
  /** The layout as given (pet spawns add to it). */
  layoutData: LayoutData;
  /** Placed items and gear by instance id (only those with a known id). */
  entries: Map<string, PlacedEntry>;
  /** Problems found while building (unknown ids, bad mask). Rule checks live in validate.ts. */
  issues: LoadoutIssue[];
}

/** The heroes a build plays: the main hero, then the partner in a double-up build. */
export function buildHeroes(loadout: Pick<Loadout, 'hero' | 'partner'>): Hero[] {
  return [loadout.hero, loadout.partner].filter((h): h is Hero => !!h);
}

/** Ids of the heroes a build plays (known or not): the main hero, then the partner. */
export function buildHeroIds(loadout: Pick<Loadout, 'heroId' | 'partnerId'>): string[] {
  return [loadout.heroId, loadout.partnerId].filter((h): h is string => !!h);
}

/** The classes a build may use items of: the main hero's, plus the partner's in a double-up build. */
export function buildClasses(loadout: Pick<Loadout, 'hero' | 'partner'>): ClassId[] {
  return [...new Set(buildHeroes(loadout).map((h) => h.class))];
}

/** The profile entries (stars, links, blessings) of the heroes a build plays that I own. */
function ownedBuildHeroes(loadout: Pick<Loadout, 'heroId' | 'partnerId' | 'profile'>): Profile['heroes'] {
  return buildHeroIds(loadout).flatMap((id) => loadout.profile.heroes.filter((h) => h.id === id).slice(0, 1));
}

/**
 * The Dragon's Blessings that count in a build: the main hero's, plus the partner's in a double-up build
 * (user, 2026-12-12: both heroes' blessings are added together). Each comes with the hero it's on.
 */
export function buildBlessings(loadout: Pick<Loadout, 'heroId' | 'partnerId' | 'profile'>): { heroId: string; id: string; rarity: Rarity; value: number }[] {
  return ownedBuildHeroes(loadout).flatMap((h) => (h.blessings?.equipped ?? []).map((b) => ({ heroId: h.id, ...b })));
}

/** A double-up build (two heroes). */
export const isDualHero = (loadout: Pick<Loadout, 'hero' | 'partner'>): boolean => !!loadout.hero && !!loadout.partner;

type SkinRule = { all?: boolean; classes?: readonly string[]; heroes?: readonly string[] } | undefined | null;
/** A skin's `available` rule (everyone, a class, a hero) fits this hero. */
const skinFits = (h: Hero, a: SkinRule): boolean => !!a && (!!a.all || (a.classes ?? []).includes(h.class) || (a.heroes ?? []).includes(h.id));

/** A skin's `available` rule fits one of the build's heroes. */
export function skinAvailable(loadout: Pick<Loadout, 'hero' | 'partner'>, a: SkinRule): boolean {
  return buildHeroes(loadout).some((h) => skinFits(h, a));
}

/**
 * Who wears each brought skin (in the order given). One hero wears every skin that fits them. In a double-up
 * build each hero wears up to config dual_hero.skins_per_hero (user, 2026-12-12: 1 each), each a skin that fits
 * them, and the skill then works for the whole build; skins are matched so as many as possible are worn.
 * null = no hero can wear it (it doesn't fit, or the hero it fits already wears one).
 */
export function skinWearers(loadout: Pick<Loadout, 'hero' | 'partner' | 'data'>, skinIds: readonly string[]): Map<string, Hero | null> {
  const heroes = buildHeroes(loadout);
  const rules = skinIds.map((id) => loadout.data.skins.get(id)?.available);
  const cap = heroes.length > 1 ? (loadout.data.config?.dual_hero.skins_per_hero ?? 1) : Infinity;
  let best: (Hero | null)[] = skinIds.map(() => null);
  let bestCount = -1;
  const pick: (Hero | null)[] = [];
  const used = new Map<string, number>();
  const go = (i: number) => {
    if (i === skinIds.length) {
      const n = pick.filter(Boolean).length;
      if (n > bestCount) [best, bestCount] = [[...pick], n];
      return;
    }
    for (const h of heroes) {
      if (!skinFits(h, rules[i]) || (used.get(h.id) ?? 0) >= cap) continue;
      used.set(h.id, (used.get(h.id) ?? 0) + 1);
      pick.push(h);
      go(i + 1);
      pick.pop();
      used.set(h.id, used.get(h.id)! - 1);
    }
    pick.push(null);
    go(i + 1);
    pick.pop();
  };
  go(0);
  return new Map(skinIds.map((id, i) => [id, best[i] ?? null]));
}

/**
 * The skill links a hero uses in this build: all their (account) links with one hero. In a double-up build each
 * hero gets one link slot (user, 2026-12-12): the main hero's opens at 4★, the second hero's at 8★ (config
 * dual_hero.link_slot_stars); it holds the hero's first link.
 */
export function activeLinks(loadout: Pick<Loadout, 'hero' | 'partner' | 'heroId' | 'partnerId' | 'profile' | 'data'>, heroId: string): string[] {
  const owned = loadout.profile.heroes.find((h) => h.id === heroId);
  if (!owned) return [];
  if (!isDualHero(loadout)) return [...owned.links];
  const stars = loadout.data.config?.dual_hero.link_slot_stars ?? { main: 4, partner: 8 };
  const need = heroId === loadout.heroId ? stars.main : stars.partner;
  return owned.stars >= need ? owned.links.slice(0, 1) : [];
}

/** Pet activation points for the run: config pets.activation_points, or dual_hero.pet_activation_points in a double-up build. */
export function petActivationPoints(loadout: Pick<Loadout, 'hero' | 'partner' | 'data'>): number {
  const cfg = loadout.data.config!;
  return isDualHero(loadout) ? cfg.dual_hero.pet_activation_points : cfg.pets.activation_points;
}

/** "Rose" or "Rose + Beta". */
export const buildHeroNames = (loadout: Pick<Loadout, 'hero' | 'partner'>): string => buildHeroes(loadout).map((h) => h.name).join(' + ');


/**
 * Copy numbers for items placed more than once: #1, #2 … in bag order (top to bottom, then left to right),
 * so each copy can be told apart in the stats, the battle breakdown and the log.
 */
export function copyNumbers(layout: { items: Map<string, { def: { id: string }; cells: { x: number; y: number }[] }> }): Map<string, number> {
  const groups = new Map<string, { id: string; y: number; x: number }[]>();
  for (const [id, it] of layout.items) {
    const first = [...it.cells].sort((a, b) => a.y - b.y || a.x - b.x)[0] ?? { x: 0, y: 0 };
    const g = groups.get(it.def.id) ?? [];
    g.push({ id, y: first.y, x: first.x });
    groups.set(it.def.id, g);
  }
  const out = new Map<string, number>();
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    g.sort((a, b) => a.y - b.y || a.x - b.x).forEach((e, i) => out.set(e.id, i + 1));
  }
  return out;
}

/**
 * The build's value: the shop value of the items in the bag. Starting equipment, gear and items put in
 * by pets or skins don't count. Items whose value isn't known are listed so the total can say "+?".
 */
export function buildValue(loadout: Pick<Loadout, 'entries'>): { total: number; items: number; unknown: string[] } {
  let total = 0;
  let items = 0;
  const unknown: string[] = [];
  for (const e of loadout.entries.values()) {
    if (e.kind !== 'item' || e.supply) continue;
    const def = e.def as Item;
    if (def.kind !== 'item') continue;
    items++;
    if (def.value_unknown) unknown.push(def.name);
    else total += def.value;
  }
  return { total, items, unknown };
}

/** The entries these ids stand for, for buildLayout (every optimizer try builds a bag: only what's in it is looked up). */
export function shapesOf(data: GameData, ids: readonly string[]): Map<string, Item | Gear> {
  const out = new Map<string, Item | Gear>();
  for (const id of ids) {
    const def = data.gear.get(id) ?? data.items.get(id);
    if (def) out.set(id, def);
  }
  return out;
}

/** "Wyrdwood Staff #2" for a copy, the plain name otherwise. */
export const copyName = (name: string, n: number | undefined) => (n ? `${name} #${n}` : name);

export function buildLoadout(data: GameData, profile: Profile, layoutData: LayoutData): Loadout {
  const issues: LoadoutIssue[] = [];
  let bag: Bag;
  try {
    bag = layoutData.bag ? createBag(layoutData.bag.mask) : fullBag();
  } catch (e) {
    if (!(e instanceof BagError)) throw e;
    issues.push({ level: 'error', code: 'bag_mask', message: e.message });
    bag = fullBag();
  }

  const heroId = layoutData.hero ?? profile.active_hero;
  const hero = heroId ? (data.heroes.get(heroId) ?? null) : null;
  const partnerId = layoutData.partner_hero && layoutData.partner_hero !== heroId ? layoutData.partner_hero : null;
  const partner = partnerId ? (data.heroes.get(partnerId) ?? null) : null;

  // Equipped gear rarities, consumed in order so two identical rings can differ.
  const equipped = [profile.gear.weapon, profile.gear.shield, ...profile.gear.rings, ...profile.gear.gloves].filter(
    (g): g is NonNullable<typeof g> => g !== null,
  );
  const unusedGear = [...equipped];

  const entries = new Map<string, PlacedEntry>();
  const instanceDefs = new Map<string, Gear>();
  const placements: Placement[] = [];
  const counters = new Map<string, number>();
  for (const p of layoutData.placements) {
    let instanceId = p.id;
    if (!instanceId) {
      const n = (counters.get(p.item) ?? 0) + 1;
      counters.set(p.item, n);
      instanceId = `${p.item}#${n}`;
    }
    placements.push({ instanceId, itemId: p.item, x: p.x, y: p.y, rotation: p.rotation });
    const item = data.items.get(p.item);
    const gear = data.gear.get(p.item);
    if (item) {
      entries.set(instanceId, { instanceId, kind: 'item', def: item, supply: p.supply });
    } else if (gear) {
      const idx = unusedGear.findIndex((g) => g.id === p.item);
      const ref = idx >= 0 ? unusedGear.splice(idx, 1)[0] : undefined;
      const def = ref ? withArtifact(data, gearAtRarity(gear, ref.rarity, issues), artifactStarsOf(profile, gear.id), issues) : gear;
      if (def !== gear) instanceDefs.set(`@instance:${instanceId}`, def);
      entries.set(instanceId, { instanceId, kind: 'gear', def, supply: p.supply, gearRarity: ref?.rarity });
    }
  }

  const layout = buildLayout(bag, placements, new Map([...shapesOf(data, placements.map((p) => p.itemId)), ...instanceDefs]));
  return { data, profile, heroId, hero, partnerId, partner, bag, layout, layoutData, entries, issues };
}

/** The gear as the next copy placed would be: at the rarity of the first equipped copy not yet in the bag. */
export function nextGearDef(loadout: Loadout, gearId: string): Gear | undefined {
  const gear = loadout.data.gear.get(gearId);
  if (!gear) return undefined;
  const g = loadout.profile.gear;
  const refs = [g.weapon, g.shield, ...g.rings, ...g.gloves].filter((r): r is NonNullable<typeof r> => r?.id === gearId);
  const placed = [...loadout.entries.values()].filter((e) => e.kind === 'gear' && e.def.id === gearId).length;
  const ref = refs[placed] ?? refs[0];
  return ref ? withArtifact(loadout.data, gearAtRarity(gear, ref.rarity), artifactStarsOf(loadout.profile, gear.id)) : gear;
}

/** The weapon with its artifact at the account's stars (artifacts.ts; null = not owned: the weapon as it is); a mod that finds nothing is a data error. */
function withArtifact(data: GameData, gear: Gear, stars: number | null, issues: LoadoutIssue[] = []): Gear {
  if (!gear.artifact || !data.config) return gear;
  const problems: string[] = [];
  const out = gearWithArtifact(data.config, gear, stars, problems);
  for (const message of problems) issues.push({ level: 'error', code: 'bad_artifact', message });
  return out;
}

/** Gear with the footprint for its rarity (rarity_footprints), or the gear itself. */
function gearAtRarity(gear: Gear, rarity: Rarity, issues: LoadoutIssue[] = []): Gear {
  const rank = (r: Rarity) => RARITIES.indexOf(r);
  const pick = gear.rarity_footprints.filter((f) => rank(f.min_rarity) <= rank(rarity)).sort((a, b) => rank(b.min_rarity) - rank(a.min_rarity))[0];
  if (!pick) return gear;
  try {
    const fp = parseFootprint(pick.footprint);
    return { ...gear, footprint: pick.footprint, shape: fp.cells, dots: fp.dots };
  } catch (e) {
    if (!(e instanceof FootprintError)) throw e;
    issues.push({ level: 'error', code: 'bad_footprint', message: `${gear.name}: footprint for ${pick.min_rarity}+ is invalid: ${e.message}` } as LoadoutIssue);
    return gear;
  }
}
