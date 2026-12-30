/** Enhanced slots of the bag (Venom's Poison Coating, Cecilia's Instant Casting): which skill a build has for them, how many, and which ones are best. */
import { isUsable } from './bag';
import type { GameData } from './loader';
import { activeLinks, buildLoadout } from './loadout';
import type { LayoutData, Profile } from './model';

export type Slot = NonNullable<LayoutData['enhanced_cells']>[number];

export interface Enhancer {
  /** The skill's name (Instant Casting, Poison Coating). */
  skill: string;
  count: number;
  color: string;
  label: string;
}

/**
 * Marks or unmarks an enhanced slot. A skill enhances only so many (Cecilia's Instant Casting 1, Venom's Poison Coating
 * 2 and more with its blessing): at that many, a new mark is refused and the same list comes back.
 */
export function toggleEnhancedCell(cells: { x: number; y: number }[], x: number, y: number, max: number): { x: number; y: number }[] {
  if (cells.some((c) => c.x === x && c.y === y)) return cells.filter((c) => c.x !== x || c.y !== y);
  return cells.length >= max ? cells : [...cells, { x, y }];
}

/** The skill of this hero (its own or a linked one; either hero's in a double-up build, the main hero's first) that enhances bag slots, if any. */
export function enhancerOf(data: GameData, profile: Profile, heroId: string | null | undefined | readonly (string | null | undefined)[], linksOverride?: readonly string[]): Enhancer | null {
  if (Array.isArray(heroId)) {
    const [main, second] = heroId as (string | null | undefined)[];
    const hero = main ? (data.heroes.get(main) ?? null) : null;
    const partner = second && second !== main ? (data.heroes.get(second) ?? null) : null;
    // A double-up build: each hero only has its one link slot (activeLinks).
    const lo = { hero, partner, heroId: main ?? null, partnerId: partner ? second! : null, profile, data };
    for (const id of [main, partner ? second : null]) {
      if (!id) continue;
      const e = enhancerOf(data, profile, id, partner ? activeLinks(lo, id) : undefined);
      if (e) return e;
    }
    return null;
  }
  const hero = typeof heroId === 'string' ? data.heroes.get(heroId) : undefined;
  if (!hero) return null;
  const links = linksOverride ?? profile.heroes.find((h) => h.id === hero.id)?.links ?? [];
  const blessings = profile.heroes.find((h) => h.id === hero.id)?.blessings?.equipped ?? [];
  for (const id of [...hero.skills.map((s) => s.id), ...links]) {
    const skill = data.skills.get(id);
    const e = skill && data.heroes.get(skill.hero)?.skill_effects[id]?.enhanced_slots;
    if (!e) continue;
    // Blessings that add slots to this skill (Venom's Poison Coating: +1 / +2).
    const extra = blessings.filter((b) => data.blessings.get(b.id)?.buffs_skill === id && data.blessings.get(b.id)?.adds_enhanced_slots).reduce((a, b) => a + b.value, 0);
    return { skill: skill.name, ...e, count: e.count + extra };
  }
  return null;
}

/** Why these marks can't be: more than the skill enhances, one twice, or one outside the bag. */
export function slotIssue(data: GameData, profile: Profile, layout: LayoutData): string | null {
  const cells = layout.enhanced_cells ?? [];
  if (!cells.length) return null;
  const e = enhancerOf(data, profile, layout.hero);
  if (!e) return 'This hero has no skill that enhances slots.';
  if (cells.length > e.count) return `${e.skill} enhances ${e.count} slot${e.count === 1 ? '' : 's'}, not ${cells.length}.`;
  const { bag } = buildLoadout(data, profile, { ...layout, placements: [] });
  if (new Set(cells.map((c) => `${c.x},${c.y}`)).size < cells.length || !cells.every((c) => isUsable(bag, c.x, c.y))) return `A ${e.skill} slot is outside the bag.`;
  return null;
}

/**
 * The best slots for a layout, found by trying: one after another, on each item. Yields the choices of a round, takes back
 * how good each is (whoever runs it decides on what fights), and returns the slots.
 */
export function* bestSlots(data: GameData, profile: Profile, layout: LayoutData): Generator<Slot[][], Slot[], number[]> {
  const count = enhancerOf(data, profile, layout.hero)?.count ?? 0;
  const lo = buildLoadout(data, profile, layout);
  // Which of its cells doesn't matter, so one per item.
  const spots = [...lo.layout.items.values()].flatMap((it): Slot[] => (it.cells[0] ? [{ x: it.cells[0].x, y: it.cells[0].y }] : []));
  let chosen: Slot[] = [];
  while (chosen.length < count) {
    const round = spots.filter((s) => !chosen.includes(s)).map((s) => [...chosen, s]);
    if (!round.length) break;
    const got = yield round;
    chosen = round[got.indexOf(Math.max(...got))]!;
  }
  return chosen;
}
