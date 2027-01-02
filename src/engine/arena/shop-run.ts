/**
 * How realistic a build is (owner, 2026-12-30: "no fixed coin limits. We need a realisticness score"): a good player goes
 * shopping for it, many times over, from the coins an arena bag starts with until they run out. Everything is in config
 * `shop`: the odds, sales, prices, and what the pet that merges (Mimic) and the one with a shop of its own (Geezer) do at their
 * stars. Those only help when they're among the build's pets.
 *
 * How the player shops:
 * - What the build needs is bought when it shows up, whole or as parts, when there are coins for it (held stock is sold for it).
 * - While merges pay, sale items that can be merged are bought too: they sell for what they cost, so waiting for the other part is free.
 * - The merge pet is kept for a few merges at once while it might not come back; without it nothing is merged for profit.
 * - Items a skin's quest takes are bought, after what the bag needs, when one costs at most twice what it takes off the cheapest way to finish the quest.
 * - Real players make more with the merge pet than this player does: `extra_by_stars` is what's missing.
 * - A skill can add one more item on sale to some of the shops (`extraSalePct`).
 * - The pet with its own shop opens it at the start, and rerolls it while it shows nothing the build needs.
 * The shops are the same for every build of a hero, so two builds are compared on the same luck.
 */
import { sellPrice, shopOf, shopPool } from '../economy';
import type { GameData } from '../loader';
import { Rng } from '../rng';
import type { Sacrifice } from './sacrifice';

interface ShopTrip {
  hero: string;
  /** What the bag should have at the end (gear left out: it's free). */
  items: readonly string[];
  /** The build's pets with their stars. */
  pets: readonly { id: string; stars: number }[];
  /** Starting equipment. */
  start?: readonly string[];
  /** More coins than everyone starts with (skins). */
  coins?: number;
  runs?: number;
  /** What a skin's quest takes. */
  sacrifice?: Sacrifice;
  /** The chance (%) of one more item on sale in every shop (hero skills). */
  extraSalePct?: number;
}

/** How the trips get one of the build's items. */
export interface RouteStep {
  id: string;
  /** 0 to 1: how often it's there in the end. */
  got: number;
  /** In which shop it's there, on average over the trips that get it: 1 is the first one, 0 is before it (starting equipment, a pet's own shop). */
  shop: number;
  /** 0 to 1: how often it's merged from parts instead of bought whole, over the trips that get it. */
  made: number;
}

export interface ShopTripResult {
  /** 0 to 1: how much of the build's value is there when the coins run out, on average. */
  share: number;
  /** 0 to 1: how often all of it is there. */
  done: number;
  /** Rerolls, on average, and coins the merges paid. */
  rerolls: number;
  earned: number;
  /** The share of its value each trip ended with, luckiest first. */
  shares: number[];
  /** One for each of the build's items, in their order. */
  route: RouteStep[];
}

/** An item to get: itself, or all of its parts. */
interface Need {
  id: string;
  value: number;
  have: boolean;
  /** It came together from its parts. */
  made?: boolean;
  parts: Need[];
  /** Tools the merge needs but doesn't use up. */
  tools: string[];
}

interface Recipe {
  id: string;
  used: [string, number][];
  tools: string[];
  /** Coins over selling its parts, before the pet's pay. */
  gain: number;
}

interface Shops {
  /** Per run, per reroll: the slots, as item id and whether it's on sale. */
  regular: { id: string; sale: boolean }[][][];
  /** Per run: the merge pet's and special shop's own draws. */
  special: string[][][];
  luck: number[][];
  /** Per run, per reroll: the one more item a skill can add, and its roll (0 to 100). */
  extra: { id: string; roll: number }[][];
  recipes: Recipe[];
  /** Items worth holding for a merge. */
  useful: Set<string>;
}

export const RUNS = 100;

const cache = new WeakMap<GameData, Map<string, Shops>>();

/** The shops of every trip a hero makes, the same for all builds. */
export function shopsOf(data: GameData, hero: string, runs = RUNS): Shops {
  if (!cache.has(data)) cache.set(data, new Map());
  const mine = cache.get(data)!;
  const key = `${hero}|${runs}`;
  const old = mine.get(key);
  if (old) return old;
  const cfg = shopOf(data);
  const { base, merged } = shopPool(data, data.heroes.get(hero)!.class, hero);
  const shown = cfg.merged_rarities.flatMap((r) => (merged.has(r) ? [merged.get(r)!.map((i) => i.id)] : []));
  const plain = Object.fromEntries([...base].map(([r, l]) => [r, l.map((i) => i.id)]));
  const kinds = Object.entries(cfg.odds);
  const total = kinds.reduce((a, [, n]) => a + n, 0);
  const regular: Shops['regular'] = [];
  const special: Shops['special'] = [];
  const luck: number[][] = [];
  const extra: Shops['extra'] = [];
  for (let run = 0; run < runs; run++) {
    const rng = new Rng(`shop-run|${run}`);
    const any = <T,>(xs: readonly T[]) => xs[rng.int(xs.length)]!;
    const draw = (rng: Rng) => {
      const any = <T,>(xs: readonly T[]) => xs[rng.int(xs.length)]!;
      let at = rng.next() * total;
      const kind = kinds.find(([, w]) => (at -= w) < 0)?.[0] ?? 'merged';
      const list = kind === 'merged' ? any(shown) : plain[kind];
      return list?.length ? { id: any(list), sale: kind === 'merged' || rng.next() * 100 < cfg.other_sale_pct } : null;
    };
    regular.push(Array.from({ length: cfg.max_rerolls + 1 }, () => Array.from({ length: cfg.slots }, () => draw(rng)).filter((x) => !!x)));
    // Its own luck, so a build without the skill sees the same shops as ever.
    const more = new Rng(`shop-run-extra|${run}`);
    extra.push(Array.from({ length: cfg.max_rerolls + 1 }, () => ({ roll: more.next() * 100, id: draw(more)?.id ?? '' })));
    const most = (xs: number[]) => Math.max(...xs);
    special.push(Array.from({ length: 1 + most(cfg.merged_shop.rerolls_by_stars) }, () => Array.from({ length: most(cfg.merged_shop.items_by_stars) }, () => any(any(shown)))));
    luck.push(Array.from({ length: 60 }, () => rng.next()));
  }
  const recipes = [...merged.values()].flat().map((i): Recipe => {
    const needs = [...i.components, ...(cfg.needs_also[i.id] ?? [])];
    const kept = (c: string) => !!cfg.kept_in_merges[c] && !cfg.kept_in_merges[c].used_up_by.includes(i.id);
    const used = new Map<string, number>();
    for (const c of needs) if (!kept(c)) used.set(c, (used.get(c) ?? 0) + 1);
    return { id: i.id, used: [...used], tools: needs.filter(kept), gain: sellPrice(data, i.id) - [...used].reduce((a, [c, n]) => a + n * sellPrice(data, c), 0) };
  });
  const out: Shops = { regular, special, luck, extra, recipes, useful: new Set(recipes.flatMap((r) => [...r.used.map(([c]) => c), ...r.tools])) };
  mine.set(key, out);
  return out;
}

const at = (xs: readonly number[], stars: number) => xs[Math.min(stars, xs.length - 1)] ?? 0;

export function shopTrip(data: GameData, trip: ShopTrip): ShopTripResult {
  const cfg = shopOf(data);
  const runs = trip.runs ?? RUNS;
  const shops = shopsOf(data, trip.hero, runs);
  const stars = (id: string) => trip.pets.find((p) => p.id === id)?.stars;
  const merger = stars(cfg.merge_coins.pet);
  const pays = merger === undefined ? 0 : at(cfg.merge_coins.by_stars, merger);
  const back = merger === undefined ? 0 : at(cfg.merge_coins.reuse_pct_by_stars, merger) / 100;
  const extra = merger === undefined ? 0 : at(cfg.merge_coins.extra_by_stars, merger);
  const opener = stars(cfg.merged_shop.pet);
  const sells = new Map<string, number>();
  const sell = (id: string) => {
    let s = sells.get(id);
    if (s === undefined) sells.set(id, (s = sellPrice(data, id)));
    return s;
  };
  const value = (id: string) => data.items.get(id)?.value ?? 0;
  const recipeOf = new Map(shops.recipes.map((r) => [r.id, r]));
  const need = (id: string): Need => {
    const r = recipeOf.get(id);
    return { id, value: value(id), have: false, parts: r ? r.used.flatMap(([c, n]) => Array.from({ length: n }, () => need(c))) : [], tools: r?.tools ?? [] };
  };
  const paying = shops.recipes.filter((r) => r.gain + pays > 0).sort((a, b) => b.gain - a.gain);
  const given = trip.sacrifice;
  const total = trip.items.reduce((a, id) => a + Math.max(1, value(id)), 0) + (given?.cost ?? 0);
  const shares: number[] = [];
  const sum = { share: 0, done: 0, rerolls: 0, earned: 0 };
  const route = trip.items.map((id) => ({ id, got: 0, shop: 0, made: 0 }));

  for (let run = 0; run < runs; run++) {
    const wanted = trip.items.map(need);
    /** The quest's slots covered so far. */
    let covered = given?.start ?? 0n;
    const toCover = () => given?.left(covered) ?? 0;
    const stock = new Map<string, number>();
    const tools = new Set<string>();
    // What a real player makes over this one comes at once: when it would come isn't known.
    let coins = cfg.start_coins + (trip.coins ?? 0) + extra;
    let earned = extra;
    /** Merges done but not paid for yet: the pet hasn't been used on them. */
    let waiting = 0;
    let used = 0;
    let ready = merger !== undefined;
    let left = 1;

    /** The need an item meets: a whole one first, then a part of the one that has the most already. */
    const inside = (n: Need, id: string): Need | null => {
      for (const p of n.parts) if (!p.have && p.id === id) return p;
      for (const p of n.parts) {
        const x = p.have ? null : inside(p, id);
        if (x) return x;
      }
      return null;
    };
    const got = (n: Need): number => (n.have ? Math.max(1, n.value) : n.parts.reduce((a, p) => a + got(p), 0));
    const place = (id: string): { root: Need; need: Need } | null => {
      let best: { root: Need; need: Need } | null = null;
      let most = Infinity;
      for (const w of wanted)
        if (!w.have && w.id === id) {
          const g = w.parts.length ? got(w) : 0;
          if (g < most) [best, most] = [{ root: w, need: w }, g];
        }
      if (best) return best;
      most = -1;
      for (const w of wanted) {
        if (w.have || !w.parts.length) continue;
        const x = inside(w, id);
        const g = x ? got(w) : -1;
        if (x && g > most) [best, most] = [{ root: w, need: x }, g];
      }
      return best;
    };
    const keep = (id: string) => void stock.set(id, (stock.get(id) ?? 0) + 1);
    const hasTool = (id: string) => tools.has(id) || (stock.get(id) ?? 0) > 0 || wanted.some((w) => w.have && w.id === id);
    /** Merges whatever is complete in a wanted item. */
    const settle = (n: Need): void => {
      if (n.have || !n.parts.length) return;
      for (const p of n.parts) settle(p);
      if (n.parts.every((p) => p.have) && n.tools.every(hasTool)) {
        n.have = n.made = true;
        waiting++;
      }
    };
    /** Parts of an item that came whole go to the stock. */
    const release = (n: Need): void => {
      for (const p of n.parts) {
        if (p.have) keep(p.id);
        else release(p);
      }
    };
    const take = (id: string, made = false): boolean => {
      const to = place(id);
      if (!to) return false;
      release(to.need);
      to.need.have = true;
      to.need.made = made;
      settle(to.root);
      return true;
    };
    const count = () => {
      left = toCover() ? 1 : 0;
      for (const w of wanted) if (!w.have) left++;
    };
    /** Writes down what is there since the last look, as got in this shop. */
    const seen = new Set<Need>();
    const note = (shop: number) =>
      wanted.forEach((w, i) => {
        if (!w.have || seen.has(w)) return;
        seen.add(w);
        route[i]!.got++;
        route[i]!.shop += shop;
        if (w.made) route[i]!.made++;
      });
    const profit = () => {
      for (;;) {
        const r = paying.find((x) => x.used.every(([c, n]) => (stock.get(c) ?? 0) >= n) && x.tools.every(hasTool));
        if (!r) return;
        for (const [c, n] of r.used) stock.set(c, stock.get(c)! - n);
        waiting++;
        if (!take(r.id, true)) keep(r.id);
      }
    };
    /** Coins the best merge pays that this item would finish. */
    const finishes = (id: string) => {
      let most = 0;
      for (const r of paying)
        if (r.gain + pays > most && r.used.some(([c]) => c === id) && r.used.every(([c, n]) => (stock.get(c) ?? 0) + (c === id ? 1 : 0) >= n) && r.tools.every(hasTool)) most = r.gain + pays;
      return most;
    };
    /** Merges ready in the stock, without doing them. */
    const ripe = () => {
      let n = 0;
      for (const r of paying) if (r.used.every(([c, k]) => (stock.get(c) ?? 0) >= k) && r.tools.every(hasTool)) n++;
      return n;
    };
    const usePet = () => {
      profit();
      if (!waiting) return;
      coins += waiting * pays;
      earned += waiting * pays;
      waiting = 0;
      if (back < 1 && shops.luck[run]![Math.min(used, 59)]! >= back) ready = false;
      used++;
    };
    const worth = () => {
      let a = 0;
      for (const [id, n] of stock) a += n * sell(id);
      return a;
    };
    /** Sells stock until there are this many coins: what no merge needs first, then the cheapest. */
    const raise = (to: number) => {
      if (coins >= to) return;
      for (const [id, n] of [...stock].filter(([, k]) => k > 0).sort((a, b) => Number(shops.useful.has(a[0])) - Number(shops.useful.has(b[0])) || sell(a[0]) - sell(b[0])))
        for (let k = n; k > 0 && coins < to; k--) {
          stock.set(id, stock.get(id)! - 1);
          coins += sell(id);
        }
    };

    for (const id of trip.start ?? []) {
      if (cfg.kept_in_merges[id]) tools.add(id);
      if (!take(id) && !tools.has(id)) keep(id);
    }
    for (const w of wanted) settle(w);
    count();

    if (opener !== undefined && left) {
      const n = at(cfg.merged_shop.items_by_stars, opener);
      const rerolls = at(cfg.merged_shop.rerolls_by_stars, opener);
      let free = at(cfg.merged_shop.free_by_stars, opener);
      for (let k = 0; k <= rerolls; k++) {
        const items = shops.special[run]![k]!.slice(0, n).sort((a, b) => value(b) - value(a));
        for (const id of items) {
          if (!place(id)) continue;
          if (free > 0) free--;
          else if (coins >= sell(id)) coins -= sell(id);
          else continue;
          take(id);
        }
        // The free one is never left there: sold, or kept for a merge.
        if (k === rerolls) for (const id of items.slice(0, free)) keep(id);
      }
      count();
    }

    note(0);
    let rerolls = 0;
    for (;;) {
      const more = shops.extra[run]![rerolls]!;
      const offers = more.id && more.roll < (trip.extraSalePct ?? 0) ? [...shops.regular[run]![rerolls]!, { id: more.id, sale: true }] : shops.regular[run]![rerolls]!;
      for (const { id, sale } of offers) {
        const price = sale ? Math.ceil((value(id) * cfg.sale_price_pct) / 100) : value(id);
        const put = given && toCover() ? given.put(covered, id) : null;
        if (coins + (stock.size ? worth() : 0) >= price && place(id)) {
          raise(price);
          coins -= price;
          take(id);
          count();
        } else if (put !== null && price <= 2 * (toCover() - given!.left(put)) && coins + (stock.size ? worth() : 0) >= price) {
          raise(price);
          coins -= price;
          covered = put;
          count();
        } else if (ready && coins >= price && shops.useful.has(id) && (price <= sell(id) || (back >= 1 && finishes(id) > price - sell(id)))) {
          coins -= price;
          keep(id);
        } else continue;
        if (back >= 1 && ready) {
          usePet();
          count();
        }
      }
      note(rerolls + 1);
      if (!left) break;
      if (ready && back < 1 && waiting + ripe() >= cfg.merge_coins.save_up) {
        usePet();
        count();
      }
      let held = 0;
      for (const n of stock.values()) held += n;
      if (held > cfg.space || !ready) {
        for (const [id] of [...stock].sort((a, b) => Number(shops.useful.has(a[0])) - Number(shops.useful.has(b[0])) || sell(b[0]) - sell(a[0])))
          while ((held > cfg.space || !ready) && stock.get(id)! > 0) {
            stock.set(id, stock.get(id)! - 1);
            coins += sell(id);
            held--;
          }
      }
      const price = cfg.reroll_cost + Math.floor(rerolls / cfg.reroll_cost_up_every);
      if (coins < price && ready) {
        usePet();
        count();
      }
      raise(price);
      if (!left || coins < price || rerolls >= cfg.max_rerolls) break;
      coins -= price;
      rerolls++;
    }
    note(rerolls + 1);
    const all = wanted.reduce((a, w) => a + Math.min(Math.max(1, w.value), got(w)), 0) + (given ? given.cost - toCover() : 0);
    shares.push(all / Math.max(1, total));
    sum.share += all / Math.max(1, total);
    sum.done += left ? 0 : 1;
    sum.rerolls += rerolls;
    sum.earned += earned;
  }
  return { share: sum.share / runs, done: sum.done / runs, rerolls: sum.rerolls / runs, earned: sum.earned / runs, shares: shares.sort((a, b) => b - a), route: route.map((x) => ({ id: x.id, got: x.got / runs, shop: x.got ? x.shop / x.got : 0, made: x.got ? x.made / x.got : 0 })) };
}
