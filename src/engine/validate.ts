/**
 * Loadout validation (SPEC §6 step 1): bag placement, class / hero restrictions, starting
 * equipment capacity, gear slots and tiers, pets, blessings and skill links. Every failure
 * has a clear message; rules that the game only warns about are warnings.
 */
import { roundOf } from './chapters';
import { lastingSpawns } from './combat/setup';
import { checkSkinQuest } from './skinQuests';
import type { Item } from './loader';
import { type Loadout, type LoadoutIssue, activeLinks, buildClasses, buildHeroes, isDualHero, petActivationPoints, skinAvailable, skinWearers } from './loadout';
import type { BlessingValue, LayoutData, Rarity } from './model';

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export interface SupplySummary {
  used: number;
  capacity: number;
}

/**
 * Supply Ability of the active hero and the points used by placed starting equipment. A double-up build has
 * the average of the two heroes', rounded up (config dual_hero.supply_ability: `average`), the bigger one (`max`),
 * both added up (`sum`) or the main hero's only (`main`).
 */
export function supplySummary(loadout: Loadout): SupplySummary | null {
  const { hero, data, profile } = loadout;
  if (!hero || !data.config) return null;
  const cfg = data.config;
  const mode = cfg.dual_hero.supply_ability;
  const heroes = mode === 'main' ? [hero] : buildHeroes(loadout);
  const each = heroes.map((h) => cfg.heroes.supply_ability_base[h.rarity] + cfg.heroes.supply_ability_per_star * (profile.heroes.find((o) => o.id === h.id)?.stars ?? 0));
  const total = each.reduce((a, b) => a + b, 0);
  const capacity = mode === 'sum' ? total : mode === 'average' ? Math.ceil(total / each.length) : Math.max(...each);
  let used = 0;
  for (const e of loadout.entries.values()) {
    if (e.supply && e.kind === 'item') used += cfg.supply_cost[(e.def as Item).rarity];
  }
  return { used, capacity };
}

export interface AvailableSupply {
  item: Item;
  cost: number;
  /** "Beta 3★" — the owned heroes whose stars unlock it. "every warrior" for default starting equipment. */
  unlockedBy: string[];
}

/** The classes whose starting equipment a build can bring: the main hero's, plus the partner's (config dual_hero.supply_classes). */
export function supplyClasses(loadout: Loadout): string[] {
  if (!loadout.hero) return [];
  return loadout.data.config?.dual_hero.supply_classes === 'main' ? [loadout.hero.class] : buildClasses(loadout);
}

/** A class item can only be brought by that class; an item without a class by everyone, whichever class's hero unlocked it. */
const classCanBring = (item: Item, classes: readonly string[]): boolean => item.class_restriction.length === 0 || item.class_restriction.some((c) => classes.includes(c));

/** Who a default starting item (data `default_supply`) is free for among these classes: "every warrior", or null if it isn't one. */
function defaultFor(item: Item, classes: readonly string[]): string | null {
  if (!item.default_supply) return null;
  if (item.class_restriction.length === 0) return 'every hero';
  const c = item.class_restriction.find((x) => classes.includes(x));
  return c ? `every ${c}` : null;
}

/**
 * Starting equipment the active hero can bring: the class's default items, plus those any owned hero unlocks with
 * enough stars, allowed for the class (class-free items: whatever the unlocking hero's class), and not pet-spawned. A double-up build can bring either class's.
 */
export function availableSupplies(loadout: Loadout): AvailableSupply[] {
  const { hero, data, profile } = loadout;
  if (!hero || !data.config) return [];
  const classes = supplyClasses(loadout);
  const stars = new Map(profile.heroes.map((h) => [h.id, h.stars]));
  const out = new Map<string, AvailableSupply>();
  for (const item of data.items.values()) {
    const who = defaultFor(item, classes);
    if (who) out.set(item.id, { item, cost: data.config.supply_cost[item.rarity], unlockedBy: [who] });
  }
  for (const h of data.heroes.values()) {
    const have = stars.get(h.id);
    if (have === undefined) continue;
    for (const s of h.supplies) {
      if (s.stars > have) continue;
      const item = data.items.get(s.item);
      if (!item || item.kind !== 'item') continue;
      if (!classCanBring(item, classes)) continue;
      const entry = out.get(item.id) ?? { item, cost: data.config.supply_cost[item.rarity], unlockedBy: [] };
      entry.unlockedBy.push(`${h.name} ${s.stars}★`);
      out.set(item.id, entry);
    }
  }
  return [...out.values()].sort((a, b) => a.item.name.localeCompare(b.item.name));
}

/** Activation cost of a pet at its star level (star effects can lower it). */
export function petCost(loadout: Loadout, petId: string, stars: number): number | null {
  const pet = loadout.data.pets.get(petId);
  if (!pet) return null;
  const delta = pet.star_effects.filter((s) => s.stars <= stars).reduce((sum, s) => sum + (s.activation_cost_delta ?? 0), 0);
  return Math.max(0, pet.activation_cost + delta);
}

function inRange(v: BlessingValue, x: number): boolean {
  if ('value' in v) return Math.abs(v.value - x) < 1e-9;
  const [lo, hi] = v.min <= v.max ? [v.min, v.max] : [v.max, v.min];
  return x >= lo - 1e-9 && x <= hi + 1e-9;
}
const showValue = (v: BlessingValue) => ('value' in v ? `${v.value}` : `${v.min} ~ ${v.max}`);

/** `battle`: the battle whose round the limits go by (null = not in one); the build's own unless given. */
export function validateLoadout(loadout: Loadout, battle: LayoutData['battle'] | null = loadout.layoutData.battle): LoadoutIssue[] {
  const { data, profile, hero, heroId } = loadout;
  const cfg = data.config!;
  const issues: LoadoutIssue[] = [...loadout.issues];
  const err = (code: string, message: string, instanceIds?: string[], ref?: string, link?: string) => issues.push({ level: 'error', code, message, instanceIds, ...(ref ? { ref } : {}), ...(link ? { link } : {}) });
  const warn = (code: string, message: string, instanceIds?: string[], ref?: string) => issues.push({ level: 'warning', code, message, instanceIds, ...(ref ? { ref } : {}) });

  // ---------------------------------------------------------------- bag placement (phase 1)
  for (const i of loadout.layout.issues) {
    issues.push({ level: 'error', code: i.code, message: i.message, instanceIds: i.instanceIds, cells: i.cells });
  }

  // ---------------------------------------------------------------- active hero
  const ownedHeroes = new Map(profile.heroes.map((h) => [h.id, h]));
  if (!heroId) err('no_hero', 'No hero chosen: pick one in the Hero box.');
  else if (!hero) err('unknown_hero', `Unknown hero "${heroId}".`);
  else if (!ownedHeroes.has(hero.id)) err('hero_not_owned', `${hero.name} isn't ticked as owned: tick them in the Profile tab.`);
  const { partner, partnerId } = loadout;
  if (partnerId && !partner) err('unknown_hero', `Unknown second hero "${partnerId}".`);
  else if (partner && !ownedHeroes.has(partner.id)) err('hero_not_owned', `${partner.name} (second hero) isn't ticked as owned: tick them in the Profile tab.`);
  if (hero && partner && partner.class === hero.class && !cfg.dual_hero.same_class) err('dual_same_class', `${hero.name} and ${partner.name} are both ${hero.class}s: two heroes have to be of different classes.`);
  const heroes = buildHeroes(loadout);
  const classes = buildClasses(loadout);
  const heroLabel = heroes.map((h) => `${h.name} (${h.class})`).join(' + ');

  // ---------------------------------------------------------------- skin skills (up to 2 equipped)
  const wearers = skinWearers(loadout, profile.equipped_skins ?? []);
  for (const id of profile.equipped_skins ?? []) {
    const skin = data.skins.get(id);
    if (!skin) continue;
    if (!skin.skill) {
      warn('skin_no_skill', `${skin.name} has no skin skill.`);
      continue;
    }
    const owned = profile.skins?.find((s) => s.id === id);
    const a = skin.available;
    if (!owned) warn('skin_not_owned', `${skin.name} (${skin.skill.name}) is equipped but not owned: set its stars in the Profile tab.`, undefined, id);
    else if (hero && !skinAvailable(loadout, a)) {
      warn('skin_unavailable', `${skin.skill.name} (${skin.name}) isn't available to ${heroes.map((h) => h.name).join(' or ')}, so it does nothing.`, undefined, id);
    } else if (hero && !wearers.get(id)) {
      warn('skin_no_hero', `${skin.name} has no hero to wear it: in a double-up build each hero wears ${plural(cfg.dual_hero.skins_per_hero, 'skin')} that fits them, so ${skin.skill.name} does nothing.`, undefined, id);
    } else if ((profile.skin_quests_forced ?? []).includes(id)) {
      // Forced on: no quest warning.
    } else if (checkSkinQuest(loadout, skin).status === 'not_met') {
      warn('skin_quest_not_met', `${skin.skill.name} (${skin.name}) is off: this bag doesn't meet its quest (${checkSkinQuest(loadout, skin).detail}).`, undefined, id);
    } else if (checkSkinQuest(loadout, skin).status !== 'met' && !(profile.skin_quests_done ?? []).includes(id)) warn('skin_quest', `${skin.skill.name} (${skin.name}) does nothing until its quest is done.`, undefined, id);
  }

  // ---------------------------------------------------------------- items: class, hero-exclusive, supplies
  for (const e of loadout.entries.values()) {
    if (e.kind !== 'item') continue;
    const item = e.def as Item;
    const id = [e.instanceId];
    if (hero && item.class_restriction.length > 0 && !item.class_restriction.some((c) => classes.includes(c))) {
      err('class_restriction', heroes.length > 1 ? `${item.name} is ${item.class_restriction.join('/')} only; this build plays ${heroLabel}.` : `${item.name} is ${item.class_restriction.join('/')} only; ${hero.name} is a ${hero.class}.`, id);
    }
    if (e.supply) {
      if (item.kind === 'pet_spawn' || item.kind === 'skin_spawn') {
        err('supply_pet_spawn', `${item.name} is ${item.kind === 'pet_spawn' ? 'pet' : 'skin'}-spawned and can't be starting equipment.`, id);
        continue;
      }
      if (hero) {
        // A default item of the class, or unlocked by any owned hero with enough stars. Class items need that class (either class in a double-up build).
        const sc = supplyClasses(loadout);
        const unlockers = [...data.heroes.values()].filter(
          (h) => classCanBring(item, sc) && h.supplies.some((s) => s.item === item.id && s.stars <= (ownedHeroes.get(h.id)?.stars ?? -1)),
        );
        if (unlockers.length === 0 && !defaultFor(item, sc)) {
          const where = [...data.heroes.values()]
            .flatMap((h) => h.supplies.filter((s) => s.item === item.id).map((s) => `${h.name} ${s.stars}★`))
            .join(', ');
          err(
            'supply_locked',
            `${item.name} isn't unlocked as starting equipment for ${sc.join(' or ')}s` + (where ? ` (unlocked by ${where}).` : ' (no hero unlocks it).'),
            id,
          );
        }
      }
    } else if (item.hero_exclusive && hero && !(cfg.dual_hero.exclusive_items_in_shop === 'main' ? [hero] : heroes).some((h) => h.id === item.hero_exclusive)) {
      const owner = data.heroes.get(item.hero_exclusive)?.name ?? item.hero_exclusive;
      err('hero_exclusive_shop', `${item.name} is ${owner}'s exclusive item: only in the shop when playing ${owner} (or bring it as starting equipment).`, id);
    }
  }
  for (const e of loadout.entries.values()) {
    const skinId = e.kind === 'item' ? (e.def as Item).skin_exclusive : undefined;
    if (!skinId || (profile.equipped_skins ?? []).includes(skinId)) continue;
    const skin = data.skins.get(skinId);
    warn('skin_exclusive', `${e.def.name} is only made by ${skin?.skill?.name ?? skinId} (${skin?.name ?? skinId}), which this build doesn't bring.`, [e.instanceId]);
  }
  const supply = supplySummary(loadout);
  if (supply && supply.used > supply.capacity) {
    const ids = [...loadout.entries.values()].filter((e) => e.supply).map((e) => e.instanceId);
    err('supply_capacity', `Starting equipment uses ${supply.used} / ${supply.capacity} Supply Ability points.`, ids);
  }
  if (supply && supply.used > 0 && isDualHero(loadout) && cfg.dual_hero.supply_ability === 'average') {
    warn('supply_average', `With two heroes, Supply Ability is taken as the average of both, rounded up (${supply.capacity}). This isn't confirmed in game.`);
  }
  const supplyCopies = new Map<string, string[]>();
  for (const e of loadout.entries.values()) if (e.supply) supplyCopies.set(e.def.id, [...(supplyCopies.get(e.def.id) ?? []), e.instanceId]);
  for (const [id, ids] of supplyCopies) {
    if (ids.length > 1) err('supply_duplicate', `${data.items.get(id)?.name ?? id} is starting equipment ${ids.length}× (only one of each at a time).`, ids);
  }

  // ---------------------------------------------------------------- gear
  const slotLists: [string, 'weapon' | 'shield' | 'ring' | 'glove', ({ id: string; rarity: Rarity; tier: number } | null)[]][] = [
    ['weapon', 'weapon', [profile.gear.weapon]],
    ['shield', 'shield', [profile.gear.shield]],
    ['rings', 'ring', profile.gear.rings],
    ['gloves', 'glove', profile.gear.gloves],
  ];
  const equippedCount = new Map<string, number>();
  for (const [field, slot, refs] of slotLists) {
    const present = refs.filter((r): r is NonNullable<typeof r> => r !== null);
    if (present.length > cfg.gear.slots[slot]) {
      err('gear_slot_count', `${plural(present.length, slot)} equipped; the limit is ${cfg.gear.slots[slot]}.`);
    }
    present.forEach((ref, i) => {
      const where = refs.length > 1 ? `gear.${field}[${i}]` : `gear.${field}`;
      equippedCount.set(ref.id, (equippedCount.get(ref.id) ?? 0) + 1);
      const gear = data.gear.get(ref.id);
      if (!gear) return; // reported by the profile loader
      if (gear.slot !== slot) err('gear_slot', `${where}: ${gear.name} is a ${gear.slot}, not a ${slot}.`);
      if (!cfg.rarities.gear.includes(ref.rarity)) err('gear_rarity', `${where}: ${gear.name} can't be ${ref.rarity}.`);
      const maxTier = cfg.gear.max_tier[ref.rarity] ?? 0;
      if (ref.tier > maxTier) err('gear_tier', `${where}: ${gear.name} is ${ref.rarity}+${ref.tier}, but ${ref.rarity} goes up to +${maxTier}.`);
    });
  }
  const placedGear = new Map<string, string[]>();
  for (const e of loadout.entries.values()) {
    if (e.kind !== 'gear') continue;
    placedGear.set(e.def.id, [...(placedGear.get(e.def.id) ?? []), e.instanceId]);
    if (e.supply) err('supply_gear', `${e.def.name} is gear, not starting equipment.`, [e.instanceId]);
  }
  for (const [gid, ids] of placedGear) {
    const n = equippedCount.get(gid) ?? 0;
    if (ids.length > n) err('gear_not_equipped', `${data.gear.get(gid)!.name} is in the bag ${ids.length}× but picked ${n}× in the Gear box.`, ids);
  }
  for (const [gid, n] of equippedCount) {
    const gear = data.gear.get(gid);
    if (!gear) continue;
    const placed = placedGear.get(gid)?.length ?? 0;
    if (gear.shape === null) warn('gear_needs_shape', `${gear.name} is equipped but has no shape yet, so it isn't in the bag. Enter its shape in the item editor.`);
    else if (placed < n) warn('gear_not_placed', `${gear.name} is equipped but not placed in the bag (gear is brought into every battle).`, undefined, gid);
  }

  // ---------------------------------------------------------------- pets
  if (profile.pets.length > cfg.pets.max_equipped) err('pet_count', `${profile.pets.length} pets equipped; the limit is ${cfg.pets.max_equipped}.`);
  let cost = 0;
  const petsSeen = new Set<string>();
  for (const p of profile.pets) {
    const pet = data.pets.get(p.id);
    if (!pet) continue;
    if (petsSeen.has(p.id)) err('pet_duplicate', `${pet.name} is equipped more than once (one of each pet).`, undefined, p.id);
    petsSeen.add(p.id);
    if (p.stars > cfg.pets.max_stars) err('pet_stars', `${pet.name}: ${p.stars}★, the maximum is ${cfg.pets.max_stars}★.`);
    if (!p.active) continue;
    cost += petCost(loadout, p.id, p.stars) ?? 0;
    if (pet.ignored) warn('pet_ignored', `${pet.name} is active but isn't simulated.`);
  }
  // Lasting spawns (big spiders) add up over a run, at most one use of the pet per round (user, 2026-12-24): only a warning.
  const { max: lastingMax } = cfg.pets.lasting_spawns;
  const round = roundOf(data, battle);
  for (const p of profile.pets) {
    const pet = data.pets.get(p.id);
    if (!pet || pet.ignored) continue;
    for (const s of lastingSpawns(pet, p)) {
      const n = s.kept + s.count;
      const limit = Math.min(lastingMax, round?.number ?? lastingMax);
      if (n <= limit) continue;
      const name = data.items.get(s.stays_as)?.name ?? s.stays_as;
      const why = round && limit < lastingMax ? `by ${round.kind === 'wave' ? 'round' : round.kind} ${round.number} you can have ${limit}` : `you can have up to ${lastingMax}`;
      warn('pet_lasting_spawns', `${n} ${name}s${s.count ? `, counting this round's ${data.items.get(s.item)?.name ?? s.item}` : ''}: ${why} (${pet.name} works once per round).`, undefined, p.id);
    }
  }
  const petPoints = petActivationPoints(loadout);
  if (cost > petPoints)
    warn('pet_cost', isDualHero(loadout) ? `Active pets cost ${cost} points; this two-hero build has ${petPoints} per run.` : `Active pets cost ${cost} points; each hero has ${petPoints} per run.`);

  // ---------------------------------------------------------------- double-up: one link slot per hero
  if (isDualHero(loadout)) {
    for (const h of heroes) {
      const owned = ownedHeroes.get(h.id);
      if (!owned?.links.length) continue;
      const kept = activeLinks(loadout, h.id);
      const need = h.id === hero!.id ? cfg.dual_hero.link_slot_stars.main : cfg.dual_hero.link_slot_stars.partner;
      const dropped = owned.links.filter((l) => !kept.includes(l)).map((l) => data.skills.get(l)?.name ?? l);
      if (dropped.length)
        warn(
          'dual_link_slot',
          `In a double-up build ${h.name} has one link slot (opens at ${need}★${owned.stars < need ? `; ${h.name} is ${owned.stars}★` : ''}), so ${dropped.join(' and ')} ${dropped.length === 1 ? "doesn't" : "don't"} count.`,
        );
    }
  }

  // ---------------------------------------------------------------- per-hero: stars, blessings, links
  for (const owned of profile.heroes) {
    const h = data.heroes.get(owned.id);
    if (!h) continue;
    const eq = owned.blessings?.equipped ?? [];
    if (eq.length > cfg.blessings.max_per_hero) err('blessing_count', `${h.name} has ${eq.length} blessings; the maximum is ${cfg.blessings.max_per_hero}.`, undefined, h.id);
    const seen = new Set<string>();
    for (const b of eq) {
      const def = data.blessings.get(b.id);
      if (!def) continue;
      // Common and class blessings can be taken several times (user, 2026-11-24); a unique blessing only once.
      if (seen.has(b.id) && def.kind === 'unique') err('blessing_duplicate', `${h.name} has ${def.name} more than once (at most one of each unique blessing).`, undefined, h.id);
      seen.add(b.id);
      if (def.kind === 'class' && def.class !== h.class) err('blessing_class', `${def.name} is a ${def.class} blessing; ${h.name} is a ${h.class}.`, undefined, h.id);
      if (def.kind === 'unique' && def.hero !== h.id) {
        err('blessing_hero', `${def.name} is ${data.heroes.get(def.hero!)?.name ?? def.hero}'s blessing, not ${h.name}'s.`, undefined, h.id);
      }
      const range = def.values[b.rarity];
      if (!range) {
        err('blessing_rarity', `${h.name}: ${def.name} doesn't exist at ${b.rarity} (available: ${Object.keys(def.values).join(', ')}).`, undefined, h.id);
      } else if (!inRange(range, b.value)) {
        warn('blessing_value', `${h.name}: ${def.name} ${b.rarity} is ${showValue(range)}, but you entered ${b.value}.`, undefined, h.id);
      }
    }

    const slots = cfg.heroes.skill_link_stars.filter((s) => s <= owned.stars).length;
    if (owned.links.length > slots) {
      err('link_slots', `${h.name} at ${owned.stars}★ has ${plural(slots, 'link slot')} but ${owned.links.length} links are set.`, undefined, h.id);
    }
    const linked = new Set<string>();
    for (const l of owned.links) {
      const skill = data.skills.get(l);
      if (!skill) continue;
      if (linked.has(l)) err('link_duplicate', `${h.name} links ${skill.name} twice.`, undefined, h.id, l);
      linked.add(l);
      const owner = data.heroes.get(skill.hero)!;
      if (owner.id === h.id) {
        err('link_own_skill', `${h.name} can't link their own skill ${skill.name}.`, undefined, h.id, l);
        continue;
      }
      if (owner.class !== h.class) err('link_class', `${skill.name} is a ${owner.class} skill (${owner.name}); ${h.name} is a ${h.class}.`, undefined, h.id, l);
      const need = owner.skill_links.find((s) => s.skill === l)?.stars;
      const have = ownedHeroes.get(owner.id)?.stars;
      if (need === undefined) err('link_unavailable', `${owner.name}'s ${skill.name} can't be linked.`, undefined, h.id, l);
      else if (have === undefined || have < need) {
        err('link_locked', `${skill.name} needs ${owner.name} at ${need}★ (you have ${have === undefined ? 'no ' + owner.name : `${have}★`}).`, undefined, h.id, l);
      }
    }
  }
  return issues;
}
