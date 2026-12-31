/**
 * One-click fixes for the build's checks (tester's Discord suggestion, user 2026-12-14: "an auto solving button;
 * if there's more than one option that could happen, let the user decide"). Each check gets the fixes that make
 * sense for it: none, one (Fix all applies it), or several (the player picks one on the check).
 *
 * A fix changes the bag (`layout`) and / or the profile (`profile`, mutating like the Build tab's updates). Bag
 * fixes take the bag as it is when they run and look for room again, so several fixes in a row don't put two
 * items in the same free spot.
 */
import { type Footprint, type Layout, type Rotation, findNearestFit } from '../../engine/bag';
import type { Loadout, LoadoutIssue } from '../../engine/loadout';
import type { Profile } from '../../engine/model';
import { gearLanding } from './bagEdit';
import { type UiLayout, addPlacement, addStored, removePlacement, removeStored, toStorage, updatePlacement, updateStored } from './layoutOps';

export interface IssueFix {
  /** Button text ("Move to storage"). */
  label: string;
  layout?: (l: UiLayout) => UiLayout;
  profile?: (p: Profile) => void;
}

export interface FixContext {
  loadout: Loadout;
  /** The bag laid out again (for fixes that look for room after earlier fixes). */
  rebuild: (l: UiLayout) => Layout;
  /** An item's or gear piece's cells as it would be placed now (gear at its equipped rarity). */
  footprint: (itemId: string) => Footprint | null;
  /** Items some hero of this build's class can bring as starting equipment. */
  supplyIds: ReadonlySet<string>;
}

/** The free spot nearest to where an item is now, trying its own turn first, then the others. */
function freeSpot(lay: Layout, fp: Footprint, id: string, at: { x: number; y: number; rotation: Rotation }): { x: number; y: number; rotation: Rotation } | null {
  for (const rotation of [at.rotation, ...([0, 90, 180, 270] as const).filter((r) => r !== at.rotation)]) {
    const spot = findNearestFit(lay, fp, rotation, at, id);
    if (spot) return { ...spot, rotation };
  }
  return null;
}

/** Bag fixes for a placed item: to the nearest free spot (when there is one), or to the storage box. */
function moveFixes(ctx: FixContext, id: string): IssueFix[] {
  const p = ctx.loadout.layout.items.get(id)?.placement;
  if (!p) return [];
  const fp = ctx.footprint(p.itemId);
  const out: IssueFix[] = [];
  if (fp && freeSpot(ctx.loadout.layout, fp, id, p)) {
    out.push({
      label: 'Move to a free spot',
      layout: (l) => {
        const now = l.placements.find((x) => x.id === id);
        if (!now) return l;
        const spot = freeSpot(ctx.rebuild(l), fp, id, { x: now.x, y: now.y, rotation: now.rotation ?? 0 });
        return spot ? updatePlacement(l, id, spot) : toStorage(l, id, 1, 1);
      },
    });
  }
  out.push({ label: 'Move to storage', layout: (l) => (l.placements.some((x) => x.id === id) ? toStorage(l, id, 1, 1) : l) });
  return out;
}

const remove = (ids: readonly string[], label = 'Remove'): IssueFix => ({
  label,
  layout: (l) => ids.reduce((acc, id) => (acc.placements.some((x) => x.id === id) ? removePlacement(acc, id) : acc.storage?.some((x) => x.id === id) ? removeStored(acc, id) : acc), l),
});
const setSupply = (ids: readonly string[], supply: boolean, label: string): IssueFix => ({
  label,
  layout: (l) => ids.reduce((acc, id) => (acc.placements.some((x) => x.id === id) ? updatePlacement(acc, id, { supply }) : acc.storage?.some((x) => x.id === id) ? updateStored(acc, id, { supply }) : acc), l),
});
const unequipSkin = (skin: string): IssueFix => ({ label: 'Unequip the skin', profile: (p) => void (p.equipped_skins = (p.equipped_skins ?? []).filter((s) => s !== skin)) });

/** The fixes for one check, in the order they're offered (none: it needs the player, e.g. too much starting equipment). */
export function fixesFor(issue: LoadoutIssue, ctx: FixContext): IssueFix[] {
  const { loadout } = ctx;
  const ids = issue.instanceIds ?? [];
  const entry = ids[0] ? loadout.entries.get(ids[0]) : undefined;
  switch (issue.code) {
    // Bag placement: the item that's in the way (the last one listed for an overlap) moves.
    case 'overlap':
    case 'out_of_bounds':
    case 'masked_cell': {
      const id = ids[ids.length - 1];
      return id ? moveFixes(ctx, id) : [];
    }
    // A skill link that can't be there, or one more than the hero's stars allow (Discord suggestion, 2026-12-30).
    case 'link_slots':
    case 'link_duplicate':
    case 'link_own_skill':
    case 'link_class':
    case 'link_unavailable':
    case 'link_locked': {
      const { ref: hero, link } = issue;
      const links = (p: Profile) => p.heroes.find((h) => h.id === hero);
      const owned = links(loadout.profile);
      if (!owned) return [];
      if (issue.code !== 'link_slots')
        return [{ label: 'Remove the link', profile: (p) => { const h = links(p); const at = h ? h.links.lastIndexOf(link!) : -1; if (at >= 0) h!.links.splice(at, 1); } }];
      const stars = loadout.data.config!.heroes.skill_link_stars;
      const room = (n: number) => stars.filter((s) => s <= n).length;
      const over = owned.links.length - room(owned.stars);
      return [{ label: over === 1 ? 'Remove the last link' : `Remove the last ${over} links`, profile: (p) => { const h = links(p); if (h) h.links.splice(room(h.stars)); } }];
    }
    case 'gear_not_placed': {
      const gear = issue.ref;
      const fp = gear ? ctx.footprint(gear) : null;
      if (!gear || !fp) return [];
      return [
        {
          label: 'Place it',
          layout: (l) => {
            const at = gearLanding(ctx.rebuild(l), fp);
            return at ? addPlacement(l, { item: gear, x: at.x, y: at.y, rotation: at.rotation, supply: false }).layout : addStored(l, gear, 1, 1).layout;
          },
        },
      ];
    }
    // More copies in the bag than picked in the Gear box: the extra ones go.
    case 'gear_not_equipped': {
      const gid = entry?.def.id;
      const n = [loadout.profile.gear.weapon, loadout.profile.gear.shield, ...loadout.profile.gear.rings, ...loadout.profile.gear.gloves].filter((r) => r?.id === gid).length;
      return [remove(ids.slice(n), ids.length - n === 1 ? 'Remove the extra one' : 'Remove the extra ones')];
    }
    case 'hero_exclusive_shop':
    case 'class_restriction': {
      if (!entry || entry.supply) return [remove(ids)];
      const canBring = ctx.supplyIds.has(entry.def.id) && ![...loadout.entries.values()].some((x) => x.supply && x.def.id === entry.def.id);
      return canBring ? [setSupply(ids, true, 'Move to starting equipment'), remove(ids)] : [remove(ids)];
    }
    case 'supply_locked':
      return [setSupply(ids, false, 'Buy it in the shop instead'), remove(ids)];
    case 'supply_pet_spawn':
    case 'supply_gear':
      return [setSupply(ids, false, issue.code === 'supply_gear' ? 'Make it normal gear' : 'Make it a normal item')];
    // One of each as starting equipment: the rest are bought in the shop, or removed.
    case 'supply_duplicate':
      return [setSupply(ids.slice(1), false, 'Buy the extras in the shop'), remove(ids.slice(1), 'Remove the extras')];
    case 'skin_not_owned':
    case 'skin_unavailable':
    case 'skin_no_hero':
      return issue.ref ? [unequipSkin(issue.ref)] : [];
    case 'skin_quest_not_met':
    case 'skin_quest': {
      const skin = issue.ref;
      if (!skin) return [];
      return [
        issue.code === 'skin_quest'
          ? { label: 'Quest done', profile: (p: Profile) => void (p.skin_quests_done = [...new Set([...(p.skin_quests_done ?? []), skin])]) }
          : { label: 'Count it as on', profile: (p: Profile) => void (p.skin_quests_forced = [...new Set([...(p.skin_quests_forced ?? []), skin])]) },
        unequipSkin(skin),
      ];
    }
    case 'pet_duplicate': {
      const pet = issue.ref;
      if (!pet) return [];
      return [
        {
          label: 'Remove the copy',
          profile: (p) => {
            const first = p.pets.findIndex((x) => x.id === pet);
            p.pets = p.pets.filter((x, i) => x.id !== pet || i === first);
          },
        },
      ];
    }
    default:
      return [];
  }
}

/** Fix all: every check with exactly one fix gets it; checks with several are left for the player to pick. */
export function fixAll(issues: readonly LoadoutIssue[], ctx: FixContext): { layout: ((l: UiLayout) => UiLayout) | null; profile: ((p: Profile) => void) | null; applied: number; choices: number } {
  const picked = issues.map((i) => fixesFor(i, ctx));
  const single = picked.filter((f) => f.length === 1).map((f) => f[0]!);
  const lays = single.flatMap((f) => (f.layout ? [f.layout] : []));
  const profs = single.flatMap((f) => (f.profile ? [f.profile] : []));
  return {
    layout: lays.length ? (l) => lays.reduce((acc, fn) => fn(acc), l) : null,
    profile: profs.length ? (p) => profs.forEach((fn) => fn(p)) : null,
    applied: single.length,
    choices: picked.filter((f) => f.length > 1).length,
  };
}

/** Where a check's problem is: the phone's step, the box on the page, and the bag item when it's about one. */
export interface IssuePlace {
  step: 'profile' | 'hero' | 'gear' | 'pets' | 'skins' | 'items';
  /** The box's id (Panel). */
  box: string;
  item?: string;
}

/** Discord suggestion, 2026-12-30: a button on every check that takes you to what it's about. */
export function placeOfIssue(issue: LoadoutIssue): IssuePlace {
  const c = issue.code;
  if (c === 'hero_not_owned') return { step: 'profile', box: 'profile.heroes' };
  if (c === 'skin_not_owned') return { step: 'profile', box: 'profile.skins' };
  if (issue.instanceIds?.[0]) return { step: 'items', box: 'battle.bag', item: issue.instanceIds[0] };
  if (/^(link_|dual_link)/.test(c)) return { step: 'skins', box: 'battle.links' };
  if (/^skin_/.test(c)) return { step: 'skins', box: 'battle.skins' };
  if (/^pet_/.test(c)) return { step: 'pets', box: 'battle.pets' };
  if (/^gear_/.test(c)) return { step: 'gear', box: 'battle.gear' };
  if (/^(blessing_|dual_|no_hero|unknown_hero)/.test(c)) return { step: 'hero', box: 'battle.hero' };
  return { step: 'items', box: 'battle.bag' };
}
