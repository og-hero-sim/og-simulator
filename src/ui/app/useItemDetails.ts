/** An item's numbers for the Item box: a bag item with its neighbours, a stored item or a list row on its own. */
import { type ComponentProps, useMemo } from 'react';
import { gearStats } from '../../engine/accountStats';
import { artifactMainStat, artifactStars, artifactStarsOf } from '../../engine/artifacts';
import { buildSynergyReport } from '../../engine/effects/synergy';
import type { GameData } from '../../engine/loader';
import { type Loadout, buildLoadout } from '../../engine/loadout';
import type { Artifact } from '../../engine/model';
import { aggregateStats } from '../../engine/stats';
import type { ArtifactInfo, ItemDrawer } from '../components/ItemDrawer';
import { itemLook, itemWorth } from '../state/worth';
import type { Loadouts } from './useLoadouts';

/** The returned function gives what the Item box shows for a key (null: nothing). */
export function useItemDetails(data: GameData | null, { editingEnemy, playerLoadout, ownLoadout, bagProfile, bagLayout, loadout, stats, synergy, startStats }: Loadouts) {
  /** An item on its own (in the storage box, or a row of the item list): its numbers without neighbours, cached per item and turn. */
  const statProfile = !editingEnemy && playerLoadout !== ownLoadout ? playerLoadout!.profile : bagProfile;
  const aloneCache = useMemo(() => new Map<string, { loadout: Loadout; stats: ReturnType<typeof aggregateStats>; synergy: ReturnType<typeof buildSynergyReport> }>(), [data, statProfile]);
  const alone = (item: string, rotation: 0 | 90 | 180 | 270, supply: boolean) => {
    const key = `${item}|${rotation}|${supply}`;
    let a = aloneCache.get(key);
    if (!a && data && statProfile) {
      const lo = buildLoadout(data, statProfile, { placements: [{ id: 'preview', item, x: 0, y: 0, rotation, supply }] });
      a = { loadout: lo, stats: aggregateStats(lo), synergy: buildSynergyReport(lo) };
      aloneCache.set(key, a);
    }
    return a;
  };
  /** A weapon's artifact for the Item box (user, 2026-12-12): stars from Profile, main stat, the 0★ and 4★ lines. */
  const artifactOf = (lo: Loadout, key: string): ArtifactInfo | undefined => {
    const def = lo.layout.items.get(key)?.def as { id: string; artifact?: Artifact } | undefined;
    const art = def?.artifact;
    if (!art || !bagProfile) return undefined;
    const cfg = lo.data.config!;
    const own = artifactStarsOf(bagProfile, def.id);
    const stars = own === null ? null : artifactStars(cfg, own);
    return { name: art.name, icon: art.icon, stars, maxStars: cfg.gear.artifact.max_stars, mainStat: art.main_stat.text, mainPct: artifactMainStat(cfg, art, stars ?? 0).amount, abilities: art.ability_text };
  };
  /** What an equipped piece adds to my stats at its rarity and tier. */
  const givesOf = (lo: Loadout, key: string) => {
    const e = lo.entries.get(key);
    const gear = e?.kind === 'gear' ? lo.data.gear.get(e.def.id) : undefined;
    const g = lo.profile.gear;
    const ref = gear && [g.weapon, g.shield, ...g.rings, ...g.gloves].find((r) => r?.id === gear.id && r.rarity === e!.gearRarity);
    return gear && ref ? gearStats(lo.data.config!, gear, ref) : undefined;
  };
  /** What the Item box shows for a key: a bag item with its neighbours, a stored item or a list row on its own. */
  const detailsOf = (key: string | null): ComponentProps<typeof ItemDrawer> | null => {
    if (!key || !loadout) return null;
    const stored = bagLayout.storage?.find((x) => x.id === key);
    const item = key.startsWith('item:') ? key.slice(5) : stored?.item;
    if (item) {
      const a = alone(item, stored?.rotation ?? 0, !!stored?.supply);
      const st = a?.stats.items.get('preview');
      if (!a || !st) return null;
      return {
        s: st,
        syn: a.synergy.get('preview'),
        start: undefined,
        names: (id) => a.stats.items.get(id)?.name ?? id,
        image: (a.loadout.layout.items.get('preview')?.def as { image?: string } | undefined)?.image,
        worth: itemWorth(a.loadout, 'preview'),
        look: itemLook(a.loadout, 'preview'),
        artifact: artifactOf(a.loadout, 'preview'),
        gives: givesOf(a.loadout, 'preview'),
        items: loadout.data.items,
        note: stored ? 'In the storage: its numbers on its own, without neighbours in the bag.' : 'Not in the bag: its numbers on its own.',
      };
    }
    const st = stats?.items.get(key);
    if (!st) return null;
    return {
      s: st,
      syn: synergy.get(key),
      start: startStats?.get(key),
      names: (id) => stats!.items.get(id)?.name ?? id,
      image: (loadout.layout.items.get(key)?.def as { image?: string } | undefined)?.image,
      worth: itemWorth(loadout, key),
      look: itemLook(loadout, key),
      artifact: artifactOf(loadout, key),
      gives: givesOf(loadout, key),
      items: loadout.data.items,
    };
  };
  return detailsOf;
}
