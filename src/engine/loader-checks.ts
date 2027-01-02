/** What a schema can't check: shapes, and whether the entries fit together (ids that exist, skills on the right hero …). */
import { type Cell, FootprintError, parseFootprint, validateShapeDefinition } from './bag';
import type { GameData, Issue } from './loader';
import { deepEqual, refsOf } from './loader-merge';
import { type Category, CATEGORIES } from './loader-read';

// ------------------------------------------------------------------ geometry

/** Normalise geometry to cell lists and run the hard shape checks. */
export function placeable(entity: Record<string, unknown>, id: string, where: string, issues: Issue[]): boolean {
  let shape: Cell[] | null = null;
  let dots: Cell[] = [];
  const toCells = (v: unknown): Cell[] => ((v as [number, number][] | undefined) ?? []).map(([x, y]) => ({ x, y }));
  if (typeof entity.footprint === 'string') {
    try {
      const fp = parseFootprint(entity.footprint);
      shape = fp.cells;
      dots = fp.dots;
    } catch (e) {
      if (!(e instanceof FootprintError)) throw e;
      issues.push({ level: 'error', file: where, entry: id, field: 'footprint', message: e.message });
      return false;
    }
  } else if (Array.isArray(entity.shape)) {
    shape = toCells(entity.shape);
    dots = toCells(entity.dots);
  }
  const errors = validateShapeDefinition({ id, name: entity.name as string, shape, dots });
  if (errors.length > 0) {
    for (const message of errors) issues.push({ level: 'error', file: where, entry: id, field: 'footprint', message });
    return false;
  }
  entity.shape = shape;
  entity.dots = dots;
  return true;
}

// ------------------------------------------------------------------ cross-checks

export function crossCheck(
  data: GameData,
  merged: Record<Category, Map<string, { where: string }>>,
  issues: Issue[],
): void {
  const where = (c: Category, id: string) => merged[c].get(id)?.where;
  const err = (c: Category, id: string, field: string, message: string) =>
    issues.push({ level: 'error', file: where(c, id), entry: id, field, message });
  const warn = (c: Category, id: string, field: string | undefined, message: string) =>
    issues.push({ level: 'warning', file: where(c, id), entry: id, field, message });

  // Reference targets exist.
  for (const category of CATEGORIES) {
    for (const [id, e] of data[category] as Map<string, Record<string, unknown>>) {
      for (const ref of refsOf(category, e)) {
        const target = data[ref.target] as Map<string, unknown>;
        if (!target.has(ref.get())) {
          err(category, id, ref.field, `Unknown ${ref.target} id "${ref.get()}".`);
        }
      }
    }
  }

  // Items and gear share one namespace (both are placed by id in layouts).
  for (const id of data.gear.keys()) {
    if (data.items.has(id)) err('gear', id, 'id', `Same id as item "${id}". Give the gear a different id (e.g. "${id}_gear").`);
  }

  // Skills: global ids, links and blessings point to the right hero's skills.
  for (const [heroId, hero] of data.heroes) {
    for (const s of hero.skills) {
      const prev = data.skills.get(s.id);
      if (prev) err('heroes', heroId, 'skills', `Skill id "${s.id}" is also used by hero "${prev.hero}".`);
      else data.skills.set(s.id, { ...s, hero: heroId });
    }
  }
  for (const [heroId, hero] of data.heroes) {
    hero.skill_links.forEach((l, i) => {
      if (!hero.skills.some((s) => s.id === l.skill)) {
        err('heroes', heroId, `skill_links.${i}.skill`, `"${l.skill}" is not one of ${hero.name}'s skills (${hero.skills.map((s) => s.id).join(', ')}).`);
      }
    });
    hero.exclusive_items.forEach((x, i) => {
      const item = data.items.get(x.item);
      if (item && item.hero_exclusive !== heroId) {
        warn('heroes', heroId, `exclusive_items.${i}`, `Item "${x.item}" is listed as ${hero.name}'s exclusive item but its hero_exclusive is ${item.hero_exclusive ?? 'not set'}.`);
      }
    });
    const cfg = data.config;
    if (cfg) {
      const expected = cfg.heroes.supply_ability_base[hero.rarity];
      if (hero.base_supply_ability !== expected) {
        warn('heroes', heroId, 'base_supply_ability', `${hero.base_supply_ability} doesn't match the ${hero.rarity} base in config (${expected}).`);
      }
      const stars = hero.supplies.map((s) => s.stars).sort((a, b) => a - b);
      const want = [...cfg.heroes.supply_unlock_stars[hero.rarity]].sort((a, b) => a - b);
      if (!deepEqual(stars, want)) {
        warn('heroes', heroId, 'supplies', `Supply unlock stars [${stars.join(', ')}] don't match the ${hero.rarity} pattern [${want.join(', ')}].`);
      }
    }
  }
  for (const [id, item] of data.items) {
    if (item.default_supply && item.kind !== 'item') err('items', id, 'default_supply', `A ${item.kind} can't be starting equipment.`);
    if (item.hero_exclusive) {
      const hero = data.heroes.get(item.hero_exclusive);
      if (hero && !hero.exclusive_items.some((x) => x.item === id)) {
        warn('items', id, 'hero_exclusive', `Not listed among ${hero.name}'s exclusive items.`);
      }
      if (hero && item.class_restriction.length > 0 && !item.class_restriction.includes(hero.class)) {
        err('items', id, 'hero_exclusive', `Exclusive to ${hero.name} (${hero.class}) but restricted to ${item.class_restriction.join(', ')}.`);
      }
    }
  }
  for (const [id, b] of data.blessings) {
    if (b.stat && data.stats.size > 0 && !data.stats.has(b.stat)) err('blessings', id, 'stat', `Unknown stat "${b.stat}" (not in data/stats.yaml).`);
    for (const i of (b.stat && data.stats.get(b.stat)?.item_ids) || []) if (!data.items.has(i)) err('blessings', id, 'stat', `Stat "${b.stat}" boosts an unknown item "${i}".`);
  }
  for (const [id, p] of data.pets) {
    p.spawns.forEach((s, i) => {
      const item = data.items.get(s.item);
      if (!item) err('pets', id, `spawns.${i}.item`, `Unknown item "${s.item}".`);
      else if (item.kind !== 'pet_spawn') warn('pets', id, `spawns.${i}.item`, `"${s.item}" isn't marked as a pet-spawned item.`);
      const stays = s.stays_as ? data.items.get(s.stays_as) : undefined;
      if (s.stays_as && !stays) err('pets', id, `spawns.${i}.stays_as`, `Unknown item "${s.stays_as}".`);
      else if (stays && stays.kind !== 'pet_spawn') warn('pets', id, `spawns.${i}.stays_as`, `"${s.stays_as}" isn't marked as a pet-spawned item.`);
    });
    p.spawn_inflict_multiplier.forEach((m, i) => {
      if (!data.statuses.has(m.status)) err('pets', id, `spawn_inflict_multiplier.${i}.status`, `Unknown status "${m.status}".`);
      for (const item of m.by ?? []) if (!data.items.has(item)) err('pets', id, `spawn_inflict_multiplier.${i}.by`, `Unknown item "${item}".`);
    });
  }
  for (const [id, r] of data.relics) {
    if (data.stats.size > 0 && !data.stats.has(r.stat)) err('relics', id, 'stat', `Unknown stat "${r.stat}" (not in data/stats.yaml).`);
  }
  for (const [id, g] of data.gear) {
    const st = g.artifact?.main_stat.stat;
    if (st && data.stats.size > 0 && !data.stats.has(st)) err('gear', id, 'artifact.main_stat.stat', `Unknown stat "${st}" (not in data/stats.yaml).`);
  }
  for (const [id, s] of data.skins) {
    s.item_mods.forEach((m, i) => {
      const item = data.items.get(m.item);
      if (!item) err('skins', id, `item_mods.${i}.item`, `Unknown item "${m.item}".`);
      else m.mods.forEach((mod, k) => {
        if (mod.match && !item.effects.some((e) => Object.entries(mod.match!).every(([f, v]) => (e as Record<string, unknown>)[f] === v))) err('skins', id, `item_mods.${i}.mods.${k}`, `No ${item.name} effect matches ${JSON.stringify(mod.match)}.`);
      });
    });
    s.spawns.forEach((sp, i) => {
      const item = data.items.get(sp.item);
      if (item && item.kind !== 'skin_spawn') warn('skins', id, `spawns.${i}.item`, `"${sp.item}" isn't marked as a skin-spawned item.`);
    });
  }
  for (const [id, e] of data.enemies) {
    for (const field of ['resistances', 'vulnerabilities'] as const) {
      for (const k of Object.keys(e[field])) {
        if (data.stats.size > 0 && !data.stats.has(k)) err('enemies', id, `${field}.${k}`, `Unknown stat "${k}" (not in data/stats.yaml).`);
      }
    }
  }

  const usedTags = new Set([...data.items.values(), ...data.gear.values()].flatMap((i) => i.tags));
  for (const [id, b] of data.blessings) {
    if (b.buffs_skill) {
      const skill = data.skills.get(b.buffs_skill);
      if (!skill) err('blessings', id, 'buffs_skill', `Unknown skill "${b.buffs_skill}".`);
      else if (skill.hero !== b.hero) err('blessings', id, 'buffs_skill', `Skill "${b.buffs_skill}" belongs to ${skill.hero}, not ${b.hero}.`);
    }
    for (const t of b.target_tags) {
      if (!usedTags.has(t)) warn('blessings', id, 'target_tags', `No item has the tag "${t}".`);
    }
  }
}
