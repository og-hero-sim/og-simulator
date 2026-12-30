/**
 * The realism score (owner, 2026-12-30: "no fixed coin limits. We need a realisticness score"; "make sure the realism score
 * accounts from starting equipment"): how much of a build a good player really gets out of the shop (shop-run.ts), with the best
 * starting equipment for it. 100% from arena_leagues.yaml's `realism.full_pct` of the build's value on, 0% at `none_pct`.
 * Only information: the score, the ratings and who's in a league don't look at it (owner, 2026-12-30: "dont give score multiplied by
 * achievability. you set a build once and then it can stay forever until you choose to change it. a low score doesnt make a build worse,
 * it just means you should try longer until you get it").
 *
 * Players see it as "achievable", beside what the items cost (always their own values) and the most a build like this can cost
 * (owner, 2026-12-30: "The coin value is a constant thing. Just add a percentage achievability score beside the cost. And make the
 * maximum cost dynamically change based on the items im getting and the number of rerolls it should take to get there and the average
 * mimic earnings per reroll"). Both come from the same shopping trips, so a build within its maximum is 100% achievable.
 */
import { shopOf } from '../economy';
import type { GameData } from '../loader';
import { availableSupplies, supplySummary } from '../validate';
import { type ArenaEntry, type Limits, arenaRules, loadoutOf, sideOf } from './league';
import { type ShopTripResult, shopTrip } from './shop-run';

export interface Realism extends ShopTripResult {
  /** 0 to 1: how achievable it is. */
  realism: number;
  /** The starting equipment it's worked out with: the best for this build. */
  start: string[];
  /** Coins to begin with, the skins' included. */
  coins: number;
  /** The items' values together, as their details show them. */
  cost: number;
  /** The most these items could cost and still be fully achievable: more when they turn up sooner or merging pays more. */
  max: number;
}

/** Sets of starting equipment tried, and shopping trips to tell them apart. */
const SETS = 8;
const QUICK_RUNS = 30;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const known = new WeakMap<GameData, Map<string, Realism>>();
const itemsOf = (data: GameData, e: Pick<ArenaEntry, 'placements'>) => e.placements.map((p) => p.item).filter((id) => data.items.get(id)?.kind === 'item');

/** Starting equipment a hero may bring in a league, with its price in Supply Ability. */
export function suppliesOf(data: GameData, limits: Limits, e: ArenaEntry): { ability: number; cost: Map<string, number> } {
  const s = sideOf(data, limits, { ...e, placements: [] });
  const lo = loadoutOf(data, s);
  return { ability: supplySummary(lo)?.capacity ?? 0, cost: new Map(availableSupplies(lo).map((x) => [x.item.id, x.cost])) };
}

/** Sets within the Supply Ability that are all of use to the build, the most valuable first. */
function startSets(data: GameData, limits: Limits, e: ArenaEntry, items: readonly string[]): string[][] {
  const { ability, cost } = suppliesOf(data, limits, e);
  const tools = shopOf(data).kept_in_merges;
  const deep = (id: string): string[] => [id, ...(data.items.get(id)?.components ?? []).flatMap(deep)];
  const all = items.flatMap(deep);
  const value = (id: string) => data.items.get(id)!.value;
  const choices = [...new Set(all)].filter((id) => cost.has(id) && cost.get(id)! <= ability).sort((a, b) => value(b) / cost.get(b)! - value(a) / cost.get(a)! || a.localeCompare(b));
  // Two pieces for the same place in the build: only as many as it has places.
  const covers = (set: readonly string[]) => {
    const open = [...items];
    return [...set].sort((a, b) => value(b) - value(a)).every((id) => {
      if (tools[id]) return true;
      const at = open.findIndex((x) => x === id);
      if (at >= 0) return open.splice(at, 1);
      const into = open.findIndex((x) => deep(x).includes(id));
      if (into < 0) return false;
      const rest = [...(data.items.get(open[into]!)!.components ?? [])];
      const own = rest.findIndex((x) => deep(x).includes(id));
      rest.splice(own, 1, ...(rest[own] === id ? [] : (data.items.get(rest[own]!)!.components ?? []).filter((x, i, xs) => i !== xs.indexOf(id))));
      open.splice(into, 1, ...rest);
      return true;
    });
  };
  const sets: { set: string[]; worth: number }[] = [];
  const grow = (from: number, set: string[], left: number, worth: number) => {
    sets.push({ set, worth });
    if (set.length < 5) for (let i = from; i < choices.length; i++) if (cost.get(choices[i]!)! <= left) grow(i + 1, [...set, choices[i]!], left - cost.get(choices[i]!)!, worth + value(choices[i]!));
  };
  grow(0, [], ability, 0);
  sets.sort((a, b) => b.worth - a.worth);
  const out: string[][] = [];
  for (const { set } of sets) {
    if (covers(set)) out.push(set);
    if (out.length === SETS) break;
  }
  return out;
}

/** How realistic a build is. The starting equipment is picked for it, or `start`. */
export function realismOf(data: GameData, limits: Limits, e: ArenaEntry, start?: readonly string[]): Realism {
  const items = itemsOf(data, e).sort();
  const shop = shopOf(data);
  const pets = [shop.merge_coins.pet, shop.merged_shop.pet].filter((id) => e.pets.includes(id)).map((id) => ({ id, stars: limits.pet(id) }));
  if (!known.has(data)) known.set(data, new Map());
  const mine = known.get(data)!;
  const coins = sum((e.skins ?? []).map((id) => { const c = data.skins.get(id)?.shop_coins ?? [0]; return c[Math.min(limits.skin(id), c.length - 1)]!; }));
  // The gear, links and other pets don't change what the shop does.
  const key = JSON.stringify([limits.id, limits.hero(e.hero), e.hero, items, pets, start ?? null, coins]);
  const old = mine.get(key);
  if (old) return old;
  const go = (s: readonly string[], runs?: number) => shopTrip(data, { hero: e.hero, items, pets, start: s, runs, coins });
  let best = start ?? [];
  if (!start && items.length) {
    let most = -1;
    for (const s of startSets(data, limits, e, items)) {
      const { share } = go(s, QUICK_RUNS);
      if (share > most) [best, most] = [s, share];
    }
  }
  const trip = items.length ? go(best) : { share: 1, done: 1, rerolls: 0, earned: 0 };
  const { full_pct, none_pct } = arenaRules(data).realism;
  const cost = sum(items.map((id) => data.items.get(id)!.value));
  const max = items.length ? Math.round((cost * trip.share * 100) / full_pct) : shop.start_coins + coins;
  const out: Realism = { ...trip, cost, max, realism: Math.max(0, Math.min(1, (100 * trip.share - none_pct) / (full_pct - none_pct))), start: [...best], coins: shop.start_coins + coins };
  if (mine.size > 5000) mine.clear();
  mine.set(key, out);
  return out;
}

/** In words: how achievable a build is, and why. */
export function realismText(data: GameData, r: Realism): string {
  const start = r.start.map((id) => data.items.get(id)?.name ?? id).join(', ');
  const perReroll = r.earned / Math.max(1, r.rerolls);
  return `${Math.round(100 * r.realism)}% achievable: these items cost ${r.cost} coins, and a bag like this can cost up to ${r.max}. That comes from ${r.coins} coins at the start, ${start ? `${start} as starting equipment, ` : ''}about ${Math.round(r.rerolls)} rerolls${r.earned >= 1 ? ` and ${perReroll.toFixed(1)} coins per reroll from merging` : ''}.${r.realism < 1 ? ' A lower percentage only means it takes more tries to get: the score stays the same.' : ''}`;
}
