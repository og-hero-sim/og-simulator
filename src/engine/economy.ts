/**
 * Coins in the shop: what a reroll brings in on average with the Mimic, which pays a coin for every item it merges.
 * Prices, odds and what isn't known yet are in config `shop`.
 *
 * It plays the shop with a fixed seed. What's on sale costs what it sells for, so it can be kept for a later merge without
 * losing anything; at full price an item is only bought when that finishes a merge that pays. The result counts coins plus
 * what the items kept would sell for, so nothing is counted twice.
 */
import type { GameData, Item } from './loader';
import { Rng } from './rng';

type Class = Item['class_restriction'][number];

export interface ShopPlan {
  hero?: string;
  heroClass: Class;
  /** Stars of the pet that merges everything (config shop.merge_coins). */
  petStars: number;
  /** Starting equipment it merges with. */
  start?: readonly string[];
  /** % of the other items that are on sale (left out: config shop.other_sale_pct). */
  otherSalePct?: number;
  /** Items it can keep for later. */
  space?: number;
  rerolls?: number;
  seed?: number | string;
}

export interface ShopResult {
  /** Coins gained per reroll, before paying for the reroll. */
  perReroll: number;
  mergesPerReroll: number;
  /** The merges behind it: item id → coins per reroll. */
  from: Record<string, number>;
}

const shopOf = (data: GameData) => {
  const s = data.config?.shop;
  if (!s) throw new Error('config.yaml has no shop settings.');
  return s;
};

/** What the shop gives for an item. */
export function sellPrice(data: GameData, id: string): number {
  const s = shopOf(data);
  return s.sells_for[id] ?? Math.ceil(((data.items.get(id)?.value ?? 0) * s.sell_pct) / 100);
}

/** What an item costs in the shop: a merged one is always on sale, half its value rounded up (owner, 2026-12-29). */
export function shopPrice(data: GameData, id: string): number {
  const i = data.items.get(id);
  if (!i) return 0;
  return i.components.length ? Math.ceil((i.value * shopOf(data).sale_price_pct) / 100) : i.value;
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

/** How often one slot shows each item (0 to 1). */
export function slotChances(data: GameData, heroClass: Class, hero?: string): Map<string, number> {
  const { odds } = shopOf(data);
  const { base, merged } = shopPool(data, heroClass, hero);
  const out = new Map<string, number>();
  for (const [rarity, list] of base) for (const i of list) out.set(i.id, (odds[rarity as 'common'] ?? 0) / 100 / list.length);
  for (const list of merged.values()) for (const i of list) out.set(i.id, odds.merged / 100 / merged.size / list.length);
  return out;
}

export function coinsPerReroll(data: GameData, plan: ShopPlan): ShopResult {
  const cfg = shopOf(data);
  const { base, merged } = shopPool(data, plan.heroClass, plan.hero);
  const sale = plan.otherSalePct ?? cfg.other_sale_pct;
  const space = plan.space ?? 12;
  const rerolls = plan.rerolls ?? 4000;
  const rng = new Rng(plan.seed ?? 1);
  const bonus = plan.petStars >= cfg.merge_always_from_stars ? (cfg.merge_coins.by_stars[Math.min(plan.petStars, cfg.merge_coins.by_stars.length - 1)] ?? 0) : 0;
  const sell = (id: string) => sellPrice(data, id);

  /** Recipes this class can make: what's used up, what only has to be there, and the coins it pays over selling its parts. */
  const all = [...merged.values()].flat();
  const recipes = all.map((i) => {
    const needs = [...i.components, ...(cfg.needs_also[i.id] ?? [])];
    const kept = (c: string) => !!cfg.kept_in_merges[c] && !cfg.kept_in_merges[c].used_up_by.includes(i.id);
    const used = needs.filter((c) => !kept(c));
    return { id: i.id, used, tools: needs.filter(kept), gain: sell(i.id) + bonus - used.reduce((a, c) => a + sell(c), 0) };
  });
  const paying = recipes.filter((r) => r.gain > 0);
  const useful = new Map<string, number>();
  for (const r of paying) for (const c of [...r.used, ...r.tools]) useful.set(c, Math.max(useful.get(c) ?? 0, r.gain));

  const have = new Map<string, number>();
  const put = (id: string, n: number) => void have.set(id, (have.get(id) ?? 0) + n);
  const tools = new Set(plan.start ?? []);
  for (const t of tools) put(t, 1);
  const enough = (r: (typeof recipes)[number], extra?: string) => {
    const need = new Map<string, number>();
    for (const c of [...r.used, ...r.tools]) need.set(c, (need.get(c) ?? 0) + 1);
    // The tools it started with are worth more than one merge: they're never used up.
    return [...need].every(([c, n]) => (have.get(c) ?? 0) + (c === extra ? 1 : 0) - (tools.has(c) && r.used.includes(c) ? 1 : 0) >= n);
  };

  let coins = 0;
  let merges = 0;
  const from: Record<string, number> = {};
  const mergeAll = () => {
    for (;;) {
      const r = paying.filter((x) => enough(x)).sort((a, b) => b.gain - a.gain)[0];
      if (!r) return;
      for (const c of r.used) put(c, -1);
      put(r.id, 1);
      coins += r.gain;
      merges++;
      from[r.id] = (from[r.id] ?? 0) + r.gain;
    }
  };
  const kinds = Object.entries(cfg.odds);
  const total = kinds.reduce((a, [, n]) => a + n, 0);
  const pick = <T,>(xs: readonly T[]) => xs[rng.int(xs.length)]!;
  for (let n = 0; n < rerolls; n++) {
    for (let s = 0; s < cfg.slots; s++) {
      let at = rng.next() * total;
      const kind = kinds.find(([, w]) => (at -= w) < 0)?.[0] ?? 'merged';
      const list = kind === 'merged' ? pick([...merged.values()]) : base.get(kind);
      if (!list?.length) continue;
      const item = pick(list);
      const cheap = kind === 'merged' || rng.next() * 100 < sale;
      const price = cheap ? Math.ceil((item.value * cfg.sale_price_pct) / 100) : item.value;
      const loss = price - sell(item.id);
      // Kept items are held at what they sell for, so buying one costs the difference.
      const now = paying.filter((r) => r.used.includes(item.id) && enough(r, item.id)).reduce((a, r) => Math.max(a, r.gain), -Infinity);
      if (now > loss || (loss <= 0 && useful.has(item.id))) {
        put(item.id, 1);
        coins -= loss;
        mergeAll();
      }
    }
    // Too full: sell what's least useful (at its price, so the count doesn't change).
    let held = [...have].reduce((a, [id, k]) => a + (tools.has(id) ? k - 1 : k), 0);
    for (const [id] of [...have].sort((a, b) => (useful.get(a[0]) ?? 0) - (useful.get(b[0]) ?? 0) || (have.get(b[0]) ?? 0) - (have.get(a[0]) ?? 0))) {
      while (held > space && (have.get(id) ?? 0) > (tools.has(id) ? 1 : 0)) {
        put(id, -1);
        held--;
      }
    }
  }
  return { perReroll: coins / rerolls, mergesPerReroll: merges / rerolls, from: Object.fromEntries(Object.entries(from).map(([k, v]) => [k, v / rerolls]).sort((a, b) => (b[1] as number) - (a[1] as number))) };
}

/** Average of the longest wait among things that turn up `rate` times per reroll, each needed `n` times. */
export function longestWait(needs: readonly { rate: number; n: number }[]): number {
  if (!needs.length) return 0;
  if (needs.some((x) => x.rate <= 0)) return Infinity;
  /** Chance that a thing has turned up n times by t. */
  const there = (rate: number, n: number, t: number) => {
    let term = Math.exp(-rate * t);
    let below = 0;
    for (let k = 0; k < n; k++) {
      below += term;
      term *= (rate * t) / (k + 1);
    }
    return 1 - below;
  };
  const step = Math.max(...needs.map((x) => x.n / x.rate)) / 40;
  let sum = 0;
  for (let i = 0; i < 1200; i++) {
    const left = 1 - needs.reduce((p, x) => p * there(x.rate, x.n, (i + 0.5) * step), 1);
    sum += left * step;
    if (left < 1e-4) break;
  }
  return sum;
}

/** What a number of rerolls costs: the price goes up now and then. */
export function rerollPrice(data: GameData, rerolls: number): number {
  const s = shopOf(data);
  const steps = Math.floor(rerolls / s.reroll_cost_up_every);
  return rerolls * s.reroll_cost + s.reroll_cost_up_every * ((steps * (steps - 1)) / 2) + steps * (rerolls - steps * s.reroll_cost_up_every);
}

type Finder = ReturnType<typeof makeFinder>;
const finders = new WeakMap<GameData, Map<string, Finder>>();

/** How a hero gets each item: whole from the shop, or merged from its parts. */
export function shopFinder(data: GameData, heroClass: Class, hero?: string): Finder {
  if (!finders.has(data)) finders.set(data, new Map());
  const mine = finders.get(data)!;
  const key = `${heroClass} ${hero ?? ''}`;
  if (!mine.has(key)) mine.set(key, makeFinder(data, heroClass, hero));
  return mine.get(key)!;
}

function makeFinder(data: GameData, heroClass: Class, hero?: string) {
  const shop = shopOf(data);
  const chance = slotChances(data, heroClass, hero);
  const kept = shop.kept_in_merges;
  const partsOf = (id: string) => (data.items.get(id)?.components ?? []).filter((c) => !kept[c] || kept[c].used_up_by.includes(id));
  const toolsOf = (id: string) => (data.items.get(id)?.components ?? []).filter((c) => !!kept[c] && !kept[c].used_up_by.includes(id));
  const known = new Map<string, { rate: number; price: number }>();
  /** How often an item turns up per reroll, itself or as its parts, and what it costs that way. */
  const offer = (id: string): { rate: number; price: number } => {
    const old = known.get(id);
    if (old) return old;
    const own = shop.slots * (chance.get(id) ?? 0);
    const price = shopPrice(data, id);
    let out = { rate: own, price };
    const parts = partsOf(id);
    if (parts.length) {
      const count = new Map<string, number>();
      for (const p of parts) count.set(p, (count.get(p) ?? 0) + 1);
      const wait = longestWait([...count].map(([p, n]) => ({ rate: offer(p).rate, n })));
      const made = wait > 0 && Number.isFinite(wait) ? 1 / wait : 0;
      if (own + made > 0) out = { rate: own + made, price: (own * price + made * parts.reduce((a, p) => a + offer(p).price, 0)) / (own + made) };
    }
    known.set(id, out);
    return out;
  };
  return { chance, kept, partsOf, toolsOf, offer };
}

/** Rerolls until all these items have turned up, on average, with nothing to start with. */
export function rerollsFor(data: GameData, heroClass: Class, hero: string, items: readonly string[]): number {
  const { offer } = shopFinder(data, heroClass, hero);
  const count = new Map<string, number>();
  for (const id of items) count.set(id, (count.get(id) ?? 0) + 1);
  return longestWait([...count].map(([id, n]) => ({ rate: offer(id).rate, n })));
}
