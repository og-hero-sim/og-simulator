/** The items pets and skins put in the bag (SPEC §4.5): how many, where they go, and the build with or without them. */
import { type Cell, type Layout, buildLayout, findFirstFit, footprintOf, isUsable, placeFootprint } from '../bag';
import type { GameData, Pet } from '../loader';
import { type Loadout, buildLoadout, shapesOf } from '../loadout';
import type { LayoutData } from '../model';
import { activeSkins } from './skillSources';

/** What a pet's star makes its spawns inflict more of; with `by`, only these items do. */
export interface InflictFactor {
  status: string;
  factor: number;
  by?: string[];
}

interface SpawnResult {
  loadout: Loadout;
  /** Instance id → status factors for what it inflicts. */
  multipliers: Map<string, InflictFactor[]>;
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
  const multipliers = new Map<string, InflictFactor[]>();
  const cooldownDeltas = new Map<string, number>();
  const deltas: { items: Set<string>; seconds: number }[] = [];
  const factors: { items: Set<string>; factor: InflictFactor }[] = [];
  for (const p of profile.pets) {
    const pet = data.pets.get(p.id);
    // Switched off, its hatched spiders from earlier rounds are still there, with its star bonuses.
    if (!pet || pet.ignored || (!p.active && !p.kept)) continue;
    const items = new Set(pet.spawns.flatMap((s) => (s.stays_as ? [s.item, s.stays_as] : [s.item])));
    for (const m of pet.spawn_inflict_multiplier) if (p.stars >= m.stars) factors.push({ items, factor: m });
    for (const d of pet.spawn_cooldown_delta) if (p.stars >= d.stars) deltas.push({ items, seconds: d.seconds });
  }
  const want = wantedSpawns(loadout);
  if (want.size === 0) return { loadout, multipliers, cooldownDeltas, warnings };

  const placements = [...loadout.layoutData.placements];
  const defs = shapesOf(data, [...placements.map((p) => p.item), ...want.keys()]);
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
    const own = factors.filter((f) => f.items.has(e.def.id)).map((f) => f.factor);
    if (own.length) multipliers.set(e.instanceId, own);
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
  const defs = shapesOf(data, [...placements.map((p) => p.item), ...want.keys()]);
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
