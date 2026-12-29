/**
 * The best starting equipment for a finished build (the owner's question, 2026-12-29): what makes it cheapest to put together in
 * the shop. Three things count: the coins an item in the bag from the start doesn't cost, the rerolls until everything else
 * has turned up, and what the Mimic's merges pay on the way (economy.ts), which the right tools raise. It's an estimate from
 * the shop's odds: rounds, coins at the start and free rerolls aren't in it.
 */
import type { GameData } from '../loader';
import { coinsPerReroll, longestWait, rerollPrice, sellPrice, shopFinder } from '../economy';
import { availableSupplies, supplySummary } from '../validate';
import { type ArenaEntry, type Limits, loadoutOf, sideOf } from './league';

export interface StartPlan {
  /** The starting equipment. */
  items: string[];
  /** Supply Ability it takes, and what the hero has. */
  used: number;
  ability: number;
  /** What the rest of the bag costs in the shop. */
  price: number;
  /** Rerolls until everything has turned up, on average. */
  rerolls: number;
  /** Items of the build a reroll shows, on average, at the start. */
  wantedPerReroll: number;
  /** Coins a reroll brings in with the Mimic, before paying for it. */
  coinsPerReroll: number;
  /** Coins the whole build takes: the price and the rerolls, less what the merges pay. */
  total: number;
}

/** The build's cost with each set of starting equipment; `best()` looks for the cheapest set. */
export function startPlanner(data: GameData, limits: Limits, entry: ArenaEntry) {
  const shop = data.config!.shop!;
  const side = sideOf(data, limits, entry);
  const hero = data.heroes.get(entry.hero)!;
  const free = loadoutOf(data, { ...side, layout: { ...side.layout, placements: [] } });
  const supplies = new Map(availableSupplies(free).map((s) => [s.item.id, s.cost]));
  const ability = supplySummary(free)?.capacity ?? 0;
  const { chance, kept, partsOf, toolsOf, offer } = shopFinder(data, hero.class, hero.id);

  const wanted = entry.placements.filter((p) => data.items.has(p.item)).map((p) => p.item);
  /** What's still to get: a starting item is one of the build's own, or a part of one. */
  const missing = (start: readonly string[]) => {
    const need = [...wanted];
    for (const s of start) {
      const own = need.indexOf(s);
      if (own >= 0) {
        need.splice(own, 1);
        continue;
      }
      // The dearest item it's a part of, at any depth: its other parts are what's left to get.
      const within = (id: string): string[] | null => {
        const parts = partsOf(id);
        for (const [i, p] of parts.entries()) {
          const rest = p === s ? [] : within(p);
          if (rest) return [...parts.slice(0, i), ...rest, ...parts.slice(i + 1)];
        }
        return null;
      };
      const into = need
        .map((id, i) => ({ i, rest: within(id), value: data.items.get(id)!.value }))
        .filter((x): x is typeof x & { rest: string[] } => !!x.rest)
        .sort((a, b) => b.value - a.value)[0];
      if (into) need.splice(into.i, 1, ...into.rest);
    }
    return need;
  };
  const income = new Map<string, number>();
  const incomeWith = (tools: string[]) => {
    const key = [...tools].sort().join(' ');
    if (!income.has(key)) income.set(key, coinsPerReroll(data, { hero: hero.id, heroClass: hero.class, petStars: limits.pet(shop.merge_coins.pet), start: tools, rerolls: 3000, seed: 'start' }).perReroll);
    return income.get(key)!;
  };

  const plan = (start: readonly string[]): StartPlan => {
    const count = new Map<string, number>();
    for (const id of missing(start)) count.set(id, (count.get(id) ?? 0) + 1);
    const price = [...count].reduce((a, [id, n]) => a + n * offer(id).price, 0);
    const rerolls = longestWait([...count].map(([id, n]) => ({ rate: offer(id).rate, n })));
    const per = incomeWith(start.filter((s) => kept[s]));
    const paid = rerollPrice(data, rerolls);
    // A starting item the build has no use for can still be sold.
    const spare = start.filter((s) => !kept[s] && missing([s]).length === wanted.length && !wanted.includes(s)).reduce((a, s) => a + sellPrice(data, s), 0);
    return {
      items: [...start],
      used: start.reduce((a, s) => a + (supplies.get(s) ?? 0), 0),
      ability,
      price,
      rerolls,
      wantedPerReroll: [...count.keys()].reduce((a, id) => a + shop.slots * ((chance.get(id) ?? 0) + partsOf(id).reduce((b, p) => b + (chance.get(p) ?? 0), 0)), 0),
      coinsPerReroll: per,
      total: price + paid - rerolls * per - spare,
    };
  };

  /** The items worth starting with: parts of the build, and the tools of merges. */
  const deep = (id: string): string[] => [id, ...(data.items.get(id)?.components ?? []).flatMap(deep)];
  const choices = [...new Set([...wanted.flatMap(deep), ...wanted.flatMap(toolsOf), ...Object.keys(kept)])].filter((id) => supplies.has(id) && supplies.get(id)! <= ability);
  const best = (): StartPlan => {
    let at = plan([]);
    for (;;) {
      let next = at;
      const fits = (s: string[]) => s.reduce((a, x) => a + supplies.get(x)!, 0) <= ability;
      for (const c of choices) {
        if (at.items.includes(c)) continue;
        // Added, or in place of one or two that are in already.
        const sets = [at.items, ...at.items.map((_, i) => at.items.filter((__, k) => k !== i)), ...at.items.flatMap((_, i) => at.items.slice(i + 1).map((__, j) => at.items.filter((___, k) => k !== i && k !== i + 1 + j)))];
        for (const s of sets) {
          const set = [...s, c];
          if (!fits(set)) continue;
          const p = plan(set);
          if (p.total < next.total - 1e-6) next = p;
        }
      }
      if (next === at) return at;
      at = next;
    }
  };
  return { plan, best, choices };
}
