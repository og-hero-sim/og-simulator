/** Build the two combatants for a battle from a loadout and an enemy (SPEC §7). */
import { artifactAssumptions, artifactStarsOf, modEffects } from '../artifacts';
import { withStatTotals } from '../accountStats';
import { type Cell, type Layout, type Rotation, buildLayout, findFirstFit, footprintOf, isUsable, placeFootprint, resolveDots } from '../bag';
import { activeEffects } from '../effects/resolve';
import type { GameData, Gear, Item, Pet, Skin } from '../loader';
import { type Loadout, activeLinks, buildBlessings, buildHeroIds, buildHeroNames, buildHeroes, buildLoadout, copyName, copyNumbers, skinAvailable, skinWearers } from '../loadout';
import { type EnemyData, type ItemEffect, ItemEffectSchema, type LayoutData, statBoostsItem } from '../model';
import { parseAbbrev, resolveRatio } from '../numbers';
import { checkSkinQuest } from '../skinQuests';
import { aggregateStats, blessingTagBonus } from '../stats';
import type { Combatant, CombatItem, CombatSkill } from './types';

/** An enemy from data/enemies or typed into a layout. */
export type EnemyInput = Omit<EnemyData, 'source' | 'verified' | 'url' | 'observed_with'> & { source?: string; verified?: boolean };

export const zeroDynamic = () => ({ haste_pct: 0, damage_pct: 0, accuracy_pct: 0, crit_chance_pct: 0, crit_damage_pct: 0, skill_damage_pct: 0, block_dmg_pct: 0, atk_dmg_pct: 0, atk_ratio_pct: 0 });

// ---------------------------------------------------------------- pet-spawned items

export interface SpawnResult {
  loadout: Loadout;
  /** Instance id → status factors for what it inflicts. */
  multipliers: Map<string, Record<string, number>>;
  /** Instance id → seconds added to its Base Cooldown (and to what it hatches into). */
  cooldownDeltas: Map<string, number>;
  warnings: string[];
}

/**
 * Active pets that put items in the bag fill empty cells at the start of battle (SPEC §4.5):
 * scan left to right, top to bottom, place each in the first spot it fits, unrotated. Items I
 * placed by hand count towards the number spawned.
 */
export function withPetSpawns(loadout: Loadout): SpawnResult {
  const { data, profile } = loadout;
  const warnings: string[] = [];
  const multipliers = new Map<string, Record<string, number>>();
  const cooldownDeltas = new Map<string, number>();
  const deltas: { items: Set<string>; seconds: number }[] = [];
  const factors: { items: Set<string>; status: string; factor: number }[] = [];
  for (const p of profile.pets) {
    const pet = data.pets.get(p.id);
    // Switched off, its hatched spiders from earlier rounds are still there, with its star bonuses.
    if (!pet || pet.ignored || (!p.active && !p.kept)) continue;
    const items = new Set(pet.spawns.flatMap((s) => (s.stays_as ? [s.item, s.stays_as] : [s.item])));
    for (const m of pet.spawn_inflict_multiplier) if (p.stars >= m.stars) factors.push({ items, status: m.status, factor: m.factor });
    for (const d of pet.spawn_cooldown_delta) if (p.stars >= d.stars) deltas.push({ items, seconds: d.seconds });
  }
  const want = wantedSpawns(loadout);
  if (want.size === 0) return { loadout, multipliers, cooldownDeltas, warnings };

  const placements = [...loadout.layoutData.placements];
  const defs = new Map<string, Item | Gear>([...data.items, ...data.gear]);
  let layout = loadout.layout;
  for (const [itemId, count] of want) {
    const def = data.items.get(itemId);
    const fp = def ? footprintOf(def) : null;
    if (!def || !fp) {
      warnings.push(`Spawned item "${itemId}" is unknown or has no shape.`);
      continue;
    }
    const already = placements.filter((p) => p.item === itemId).length;
    for (let k = 1; k <= count - already; k++) {
      const at = findFirstFit(layout, fp, 0);
      if (!at) {
        warnings.push(`No room for ${count - already - k + 1} more ${def.name} (${def.kind === 'skin_spawn' ? 'skin' : 'pet'}-spawned).`);
        break;
      }
      placements.push({ id: `spawn:${itemId}#${k}`, item: itemId, x: at.x, y: at.y, rotation: 0, supply: false });
      layout = buildLayout(loadout.bag, placements.map((p, i) => ({ instanceId: p.id ?? `p${i}`, itemId: p.item, x: p.x, y: p.y, rotation: p.rotation })), defs);
    }
  }
  const next = buildLoadout(data, profile, { ...loadout.layoutData, placements });
  for (const e of next.entries.values()) {
    for (const f of factors) {
      if (!f.items.has(e.def.id)) continue;
      const m = multipliers.get(e.instanceId) ?? {};
      m[f.status] = (m[f.status] ?? 1) * f.factor;
      multipliers.set(e.instanceId, m);
    }
    for (const d of deltas) if (d.items.has(e.def.id)) cooldownDeltas.set(e.instanceId, (cooldownDeltas.get(e.instanceId) ?? 0) + d.seconds);
  }
  return { loadout: next, multipliers, cooldownDeltas, warnings };
}

/**
 * A pet's spawns that last ("permanently maintained": the Hefty Egg Sack) at its stars: what each becomes, how many
 * come out this round (none with the pet switched off), and how many hatched ones the build has from earlier rounds (user, 2026-12-24: "you get one
 * that lasts across chapters and stays hatched"); those stay with the pet switched off too. The first lasting spawn gets the pet's `kept`.
 */
export function lastingSpawns(pet: Pet, brought: { stars: number; active: boolean; kept?: number }): { item: string; stays_as: string; count: number; kept: number }[] {
  return pet.spawns.flatMap((s) => (s.stays_as && brought.stars >= s.stars ? [{ item: s.item, stays_as: s.stays_as, count: brought.active ? s.count : 0, kept: 0 }] : [])).map((s, i) => ({ ...s, kept: i === 0 ? (brought.kept ?? 0) : 0 }));
}

/**
 * What active pets and skin skills ("My minions!": Blood Moon Familiars) put in the bag, and the hatched spiders
 * from earlier rounds: item id → how many.
 * Biggest shapes first, so they're placed first (user, 2026-12-14: the Hefty Egg Sack before the small sacks,
 * or the small ones fill the 2×2 gaps and the big one ends up in storage). Same size: the pets' order.
 */
export function wantedSpawns(loadout: Loadout): Map<string, number> {
  const want = new Map<string, number>();
  const add = (item: string, n: number) => want.set(item, (want.get(item) ?? 0) + n);
  for (const p of loadout.profile.pets) {
    const pet = loadout.data.pets.get(p.id);
    if (pet && !pet.ignored) {
      if (p.active) for (const s of pet.spawns) if (p.stars >= s.stars) add(s.item, s.count);
      for (const s of lastingSpawns(pet, p)) if (s.kept) add(s.stays_as, s.kept);
    }
  }
  for (const { skin, stars } of activeSkins(loadout)) for (const s of skin.spawns) if (stars >= s.stars) add(s.item, s.count);
  const size = (id: string) => {
    const def = loadout.data.items.get(id);
    return (def && footprintOf(def)?.cells.length) || 0;
  };
  return new Map([...want].sort(([a], [b]) => size(b) - size(a)));
}

/** Put in the bag by a pet or a skin skill (never bought): the bag keeps as many as the pets / skins give. */
export const isSpawnItem = (data: GameData, id: string) => {
  const kind = data.items.get(id)?.kind;
  return kind === 'pet_spawn' || kind === 'skin_spawn';
};

/**
 * The build with its pet / skin spawns as real items (user, 2026-11-06: in game they come with the shop once
 * the pet or skin is on, and can be moved like any item). They're shadows other items can be put over
 * (user, 2026-12-14): a spawn under another item (or off the bag) is taken out and put back in the first
 * free spot, and one with no room left goes to the storage box. Missing ones go in the first free spot too (as
 * at the start of battle), ones no pet or skin gives any more are taken out (storage first, then the bag,
 * newest first). What a pet or skin gives is worked out without its spawns in the bag, so this settles in one
 * step. Null when nothing changes.
 */
export function syncSpawnPlacements(loadout: Loadout): LayoutData | null {
  const { data, profile, layoutData } = loadout;
  const spawn = (p: { item: string }) => isSpawnItem(data, p.item);
  const want = wantedSpawns(buildLoadout(data, profile, { ...layoutData, placements: layoutData.placements.filter((p) => !spawn(p)) }));
  const placements = [...layoutData.placements];
  const storage = [...(layoutData.storage ?? [])];
  const count = (id: string) => placements.filter((p) => p.item === id).length + storage.filter((p) => p.item === id).length;
  let changed = false;
  for (const id of new Set([...placements, ...storage].filter(spawn).map((p) => p.item))) {
    for (let extra = count(id) - (want.get(id) ?? 0); extra > 0; extra--) {
      const last = (list: { item: string }[]) => list.map((p) => p.item).lastIndexOf(id);
      if (last(storage) >= 0) storage.splice(last(storage), 1);
      else placements.splice(last(placements), 1);
      changed = true;
    }
  }
  const defs = new Map<string, Item | Gear>([...data.items, ...data.gear]);
  const layoutOf = () => buildLayout(loadout.bag, placements.map((p, i) => ({ instanceId: p.id ?? `new ${i}`, itemId: p.item, x: p.x, y: p.y, rotation: p.rotation })), defs);
  // Spawns under another item (or another spawn, or off the bag) come out, to be put back below. Items that
  // aren't spawns are never moved.
  const taken = new Set<number>();
  {
    const filled = new Set<string>();
    const mark = (cells: Cell[]) => cells.forEach((c) => filled.add(`${c.x},${c.y}`));
    const cellsOf = (p: (typeof placements)[number]) => {
      const def = defs.get(p.item);
      const fp = def ? footprintOf(def) : null;
      return fp ? placeFootprint(fp, { x: p.x, y: p.y, rotation: p.rotation ?? 0 }).cells : [];
    };
    placements.forEach((p) => !spawn(p) && mark(cellsOf(p)));
    placements.forEach((p, i) => {
      if (!spawn(p)) return;
      const cells = cellsOf(p);
      if (cells.length && cells.every((c) => isUsable(loadout.bag, c.x, c.y) && !filled.has(`${c.x},${c.y}`))) mark(cells);
      else taken.add(i);
    });
  }
  if (taken.size) {
    for (const i of [...taken].sort((a, b) => b - a)) placements.splice(i, 1);
    changed = true;
  }
  let layout = layoutOf();
  for (const [id, n] of want) {
    const def = data.items.get(id);
    const fp = def && isSpawnItem(data, id) ? footprintOf(def) : null;
    if (!fp) continue;
    for (let k = count(id); k < n; k++) {
      const at = findFirstFit(layout, fp, 0);
      // No room in the bag: into the storage box's corner (user, 2026-12-14).
      if (!at) storage.push({ item: id, x: 1, y: 1, rotation: 0, supply: false });
      else {
        placements.push({ item: id, x: at.x, y: at.y, rotation: 0, supply: false });
        layout = layoutOf();
      }
      changed = true;
    }
  }
  if (!changed) return null;
  const { storage: _s, ...rest } = layoutData;
  return { ...rest, placements, ...(storage.length ? { storage } : {}) };
}

/**
 * The build as a mode without pets plays it (config modes.<mode>.pets: false, raids; owner, 2026-12-25): no pet is on
 * and nothing a pet put in the bag is there, hatched spiders included. Skins' items stay.
 */
export function withoutPets(loadout: Loadout): Loadout {
  const { data, profile, layoutData } = loadout;
  const placements = layoutData.placements.filter((p) => data.items.get(p.item)?.kind !== 'pet_spawn');
  if (!profile.pets.length && placements.length === layoutData.placements.length) return loadout;
  return buildLoadout(data, { ...profile, pets: [] }, { ...layoutData, placements });
}

/** The build with some stats at typed-in totals (accountStats withStatTotals); the build itself when none are. */
export function withTestStats(loadout: Loadout, totals: Readonly<Record<string, number>>): Loadout {
  const profile = withStatTotals(loadout.data, loadout.profile, buildHeroIds(loadout), totals);
  return profile === loadout.profile ? loadout : buildLoadout(loadout.data, profile, loadout.layoutData);
}

/**
 * The bag as an item that isn't a spawn sees it: pet / skin spawns' cells count as free, since they're shadows
 * other items can be put over (user, 2026-12-14; syncSpawnPlacements then moves them out of the way).
 */
export function solidLayout(data: GameData, layout: Layout): Layout {
  const spawns = new Set([...layout.items].filter(([, it]) => isSpawnItem(data, it.placement.itemId)).map(([id]) => id));
  if (!spawns.size) return layout;
  return { ...layout, items: new Map([...layout.items].filter(([id]) => !spawns.has(id))), occupancy: layout.occupancy.map((ids) => ids.filter((id) => !spawns.has(id))) };
}

/**
 * The build with its pet / skin spawns taken out of the bag and storage (user, 2026-12-14: "hide pet spawns").
 * The start of battle then puts them in the first free spots, as withPetSpawns does. Null when there are none.
 */
export function withoutSpawnPlacements(data: GameData, layoutData: LayoutData): LayoutData | null {
  const keep = (p: { item: string }) => !isSpawnItem(data, p.item);
  const storage = layoutData.storage ?? [];
  if (layoutData.placements.every(keep) && storage.every(keep)) return null;
  const { storage: _s, ...rest } = layoutData;
  const left = storage.filter(keep);
  return { ...rest, placements: layoutData.placements.filter(keep), ...(left.length ? { storage: left } : {}) };
}

// ---------------------------------------------------------------- player
// ---------------------------------------------------------------- player

/** The build's blessings (both heroes' in a double-up build) that only apply while a condition holds. */
export function conditionalBlessings(loadout: Loadout): Combatant['conditionalStats'] {
  return buildBlessings(loadout).flatMap((b) => {
    const def = loadout.data.blessings.get(b.id);
    return def?.combat_bonus ? [{ stat: def.combat_bonus.stat, amount: b.value, when: def.combat_bonus.when, label: def.name }] : [];
  });
}

/**
 * The active hero's skills in battle: both of their own skills plus the skills linked into their
 * link slots (profile links). Each becomes an effect owner outside the bag (kind 'skill'). A double-up
 * build adds the partner's own skills and links (a skill both have counts once).
 */
export function heroSkillSources(loadout: Loadout, warnings: string[] = []): CombatItem[] {
  const hero = loadout.hero;
  if (!hero) return [];
  const owner = new Map<string, { heroName: string; skill: { id: string; name: string }; data: (typeof hero.skill_effects)[string] | undefined }>();
  for (const h of loadout.data.heroes.values()) for (const s of h.skills) owner.set(s.id, { heroName: h.name, skill: s, data: h.skill_effects[s.id] });
  // A double-up build: each hero's one link slot (activeLinks).
  const ids = buildHeroes(loadout).flatMap((h) => [...h.skills.map((s) => s.id), ...activeLinks(loadout, h.id)]);
  // A unique blessing that buffs a skill is only ever on that skill's own hero (validate.ts), so every build hero's can be read.
  const blessings = buildBlessings(loadout);
  const out: CombatItem[] = [];
  for (const id of [...new Set(ids)]) {
    const o = owner.get(id);
    if (!o) continue;
    if (!o.data) {
      warnings.push(`Hero skill "${o.skill.name}" isn't entered yet, so it isn't simulated.`);
      continue;
    }
    if (o.data.status === 'needs_values' || o.data.status === 'partial') {
      warnings.push(`Hero skill "${o.skill.name}" is ${o.data.status === 'partial' ? 'only partly' : 'not'} simulated${o.data.notes ? `: ${o.data.notes}` : '.'}`);
    }
    if (o.data.effects.length === 0) continue;
    // Unique blessings of the build's heroes that buff this skill change its numbers.
    const effects = o.data.effects.map((effect) => structuredClone(effect));
    for (const b of blessings) {
      const def = loadout.data.blessings.get(b.id);
      if (def?.buffs_skill !== id || !def.skill_mods) continue;
      for (const m of def.skill_mods) {
        const e = effects[m.effect] as Record<string, unknown> | undefined;
        if (!e) continue;
        const keys = m.path.split('.');
        let obj: Record<string, unknown> = e;
        for (const k of keys.slice(0, -1)) obj = (obj[k] as Record<string, unknown>) ?? {};
        const last = keys.at(-1)!;
        const cur = typeof obj[last] === 'number' ? (obj[last] as number) : 0;
        obj[last] = m.op === 'add' ? cur + b.value : m.op === 'add_pct_of_one' ? cur + b.value / 100 : cur * (1 + b.value / 100);
      }
    }
    out.push({
      id: `skill:${id}`,
      itemId: id,
      name: `${o.heroName}: ${o.skill.name}`,
      side: 'player',
      kind: 'skill',
      tags: [],
      damage: null,
      baseCooldown: null,
      staticHastePct: 0,
      accuracy: null,
      critChancePct: 0,
      critDamagePct: 0,
      hits: 1,
      maxAttacks: null,
      alwaysHit: false,
      effects: effects.map((effect, index) => ({ effect, index })),
      effectValues: {},
      dotTargets: [],
      skill: null,
      inflictMultiplier: {},
      temporary: false,
      origin: null,
      progress: 0,
      attacks: 0,
      dynamic: zeroDynamic(),
      sealedUntil: 0,
    });
  }
  return out;
}

/**
 * Equipped skin skills (profile equipped_skins, up to 2) that work right now: owned, quest done, and
 * available to the active hero (everyone, the hero's class, or the hero; either hero in a double-up build). Problems go to `warnings`.
 */
export function activeSkins(loadout: Loadout, warnings: string[] = []): { skin: Skin; stars: number }[] {
  const hero = loadout.hero;
  const out: { skin: Skin; stars: number }[] = [];
  const wearers = skinWearers(loadout, loadout.profile.equipped_skins ?? []);
  for (const id of loadout.profile.equipped_skins ?? []) {
    const skin = loadout.data.skins.get(id);
    const owned = loadout.profile.skins?.find((s) => s.id === id);
    if (!skin || !skin.skill) continue;
    if (!owned) {
      warnings.push(`Skin skill "${skin.skill.name}" is equipped but ${skin.name} isn't owned (set its stars in the Profile tab).`);
      continue;
    }
    const ok = !!hero && skinAvailable(loadout, skin.available);
    if (!ok) {
      warnings.push(`Skin skill "${skin.skill.name}" isn't available to ${hero ? buildHeroes(loadout).map((h) => h.name).join(' or ') : 'this hero'}, so it does nothing.`);
      continue;
    }
    // A double-up build: each hero wears one skin that fits them.
    if (!wearers.get(id)) {
      warnings.push(`Skin skill "${skin.skill.name}" does nothing: no hero is free to wear ${skin.name} (one skin per hero in a double-up build).`);
      continue;
    }
    // Forced on: whatever the bag holds now (the quest was met earlier in the run).
    if ((loadout.profile.skin_quests_forced ?? []).includes(id)) {
      out.push({ skin, stars: owned.stars });
      continue;
    }
    // The bag decides quests about what's in it; for the rest, the profile's "quest done" tick does.
    const q = checkSkinQuest(loadout, skin);
    if (q.status === 'not_met') {
      warnings.push(`Skin skill "${skin.skill.name}" is off: this bag doesn't meet its quest (${q.detail}).`);
      continue;
    }
    if (q.status !== 'met' && !(loadout.profile.skin_quests_done ?? []).includes(id)) continue;
    out.push({ skin, stars: owned.stars });
  }
  return out;
}

/** Skin skills in battle: an effect owner outside the bag each, the effects for the skin's stars. */
export function skinSkillSources(loadout: Loadout, warnings: string[] = []): CombatItem[] {
  const out: CombatItem[] = [];
  for (const { skin, stars } of activeSkins(loadout, warnings)) {
    if (skin.status === 'needs_values' || skin.status === 'partial') {
      warnings.push(`Skin skill "${skin.skill!.name}" is ${skin.status === 'partial' ? 'only partly' : 'not'} simulated${skin.notes ? `: ${skin.notes}` : '.'}`);
    }
    const effects = skin.effects.map((effect, index) => ({ effect, index })).filter(({ effect }) => (effect.min_stars ?? 0) <= stars && (effect.max_stars ?? Infinity) >= stars);
    if (effects.length === 0) continue;
    out.push({
      id: `skin:${skin.id}`,
      itemId: skin.id,
      name: `${skin.name}: ${skin.skill!.name}`,
      side: 'player',
      kind: 'skill',
      tags: [],
      damage: null,
      baseCooldown: null,
      staticHastePct: 0,
      accuracy: null,
      critChancePct: 0,
      critDamagePct: 0,
      hits: 1,
      maxAttacks: null,
      alwaysHit: false,
      effects,
      effectValues: {},
      dotTargets: [],
      skill: null,
      inflictMultiplier: {},
      temporary: false,
      origin: null,
      progress: 0,
      attacks: 0,
      dynamic: zeroDynamic(),
      sealedUntil: 0,
    });
  }
  return out;
}

/** Active pets with battle effects: an effect owner outside the bag each, effects up to the pet's stars. */
export function petSkillSources(loadout: Loadout): CombatItem[] {
  const out: CombatItem[] = [];
  for (const p of loadout.profile.pets) {
    const pet = loadout.data.pets.get(p.id);
    if (!pet || !p.active || pet.ignored) continue;
    const effects = pet.effects.map((effect, index) => ({ effect, index })).filter(({ effect }) => (effect.min_stars ?? 0) <= p.stars && (effect.max_stars ?? Infinity) >= p.stars);
    if (effects.length === 0) continue;
    out.push({
      id: `pet:${pet.id}`,
      itemId: pet.id,
      name: `${pet.name}: ${pet.skill.name}`,
      side: 'player',
      kind: 'skill',
      tags: [],
      damage: null,
      baseCooldown: null,
      staticHastePct: 0,
      accuracy: null,
      critChancePct: 0,
      critDamagePct: 0,
      hits: 1,
      maxAttacks: null,
      alwaysHit: false,
      effects,
      effectValues: {},
      dotTargets: [],
      skill: null,
      inflictMultiplier: {},
      temporary: false,
      origin: null,
      progress: 0,
      attacks: 0,
      dynamic: zeroDynamic(),
      sealedUntil: 0,
    });
  }
  return out;
}

/** The build's blessings (both heroes' in a double-up build) that raise statuses inflicted or gained by tagged items. */
export function taggedInflictBlessings(loadout: Loadout): NonNullable<Combatant['taggedInflict']> {
  return buildBlessings(loadout).flatMap((b) => {
    const def = loadout.data.blessings.get(b.id);
    return def?.item_inflict_statuses ? [{ tags: def.target_tags, statuses: def.item_inflict_statuses, pct: b.value }] : [];
  });
}

function buildSkill(gear: { skill?: Gear['skill'] }, loadout: Loadout, atk: number, attackDmg: number, basicAcc: number | null, basicCrit: number, tickS: number, critRate: number): CombatSkill | null {
  const s = gear.skill;
  if (!s || (s.damage === undefined && s.interval_s === undefined && !s.gauge)) return null;
  const cfg = loadout.data.config!;
  const ratio = s.damage ? resolveRatio(s.damage, cfg.observations.display_rounding).ratio : null;
  return {
    damage: ratio !== null ? { base: ratio * atk, typePct: cfg.combat.skill_damage_gets_attack_dmg ? attackDmg : 0 } : null,
    hits: s.hits ?? 1,
    intervalTicks: s.interval_s !== undefined ? Math.max(1, Math.round(s.interval_s / tickS)) : null,
    gauge: s.gauge ?? false,
    castTicks: s.cast_s ? Math.max(1, Math.round(s.cast_s / tickS)) : 0,
    spacingTicks: s.hit_spacing_s !== undefined ? Math.max(1, Math.round(s.hit_spacing_s / tickS)) : null,
    accuracy: s.accuracy ?? basicAcc,
    critChancePct: s.crit_chance !== undefined ? s.crit_chance + critRate : basicCrit,
    alwaysHit: s.always_hit ?? false,
    extraHitsStatus: s.extra_hits_per_status ?? null,
    bonusHits: 0,
    ticks: 0,
    gaugePct: 0,
    activations: 0,
  };
}

/**
 * DMG Reduction stats from my gear and artifacts (Staff of Vitality's "All DMG Reduction +12.5%", Flameheart's main
 * stat): battle reads reductions from combat stats, so they're carried over from the calculated stats.
 */
export function playerReductions(detailed: Record<string, number>): Record<string, number> {
  return Object.fromEntries(Object.entries(detailed).filter(([k, v]) => /(^|_)dmg_reduction$/.test(k) && v !== 0));
}

export function buildPlayer(input: Loadout): { player: Combatant; loadout: Loadout; warnings: string[] } {
  const spawn = withPetSpawns(input);
  const loadout = spawn.loadout;
  const warnings = [...spawn.warnings];
  const cfg = loadout.data.config!;
  const { player: stats, items: final, issues } = aggregateStats(loadout);
  for (const i of issues) if (i.code === 'blessing_not_simulated' || i.code === 'gear_bonus_missing') warnings.push(i.message);
  // Artifact numbers not from the game (placed weapons only).
  const g = loadout.profile.gear;
  for (const ref of [g.weapon, g.shield, ...g.rings, ...g.gloves]) {
    const gear = ref ? loadout.data.gear.get(ref.id) : undefined;
    if (!gear?.artifact || ![...loadout.entries.values()].some((e) => e.kind === 'gear' && e.def.id === gear.id)) continue;
    for (const a of artifactAssumptions(cfg, gear, artifactStarsOf(loadout.profile, gear.id))) warnings.push(`Assumption — ${a}`);
  }
  const items: CombatItem[] = [];
  // What skin skills change in an item's own effects.
  const skinMods = activeSkins(loadout).flatMap(({ skin, stars }) => skin.item_mods.map((m) => ({ ...m, stars })));
  const copies = copyNumbers(loadout.layout);
  const enhancedCells = new Set((loadout.layoutData.enhanced_cells ?? []).map((c) => `${c.x},${c.y}`));
  for (const [id, placed] of loadout.layout.items) {
    const entry = loadout.entries.get(id);
    const s = final.get(id);
    if (!entry || !s) continue;
    const raw = entry.kind === 'item' ? (entry.def as Item).stats : ((entry.def as Gear).basic_attack ?? {});
    const p = placed.placement;
    items.push({
      id,
      itemId: entry.def.id,
      name: copyName(entry.def.name, copies.get(id)),
      side: 'player',
      kind: entry.kind,
      tags: entry.def.tags,
      rarity: entry.kind === 'gear' ? entry.gearRarity : (entry.def as Item).rarity,
      damage: s.damage ? { base: s.damage.base, typePct: s.damage.typePct.total } : null,
      baseCooldown: withCooldownDelta(s.cooldown?.base ?? null, spawn.cooldownDeltas.get(id), cfg.timing.tick_seconds),
      staticHastePct: s.haste.total,
      accuracy: s.accuracy?.total ?? null,
      critChancePct: s.critChance?.total ?? 0,
      critDamagePct: s.critDamage?.total ?? stats.detailed.crit_dmg ?? 100,
      hits: raw.hits ?? 1,
      castTicks: raw.cast_s ? Math.max(1, Math.round(raw.cast_s / cfg.timing.tick_seconds)) : 0,
      activatedCastTicks: (raw as Item['stats']).activated_cast_s ? Math.max(1, Math.round((raw as Item['stats']).activated_cast_s! / cfg.timing.tick_seconds)) : undefined,
      hitSpacingTicks: (raw as Item['stats']).hit_spacing_s ? Math.max(1, Math.round((raw as Item['stats']).hit_spacing_s! / cfg.timing.tick_seconds)) : 0,
      randomExtraHits: (raw as Item['stats']).random_extra_hits,
      autoCritWhen: (raw as Item['stats']).auto_crit_when,
      maxAttacks: (raw as Item['stats']).max_attacks ?? null,
      alwaysHit: (raw as Item['stats']).always_hit ?? false,
      effects: skinMods
        .filter((m) => m.item === entry.def.id)
        .reduce((list, m) => modEffects(list.map((x) => x.effect), m.mods, m.stars).map((effect, i) => ({ effect, index: list[i]!.index })), activeEffects(entry)),
      effectValues: entry.kind === 'item' ? (entry.def as Item).effect_values : {},
      dotTargets: resolveDots(loadout.layout, id).targets,
      // Gear skills, and gear-style skills on custom items.
      skill:
        entry.kind === 'gear' || (entry.def as Item).skill
          ? buildSkill(entry.def as Gear, loadout, stats.atk, stats.detailed.attack_dmg_increase ?? 0, s.accuracy?.total ?? null, s.critChance?.total ?? 0, cfg.timing.tick_seconds, stats.detailed.crit_rate ?? 0)
          : null,
      inflictMultiplier: spawn.multipliers.get(id) ?? {},
      cooldownDeltaS: spawn.cooldownDeltas.get(id),
      temporary: entry.kind === 'item' && (entry.def as Item).temporary,
      enhanced: placed.cells.some((c) => enhancedCells.has(`${c.x},${c.y}`)),
      origin: { x: p.x, y: p.y, rotation: p.rotation },
      progress: 0,
      attacks: 0,
      dynamic: zeroDynamic(),
      sealedUntil: 0,
    });
  }
  const player: Combatant = {
    side: 'player',
    name: buildHeroNames(loadout) || 'Hero',
    maxHp: stats.hp,
    hp: stats.hp,
    block: stats.initialBlock,
    atk: stats.atk,
    stats: stats.detailed,
    combatStats: playerReductions(stats.detailed),
    timedStats: [],
    immunities: new Set(),
    boss: false,
    statuses: new Map(),
    items,
    berserkEnabled: false,
    berserkStacks: 0,
    conditionalStats: conditionalBlessings(loadout),
    taggedInflict: taggedInflictBlessings(loadout),
    skillSources: [...heroSkillSources(loadout, warnings), ...petSkillSources(loadout), ...skinSkillSources(loadout, warnings)],
    atkPct: 0,
  };
  // Bonus ATK already gained this run (flat, as the stats page shows it), only while something in the build carries
  // it over (user, 2026-12-12): as the Total ATK % it is of my ATK, so hits keep stacking their % on top.
  const carried = parseAbbrev(loadout.layoutData.carried_atk ?? 0);
  if (carried > 0 && stats.atk > 0 && carriesOverAtk([...player.items, ...(player.skillSources ?? [])])) player.atkPct = (100 * carried) / stats.atk;
  return { player, loadout, warnings };
}

/** Whether any of these has an add_atk_pct effect that carries over between fights (carries_over). */
function carriesOverAtk(sources: Pick<CombatItem, 'effects'>[]): boolean {
  return sources.some((s) => s.effects.some(({ effect }) => effect.action === 'add_atk_pct' && effect.carries_over));
}

/**
 * The names of what in this build gains Total ATK that carries over between fights (hero skills and links, pets,
 * skins, bag items): the build then takes the bonus ATK already gained (layout carried_atk). Empty = the field does nothing.
 */
export function carryOverAtkSources(loadout: Loadout): string[] {
  const out: string[] = [];
  for (const s of [...heroSkillSources(loadout), ...petSkillSources(loadout), ...skinSkillSources(loadout)]) if (carriesOverAtk([s])) out.push(s.name);
  for (const e of loadout.entries.values()) {
    const effects = (e.def as { effects?: { action: string; carries_over?: boolean }[] }).effects ?? [];
    if (effects.some((f) => f.action === 'add_atk_pct' && f.carries_over) && !out.includes(e.def.name)) out.push(e.def.name);
  }
  return out;
}

/** The counter statuses this build carries over from the last round (gain_carried_counter: Banshee's Hairpin's Echo): the build then takes how much was charged. */
export function carriedCounterSources(loadout: Loadout): { status: string; name: string }[] {
  const out = new Map<string, string>();
  for (const e of loadout.entries.values()) {
    for (const f of (e.def.effects ?? []) as ItemEffect[]) if (f.action === 'gain_carried_counter' && !out.has(f.status!)) out.set(f.status!, e.def.name);
  }
  return [...out].map(([status, name]) => ({ status, name }));
}

/** A Base Cooldown changed by a pet's star effect, never below one tick. No cooldown stays none. */
export function withCooldownDelta(base: number | null, deltaS: number | undefined, tickS: number): number | null {
  if (base === null || !deltaS) return base;
  return Math.max(tickS, base + deltaS);
}

/**
 * A combat item for an item that appears mid-battle (transform_item), at the same bag position.
 * Uses global bonuses and blessing tag bonuses; bonuses from other items' start-of-battle effects
 * don't apply to it (they already resolved).
 */
export function combatItemFromDef(loadout: Loadout, player: Combatant, def: Item, id: string, origin: NonNullable<CombatItem['origin']>, occupantAt: (c: Cell) => string | undefined): CombatItem {
  const st = player.stats;
  const s = def.stats;
  const ratio = s.damage ? resolveRatio(s.damage, loadout.data.config!.observations.display_rounding).ratio : null;
  const typePct =
    (def.tags.includes('weapon') ? (st.attack_dmg_increase ?? 0) : 0) + [...loadout.data.stats.values()].filter((d) => statBoostsItem(d, def)).reduce((a, d) => a + (st[d.id] ?? 0), 0) + blessingTagBonus(loadout, def.tags);
  const fp = footprintOf(def);
  const dots = fp ? placeFootprint(fp, { x: origin.x, y: origin.y, rotation: origin.rotation as Rotation }).dots : [];
  const dotTargets = [...new Set(dots.map(occupantAt).filter((x): x is string => !!x && x !== id))];
  return {
    id,
    itemId: def.id,
    name: def.name,
    side: 'player',
    kind: 'item',
    tags: def.tags,
    damage: ratio !== null ? { base: ratio * player.atk, typePct } : null,
    baseCooldown: s.cooldown ?? null,
    staticHastePct: st.item_haste ?? 0,
    accuracy: s.accuracy !== undefined ? s.accuracy + (st.accuracy_bonus ?? 0) : null,
    critChancePct: (s.crit_chance ?? 0) + (st.crit_rate ?? 0),
    critDamagePct: (st.crit_dmg ?? 100) + (s.crit_damage ?? 0),
    hits: s.hits ?? 1,
    maxAttacks: s.max_attacks ?? null,
    alwaysHit: s.always_hit ?? false,
    effects: def.effects.map((effect, index) => ({ effect, index })),
    effectValues: def.effect_values,
    dotTargets,
    skill: null,
    inflictMultiplier: {},
    temporary: def.temporary,
    origin,
    progress: 0,
    attacks: 0,
    dynamic: zeroDynamic(),
    sealedUntil: 0,
  };
}

// ---------------------------------------------------------------- enemy

/** Is this enemy a player (PvP rules) or a monster? Missing kind: player with a build, monster without. */
/** Does the enemy's build hold player items (shop items or gear, not items made in the enemy item editor)? */
export function hasPlayerItems(data: GameData, e: { build?: { placements: { item: string }[] } }): boolean {
  return (e.build?.placements ?? []).some((p) => data.gear.has(p.item) || (data.items.has(p.item) && !data.items.get(p.item)!.enemy_item));
}

/** Monster or player (PvP). Unless set, a player when its build has player items (without data: when it has a build). */
export const enemyKind = (e: { kind?: 'monster' | 'player'; build?: { placements: { item: string }[] } }, data?: GameData): 'monster' | 'player' =>
  e.kind ?? (e.build ? (!data || hasPlayerItems(data, e) ? 'player' : 'monster') : 'monster');

/** Instance-id prefix for an enemy's items (kept apart from mine in reports and lookups). */
export const enemyPrefix = (index: number) => (index > 0 ? `enemy${index + 1}:` : 'enemy:');

/**
 * An enemy with a build: built exactly like me (bag items, gear and its skills, hero skills,
 * blessings, pets, auras, calculated stats), then moved to the enemy side.
 */
export function buildEnemyFromBuild(data: GameData, enemy: EnemyInput, boss: boolean, index = 0): { enemy: Combatant; loadout: Loadout; warnings: string[] } {
  const b = enemy.build!;
  const lo = buildLoadout(data, b.profile, { placements: b.placements, bag: b.bag, enhanced_cells: b.enhanced_cells });
  const p = buildPlayer(lo);
  const prefix = enemyPrefix(index);
  const move = (it: CombatItem) => {
    it.id = prefix + it.id;
    it.side = 'enemy';
    it.dotTargets = it.dotTargets.map((d) => prefix + d);
  };
  p.player.items.forEach(move);
  p.player.skillSources?.forEach(move);
  const c = p.player;
  c.side = 'enemy';
  c.name = enemy.name;
  c.boss = boss;
  c.combatStats = { ...c.combatStats, ...(enemy.resistances ?? {}), ...(enemy.vulnerabilities ?? {}) };
  if (enemy.damage_reduction) c.combatStats.dmg_reduction = (c.combatStats.dmg_reduction ?? 0) + enemy.damage_reduction;
  c.immunities = new Set(enemy.immunities ?? []);
  const warnings = p.warnings.map((w) => `${enemy.name}: ${w}`);
  if ((enemy.attacks ?? []).length) warnings.push(`${enemy.name}: has a build, so its typed-in attacks are ignored.`);
  const others = (enemy.traits ?? []).filter((t) => t !== 'short_time_limit');
  if (others.length) warnings.push(`${enemy.name}: traits (${others.join(', ')}) are descriptions only [later].`);
  return { enemy: c, loadout: p.loadout, warnings };
}

export function buildEnemy(enemy: EnemyInput, defaultCritDmg: number, boss = enemy.boss ?? false, index = 0, tickS = 0.02): { enemy: Combatant; warnings: string[] } {
  const warnings: string[] = [];
  const others = (enemy.traits ?? []).filter((t) => t !== 'short_time_limit');
  if (others.length) warnings.push(`${enemy.name}: traits (${others.join(', ')}) are descriptions only [later].`);
  const casts = (enemy.attacks ?? []).flatMap((a) => ('cast_s' in a && a.cast_s ? [`${a.name} ${a.cast_s}s`] : []));
  if (casts.length) warnings.push(`Assumption — cast times of ${enemy.name}'s weapons: ${casts.join(', ')} (worked out from raid recordings).`);
  const hp = parseAbbrev(enemy.hp);
  const prefix = index > 0 ? `enemy${index + 1}` : 'enemy';
  const items: CombatItem[] = (enemy.attacks ?? []).map((a, i) => ({
    id: `${prefix}:${i + 1}`,
    itemId: `enemy_attack_${i + 1}`,
    name: a.name ?? `${enemy.name} attack${(enemy.attacks ?? []).length > 1 ? ` ${i + 1}` : ''}`,
    side: 'enemy',
    kind: 'enemy_attack',
    tags: ['weapon'],
    damage: { base: parseAbbrev(a.damage), typePct: 0, ...(a.pct_max_hp ? { pctOfFoeMaxHp: a.pct_max_hp } : {}) },
    baseCooldown: a.cooldown ?? null,
    ...('cast_s' in a && a.cast_s ? { castTicks: Math.round(a.cast_s / tickS) } : {}),
    ...('schedule' in a && a.schedule ? { schedule: { hits: [...a.schedule].sort((x, y) => x.at_s - y.at_s), clock: 0, next: 0 } } : {}),
    staticHastePct: 0,
    accuracy: a.accuracy,
    critChancePct: a.crit_chance ?? 0,
    critDamagePct: defaultCritDmg,
    hits: a.hits ?? 1,
    maxAttacks: null,
    alwaysHit: false,
    // "On Hit: inflict …" typed in on the attack.
    effects: (a.on_hit ?? []).map((st, index) => ({
      index,
      effect: ItemEffectSchema.parse({
        text: `On Hit: ${st.self ? 'Gain' : 'Inflict'} ${st.stacks} ${st.status}${st.duration_s ? ` for ${st.duration_s}s` : ''}.`,
        trigger: 'on_hit',
        action: 'apply_status',
        // Inflicted on me, or gained by the enemy itself.
        target: st.self ? 'player' : 'enemy',
        status: st.status,
        stacks: st.stacks,
        ...(st.duration_s ? { duration_s: st.duration_s } : {}),
      }),
    })),
    effectValues: {},
    dotTargets: [],
    skill: a.powerful_attack
      ? {
          damage: { base: parseAbbrev(a.powerful_attack.damage), typePct: 0, ...(a.powerful_attack.pct_max_hp ? { pctOfFoeMaxHp: a.powerful_attack.pct_max_hp } : {}) },
          hits: a.powerful_attack.hits,
          takesTurn: a.powerful_attack.takes_turn,
          intervalTicks: null,
          gauge: true,
          castTicks: 'cast_s' in a && a.cast_s ? Math.round(a.cast_s / tickS) : 0,
          spacingTicks: null,
          accuracy: a.accuracy,
          critChancePct: a.crit_chance ?? 0,
          alwaysHit: false,
          extraHitsStatus: null,
          bonusHits: 0,
          ticks: 0,
          gaugePct: 0,
          activations: 0,
        }
      : null,
    inflictMultiplier: {},
    temporary: false,
    origin: null,
    progress: 0,
    attacks: 0,
    dynamic: zeroDynamic(),
    sealedUntil: 0,
  }));
  const weaponIds = new Map((enemy.attacks ?? []).map((a, i) => [a.name, items[i]!.id]));
  (enemy.tools ?? []).forEach((tool, i) =>
    items.push({
      id: `${prefix}:tool${i + 1}`,
      itemId: `enemy_tool_${i + 1}`,
      name: tool.name,
      side: 'enemy',
      kind: 'enemy_attack',
      tags: ['tool'],
      damage: null,
      baseCooldown: null,
      staticHastePct: 0,
      accuracy: null,
      critChancePct: 0,
      critDamagePct: defaultCritDmg,
      hits: 1,
      maxAttacks: null,
      alwaysHit: false,
      effects: tool.effects.map((effect, index) => ({ effect, index })),
      effectValues: {},
      dotTargets: tool.dots.map((name) => weaponIds.get(name)!),
      skill: null,
      inflictMultiplier: {},
      temporary: false,
      origin: null,
      progress: 0,
      attacks: 0,
      dynamic: zeroDynamic(),
      sealedUntil: 0,
    }),
  );
  return {
    enemy: {
      side: 'enemy',
      name: enemy.name,
      maxHp: hp,
      hp,
      block: parseAbbrev(enemy.block ?? 0),
      atk: parseAbbrev(enemy.atk ?? 0),
      stats: { crit_dmg: defaultCritDmg },
      combatStats: { ...(enemy.resistances ?? {}), ...(enemy.vulnerabilities ?? {}), dmg_reduction: enemy.damage_reduction ?? 0 },
      timedStats: [],
      immunities: new Set(enemy.immunities ?? []),
      boss,
      statuses: new Map(),
      items,
      berserkEnabled: false,
      berserkStacks: 0,
      conditionalStats: [],
      atkPct: 0,
    },
    warnings,
  };
}
