/** Putting items in the bag: which ones may go in, where they fit, and how well they're linked there. */
import { footprintOf, isUsable, occupantsAt, orient } from '../bag';
import { buildSynergyReport } from '../effects/synergy';
import type { GameData, Gear, Item } from '../loader';
import { type Loadout, buildClasses, buildHeroes, buildLoadout } from '../loadout';
import type { ItemEffect, LayoutData, PlacementWorth, Profile } from '../model';
import { connectionWorth, connections } from '../placement/table';
import type { Rng } from '../rng';

export type Placement = LayoutData['placements'][number];

/** The layout with these placements, if every item fits (no overlaps, nothing outside open cells). */
export function tryLayout(data: GameData, profile: Profile, base: LayoutData, placements: Placement[]): Loadout | null {
  const lo = buildLoadout(data, profile, { ...base, placements });
  return lo.layout.issues.length === 0 && lo.issues.every((i) => i.level !== 'error') ? lo : null;
}

/** Shop items this hero (either hero in a double-up build) may buy (for replacing / adding). */
export function shopItemsFor(data: GameData, lo: Loadout): Item[] {
  const hero = lo.hero;
  const classes: string[] = buildClasses(lo);
  const exclusiveFor = (data.config?.dual_hero.exclusive_items_in_shop === 'main' ? [hero] : buildHeroes(lo)).map((h) => h?.id);
  return [...data.items.values()].filter(
    (i) =>
      i.kind === 'item' &&
      !i.enemy_item &&
      !i.value_unknown &&
      !i.special_shop &&
      !i.skin_exclusive &&
      !!i.shape &&
      // Something to do in battle (shop-only cards don't help a fight).
      (!!i.stats.damage || i.effects.length > 0) &&
      (i.class_restriction.length === 0 || (!!hero && i.class_restriction.some((c) => classes.includes(c)))) &&
      (!i.hero_exclusive || exclusiveFor.includes(i.hero_exclusive)),
  );
}

const ROT = [0, 90, 180, 270] as const;
type Rot = (typeof ROT)[number];

const shapeKey = (o: { cells: { x: number; y: number }[]; dots: { x: number; y: number }[] }) =>
  `${o.cells.map((c) => `${c.x},${c.y}`).sort().join(';')}|${o.dots.map((c) => `${c.x},${c.y}`).sort().join(';')}`;

/** Rotations that give a different shape (cells and dots): a 1x1 ring or a symmetric item only needs one or two.
 * Kept per definition, not per id: an edited item is a new definition with its own shape. */
const rotationCache = new WeakMap<Item | Gear, Rot[]>();
export function distinctRotations(data: GameData, itemId: string): Rot[] {
  const def = data.items.get(itemId) ?? data.gear.get(itemId);
  const hit = def && rotationCache.get(def);
  if (hit) return hit;
  const fp = def ? footprintOf(def) : null;
  if (!def || !fp) return [...ROT];
  const seen = new Set<string>();
  const out = ROT.filter((r) => {
    const k = shapeKey(orient(fp, r));
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  rotationCache.set(def, out);
  return out;
}

/** The same shape? (rotating a symmetric item, or to a rotation that looks the same, changes nothing) */
export function sameShape(data: GameData, itemId: string, a: Rot, b: Rot): boolean {
  if (a === b) return true;
  const def = data.items.get(itemId) ?? data.gear.get(itemId);
  const fp = def ? footprintOf(def) : null;
  return !!fp && shapeKey(orient(fp, a)) === shapeKey(orient(fp, b));
}

/**
 * How much an item does where it sits: 1 for an attack or an effect that works anywhere, plus 1 for every
 * matching item under its dots for each effect that needs them ("per [dot] Tool", "[dot] Weapon Haste",
 * "On [dot] Spell Activation"). 0 = it does nothing here (Golden Pig with no Tool under its dots).
 */
export function activity(lo: Loadout, id: string, synergy = buildSynergyReport(lo)): number {
  const e = lo.entries.get(id);
  if (!e) return 0;
  const def = e.def as Item;
  let n = def.stats?.damage ? 1 : 0;
  const dots = synergy.get(id)?.dotTargets ?? [];
  const tagsOf = (tid: string) => lo.entries.get(tid)?.def.tags ?? [];
  const match = (f: ItemEffect['filter'] | undefined, tid: string) => {
    const tags = tagsOf(tid);
    return !f || ((!f.tags_any || f.tags_any.some((x) => tags.includes(x))) && (!f.tags_all || f.tags_all.every((x) => tags.includes(x))) && (!f.tags_none || !f.tags_none.some((x) => tags.includes(x))));
  };
  for (const eff of (e.def.effects ?? []) as ItemEffect[]) {
    const dotFilters: (ItemEffect['filter'] | undefined)[] = [];
    if (eff.per_dot) dotFilters.push(eff.per_dot);
    if (eff.uses_dots || eff.target === 'items_under_dots') dotFilters.push(eff.filter);
    if (eff.watch === 'dots' || eff.watch === 'self_and_dots' || (eff.trigger === 'on_weapon_hit' && eff.uses_dots)) dotFilters.push(eff.watch_filter);
    if (dotFilters.length === 0) {
      n += 1;
      continue;
    }
    n += dots.filter((tid) => dotFilters.every((f) => match(f, tid))).length;
  }
  return n;
}

/** Items (not gear) that do nothing where they sit (activity 0), by index in the placements. */
export function idleItems(data: GameData, lo: Loadout, placements: Placement[]): number[] {
  const syn = buildSynergyReport(lo);
  return placements.map((p, k) => [p, k] as const).filter(([p]) => !data.gear.has(p.item) && activity(lo, p.id!, syn) === 0).map(([, k]) => k);
}

/**
 * Make an idle item do something with one or two moves: put it where its dots reach what it needs, or,
 * if one item is in the way of such a spot, move that item somewhere else first. Dot links never drop
 * below `minLinks`. Null if neither works.
 */
export function fixIdle(
  data: GameData,
  profile: Profile,
  base: LayoutData,
  fits: (placements: Placement[]) => Loadout | null,
  placements: Placement[],
  idx: number,
  minLinks: number,
): { placements: Placement[]; lo: Loadout; change: string; reason: string } | null {
  const { width, height } = buildLoadout(data, profile, { ...base, placements: [] }).bag;
  const p = placements[idx]!;
  const name = (q: Placement) => data.items.get(q.item)?.name ?? data.gear.get(q.item)?.name ?? q.item;
  const spots: { x: number; y: number; rotation: Rot }[] = [];
  for (let y = -1; y <= height; y++) for (let x = -1; x <= width; x++) for (const rotation of distinctRotations(data, p.item)) spots.push({ x, y, rotation });
  // One move.
  let one: { placements: Placement[]; lo: Loadout; act: number } | null = null;
  const blocked: { at: (typeof spots)[number]; blocker: number }[] = [];
  for (const at of spots) {
    const next = placements.slice();
    next[idx] = { ...p, ...at };
    const l = fits(next);
    if (l) {
      const a = activity(l, p.id!);
      if (a > (one?.act ?? 0) && totalLinks(l) >= minLinks) one = { placements: next, lo: l, act: a };
      continue;
    }
    // In the way: exactly one other item overlapping it there?
    const raw = buildLoadout(data, profile, { ...base, placements: next });
    const mine = new Set((raw.layout.items.get(p.id!)?.cells ?? []).map((c) => `${c.x},${c.y}`));
    const hits = next.map((q, k) => [q, k] as const).filter(([q, k]) => k !== idx && (raw.layout.items.get(q.id!)?.cells ?? []).some((c) => mine.has(`${c.x},${c.y}`)));
    if (hits.length === 1) blocked.push({ at, blocker: hits[0]![1] });
  }
  if (one) return { placements: one.placements, lo: one.lo, change: `move ${name(p)} to (${one.placements[idx]!.x},${one.placements[idx]!.y})`, reason: `${name(p)} did nothing where it was; here its dots reach what it needs` };
  // Two moves: the spots where it would work once the one item in the way is gone (best 5), then re-place that item.
  const options: { without: Placement[]; blocker: Placement; act: number; at: (typeof spots)[number] }[] = [];
  for (const b of blocked) {
    const next = placements.slice();
    next[idx] = { ...p, ...b.at };
    const without = next.filter((_, k) => k !== b.blocker);
    const l = fits(without);
    if (!l) continue;
    const a = activity(l, p.id!);
    if (a > 0) options.push({ without, blocker: placements[b.blocker]!, act: a, at: b.at });
  }
  options.sort((x, y) => y.act - x.act);
  for (const o of options.slice(0, 5)) {
    let best: { placements: Placement[]; lo: Loadout; links: number } | null = null;
    for (const at of spotsFor(data, o.blocker.item, width, height)) {
      const next = [...o.without, { ...o.blocker, ...at }];
      const l = fits(next);
      if (!l || activity(l, p.id!) === 0) continue;
      const links = totalLinks(l);
      if (links >= minLinks && links > (best?.links ?? -1)) best = { placements: next, lo: l, links };
    }
    if (best) {
      const moved = best.placements.at(-1)!;
      return {
        placements: best.placements,
        lo: best.lo,
        change: `move ${name(o.blocker)} to (${moved.x},${moved.y}) and ${name(p)} to (${o.at.x},${o.at.y})`,
        reason: `${name(p)} did nothing; ${name(o.blocker)} was in the way of a spot where it works`,
      };
    }
  }
  return null;
}

function spotsFor(data: GameData, item: string, width: number, height: number) {
  const out: { x: number; y: number; rotation: Rot }[] = [];
  for (let y = -1; y <= height; y++) for (let x = -1; x <= width; x++) for (const rotation of distinctRotations(data, item)) out.push({ x, y, rotation });
  return out;
}

/** Effects in the layout that reach other items (through dots): the number of links. */
export function totalLinks(lo: Loadout): number {
  let n = 0;
  for (const s of buildSynergyReport(lo).values()) n += s.gives.reduce((a, g) => a + g.targets.length, 0);
  return n;
}

/** How well an item is linked: effects it gives to other items plus effects it receives. */
function links(lo: Loadout, id: string): number {
  const s = buildSynergyReport(lo).get(id);
  return s ? s.gives.reduce((a, g) => a + g.targets.length, 0) + s.receives.length : 0;
}

/** What an item's connections are worth by the placement table: those it gives and those it gets. */
function worthAround(w: PlacementWorth, lo: Loadout, id: string): number {
  return connections(lo, id).reduce((a, c) => a + connectionWorth(w, c.from, c.to), 0);
}

/** Place `placements[idx]` at the fitting spot (any position / rotation) where its connections are worth the most (without a table: where it links with the most items). */
export function bestSpot(rng: Rng, fits: Fits, placements: Placement[], idx: number, width: number, height: number) {
  let best: { placements: Placement[]; lo: Loadout; links: number } | null = null;
  const p = placements[idx]!;
  // Spots off the bag or on another item are ruled out first: building the whole bag to find out is most of the work.
  const { bag, layout } = fits.build(placements);
  const def = layout.items.get(p.id!)?.def;
  const fp = def && footprintOf(def);
  if (!fp) return null;
  const turned = distinctRotations(fits.data, p.item).map((rotation) => ({ rotation, cells: orient(fp, rotation).cells }));
  const open = (x: number, y: number) => isUsable(bag, x, y) && occupantsAt(layout, x, y).every((id) => id === p.id);
  for (let y = -1; y <= height; y++) {
    for (let x = -1; x <= width; x++) {
      for (const { rotation, cells } of turned) {
        if (!cells.every((c) => open(x + c.x, y + c.y))) continue;
        const next = placements.slice();
        next[idx] = { ...p, x, y, rotation };
        const lo = fits(next);
        if (!lo) continue;
        const l = fits.worth ? worthAround(fits.worth, lo, p.id!) + rng.next() * 1e-6 : links(lo, p.id!) + rng.next() * 0.01; // random tie-break
        if (!best || l > best.links) best = { placements: next, lo, links: l };
      }
    }
  }
  return best;
}

/** The loadout for these placements if they're allowed (fit the bag, keep guarded skin quests), else null. */
export type Fits = ((placements: Placement[]) => Loadout | null) & { data: GameData; /** The loadout for them, allowed or not. */ build: (placements: Placement[]) => Loadout; worth?: PlacementWorth };
