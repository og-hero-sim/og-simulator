/**
 * Changes to an opponent's build made on the Battle page. Each takes the build and returns the changed one, so the
 * same change can go to the opponent and to a bag arrangement being tried out on it.
 */
import { footprintOf } from '../../engine/bag';
import { solidLayout } from '../../engine/combat/setup';
import type { GameData } from '../../engine/loader';
import { buildLoadout, nextGearDef } from '../../engine/loadout';
import type { EnemyBuild, Profile } from '../../engine/model';
import { withHeroSkins, withPetStars } from '../../engine/layoutSetup';
import { gearLanding, missingGear } from './bagEdit';
import { reclassMask } from './bagSizes';
import { type UiLayout, addPlacement, addStored, removePlacement, removeStored, withIds } from './layoutOps';

export const bagOf = (b: EnemyBuild): UiLayout => withIds({ placements: b.placements, bag: b.bag, enhanced_cells: b.enhanced_cells, storage: b.storage });

const withBag = (b: EnemyBuild, l: UiLayout): EnemyBuild => ({
  ...b,
  placements: l.placements,
  ...(l.bag ? { bag: l.bag } : {}),
  ...(l.enhanced_cells ? { enhanced_cells: l.enhanced_cells } : {}),
  storage: l.storage?.length ? l.storage : undefined,
});

/** An edit of its profile (stars, blessings, gear, pets …). Pet stars and skins stay with that pet and hero when they're swapped out and back. */
export function editProfile(b: EnemyBuild, fn: (p: Profile) => void): EnemyBuild {
  const p = structuredClone(b.profile);
  // A copy of a build whose hero I don't own: the hero joins at 0★ with the first edit, so it can have blessings and links.
  if (p.active_hero && !p.heroes.some((h) => h.id === p.active_hero)) p.heroes.push({ id: p.active_hero, stars: 0, links: [], skin: null });
  fn(p);
  return { ...b, profile: withHeroSkins(withPetStars(p)) };
}

/** Puts a gear piece in its bag: where the old piece was, else the nearest free spot, else its storage. */
function placeGear(data: GameData, b: EnemyBuild, item: string, old?: { id: string; x: number; y: number; rotation: 0 | 90 | 180 | 270 }): EnemyBuild {
  const l = bagOf(b);
  const lo = buildLoadout(data, b.profile, l);
  const def = nextGearDef(lo, item);
  const fp = def ? footprintOf(def) : null;
  if (!fp) return b;
  const at = gearLanding(solidLayout(data, lo.layout), fp, old);
  const rest = old ? removePlacement(l, old.id) : l;
  return withBag(b, at ? addPlacement(rest, { item, ...at, supply: false }).layout : addStored(rest, item, 1, 1).layout);
}

/** A piece picked for a gear slot: `from` leaves the bag, `to` goes in (null: nothing to take out / put in). */
export function swapGear(data: GameData, b: EnemyBuild, from: string | null, to: string | null): EnemyBuild {
  const old = from ? bagOf(b).placements.find((x) => x.item === from) : undefined;
  if (to) return placeGear(data, b, to, old && { id: old.id, x: old.x, y: old.y, rotation: old.rotation ?? 0 });
  return old ? withBag(b, removePlacement(bagOf(b), old.id)) : b;
}

/** Equipped gear that isn't in its bag, so it doesn't fight (in its storage or nowhere). */
export const gearOutside = (data: GameData, b: EnemyBuild): string[] => missingGear(buildLoadout(data, b.profile, bagOf(b)));

/** Every equipped piece that isn't in the bag goes in, where there's room. */
export function placeAllGear(data: GameData, b: EnemyBuild): EnemyBuild {
  return gearOutside(data, b).reduce((cur, item) => {
    const stored = cur.storage?.length ? bagOf(cur).storage!.find((s) => s.item === item) : undefined;
    return placeGear(data, stored ? withBag(cur, removeStored(bagOf(cur), stored.id)) : cur, item);
  }, b);
}

/** Another hero (one it doesn't own yet joins at 0★): with that hero's own skins, and its class's bag of the same size. */
export function pickHero(data: GameData, b: EnemyBuild, id: string): EnemyBuild {
  const mask = reclassMask(data, b.bag?.mask, b.profile.active_hero, id);
  const next = editProfile(b, (p) => {
    if (!p.heroes.some((h) => h.id === id)) p.heroes.push({ id, stars: 0, links: [], skin: null });
    p.active_hero = id;
    const worn = p.heroes.find((h) => h.id === id)!.equipped_skins;
    if (worn) p.equipped_skins = [...worn];
  });
  return mask ? { ...next, bag: { ...next.bag, mask } } : next;
}
