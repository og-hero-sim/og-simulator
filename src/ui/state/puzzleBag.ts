/** The puzzles' bags: pets' items are in them to move around, like on the Build page (owner, 2026-12-30: "let me spawn and rearrange my pets in the puzzles"). */
import { isSpawnItem, syncSpawnPlacements } from '../../engine/combat/spawns';
import { enhancerOf } from '../../engine/enhanced';
import type { GameData } from '../../engine/loader';
import { buildLoadout } from '../../engine/loadout';
import type { LayoutData, Profile } from '../../engine/model';
import { type ArenaEntry, type Limits, gearIds, profileOf } from '../../engine/arena/league';
import { type Stored, type UiLayout, withIds } from './layoutOps';

/** The bag with as many of the pets' items as the pets bring; ones another item lies on move to a free spot, or into the storage. */
export const withSpawns = (data: GameData, profile: Profile, layout: LayoutData): UiLayout => withIds(syncSpawnPlacements(buildLoadout(data, profile, layout)) ?? layout);

/** An arena build being made, and what lies in the storage beside it: that costs nothing and isn't part of the build (owner, 2026-12-30). */
export interface Work {
  entry: ArenaEntry;
  stored: Stored[];
}

/** The pets' items as the pets are now, no more enhanced slots than the hero's skill has, and no gear in the storage that isn't worn or is in the bag already. */
export function tidyWork(data: GameData, limits: Limits, { entry, stored }: Work): Work {
  const worn = gearIds(entry.gear);
  const take = (item: string) => {
    const i = worn.indexOf(item);
    if (i >= 0) worn.splice(i, 1);
    return i >= 0;
  };
  for (const p of entry.placements) take(p.item);
  const storage = stored.filter((s) => !data.gear.has(s.item) || take(s.item));
  const l = withSpawns(data, profileOf(data, limits, entry), { hero: entry.hero, placements: entry.placements, ...(storage.length ? { storage } : {}) });
  const count = enhancerOf(data, profileOf(data, limits, entry), entry.hero)?.count ?? 0;
  const { slots = [], ...rest } = entry;
  return { entry: { ...rest, placements: l.placements, ...(slots.length && count ? { slots: slots.slice(0, count) } : {}) }, stored: l.storage ?? [] };
}

/** Whether there's more in it than what the pets bring. */
export const hasOwnItems = (data: GameData, e: Pick<ArenaEntry, 'placements'>): boolean => e.placements.some((p) => !isSpawnItem(data, p.item));
