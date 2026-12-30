/** Prices and stock of the shop (config `shop`), for the realism score of arena builds (arena/shop-run.ts). */
import type { GameData, Item } from './loader';

type Class = Item['class_restriction'][number];

export const shopOf = (data: GameData) => {
  const s = data.config?.shop;
  if (!s) throw new Error('config.yaml has no shop settings.');
  return s;
};

/** What the shop gives for an item. */
export function sellPrice(data: GameData, id: string): number {
  const s = shopOf(data);
  return s.sells_for[id] ?? Math.ceil(((data.items.get(id)?.value ?? 0) * s.sell_pct) / 100);
}

/** Everything this hero's shop can show, by slot kind. */
export function shopPool(data: GameData, heroClass: Class, hero?: string): { base: Map<string, Item[]>; merged: Map<string, Item[]> } {
  const base = new Map<string, Item[]>();
  const merged = new Map<string, Item[]>();
  for (const i of data.items.values()) {
    if (i.kind !== 'item' || i.enemy_item || i.value_unknown || i.special_shop || i.skin_exclusive) continue;
    if (i.class_restriction.length && !i.class_restriction.includes(heroClass)) continue;
    if (i.hero_exclusive && i.hero_exclusive !== hero) continue;
    const to = i.components.length ? merged : base;
    to.set(i.rarity, [...(to.get(i.rarity) ?? []), i]);
  }
  return { base, merged };
}
