/** The class bag sizes (config bag.sizes: "x26", "x32", "x38") as bag masks, and the enhanced-slot skill a build's hero has. */
import type { GameData } from '../../engine/loader';
import type { Profile } from '../../engine/model';
import { activeLinks } from '../../engine/loadout';

export interface BagSize {
  /** "Full", "x26" … as the user calls them. */
  name: string;
  /** Row-major, 8 wide (null = the full bag, no mask). */
  mask: number[] | null;
}

/** A size's rows (`#` = cell) as an 8-wide mask; narrower rows are centred. */
export function sizeMask(rows: readonly string[], width = 8): number[] {
  const w = Math.max(...rows.map((r) => r.length));
  const left = Math.floor((width - Math.min(width, w)) / 2);
  return rows.flatMap((r) => Array.from({ length: width }, (_, x) => (r[x - left] === '#' ? 1 : 0)));
}

/**
 * The full bag, then the class's sizes. A double-up build passes both classes: each class's sizes are offered,
 * named with their class (user, 2026-12-12: choose the bag size as normal).
 */
export function bagSizesFor(data: GameData, cls: string | null | undefined, cls2?: string | null): BagSize[] {
  const of = (c: string | null | undefined) => Object.entries(c ? (data.config?.bag.sizes[c as 'warrior'] ?? {}) : {});
  // Always biggest first (user, 2026-12-13): Full, then x38, x32, x26 …
  const cells = (b: BagSize) => (b.mask ? b.mask.reduce((a, v) => a + v, 0) : Infinity);
  const desc = (list: BagSize[]) => list.sort((a, b) => cells(b) - cells(a));
  if (!cls2 || cls2 === cls) return desc([{ name: 'Full', mask: null }, ...of(cls).map(([name, rows]) => ({ name, mask: sizeMask(rows) }))]);
  return desc([{ name: 'Full', mask: null }, ...[cls, cls2].flatMap((c) => of(c).map(([name, rows]) => ({ name: `${name} ${c}`, mask: sizeMask(rows) })))]);
}

/** Which of these sizes a bag mask is (null = none: cells edited by hand). */
export function sizeOf(mask: readonly number[] | undefined, sizes: readonly BagSize[]): string | null {
  const full = !mask || (mask.length === 48 && mask.every((v) => v));
  if (full) return 'Full';
  return sizes.find((s) => s.mask && s.mask.length === mask!.length && s.mask.every((v, i) => !!v === !!mask![i]))?.name ?? null;
}

/** A class bag (x26, x32, x38) as the same size of another hero's class; null when the bag stays as it is. */
export function reclassMask(data: GameData, mask: readonly number[] | undefined, fromHero: string | null | undefined, toHero: string | null | undefined): number[] | null {
  const from = fromHero ? data.heroes.get(fromHero)?.class : undefined;
  const to = toHero ? data.heroes.get(toHero)?.class : undefined;
  if (!from || !to || from === to) return null;
  const name = sizeOf(mask, bagSizesFor(data, from));
  if (!name || name === 'Full') return null;
  return bagSizesFor(data, to).find((s) => s.name === name)?.mask ?? null;
}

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
