/** The class bag sizes (config bag.sizes: "x26", "x32", "x38") as bag masks. */
import { sizeMask } from '../../engine/bag';
import type { GameData } from '../../engine/loader';

export interface BagSize {
  /** "Full", "x26" … as the user calls them. */
  name: string;
  /** Row-major, 8 wide (null = the full bag, no mask). */
  mask: number[] | null;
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
