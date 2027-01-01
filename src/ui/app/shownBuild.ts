/** The build the Build page shows (mine or the enemy's): its bag, its heroes and what those allow. */
import type { GameData } from '../../engine/loader';
import { enhancerOf } from '../../engine/enhanced';
import type { Loadout } from '../../engine/loadout';
import type { LayoutData, Profile } from '../../engine/model';
import type { aggregateStats } from '../../engine/stats';
import { missingGear } from '../state/bagEdit';
import { bagSizesFor, sizeOf } from '../state/bagSizes';
import type { Loadouts } from './useLoadouts';

/** What the page needs, all of it loaded. */
interface Ready {
  data: GameData;
  loadout: Loadout;
  bagProfile: Profile;
  stats: ReturnType<typeof aggregateStats>;
  /** My open build, for its hero. */
  layout: LayoutData;
  loadouts: Loadouts;
}

export function shownBuild({ data, loadout, bagProfile, stats, layout, loadouts: { bagLayout, editingEnemy, enemyName, noPets, modeLayout } }: Ready) {
  const heroId = editingEnemy ? bagProfile.active_hero : (layout.hero ?? null);
  const heroClass = heroId ? (data.heroes.get(heroId)?.class ?? null) : null;
  // A double-up build: the bag is the main hero's class's; items and enhanced slots come from both heroes.
  const partnerId = editingEnemy ? null : (modeLayout.partner_hero ?? null);
  const partnerClass = partnerId ? (data.heroes.get(partnerId)?.class ?? null) : null;
  const itemClasses = heroClass && partnerClass && partnerClass !== heroClass ? `${heroClass}+${partnerClass}` : heroClass;
  const bagSizes = bagSizesFor(data, heroClass, partnerClass);
  const bagSize = sizeOf(bagLayout.bag?.mask, bagSizes);
  /** Stored items that aren't a pet's or skin's: those come back by themselves. */
  const storedOwn = (bagLayout.storage ?? []).filter((x) => !['pet_spawn', 'skin_spawn'].includes(data.items.get(x.item)?.kind ?? '')).length;
  const gearMissing = missingGear(loadout, (bagLayout.storage ?? []).map((s) => s.item));
  const enhancer = enhancerOf(data, bagProfile, [heroId, partnerId]);
  return { data, loadout, bagLayout, bagProfile, stats, editingEnemy, enemyName, noPets, heroId, heroClass, partnerId, partnerClass, itemClasses, bagSizes, bagSize, storedOwn, gearMissing, enhancer };
}
export type ShownBuild = ReturnType<typeof shownBuild>;
