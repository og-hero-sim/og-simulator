/**
 * The realism score (owner, 2026-12-30: "no fixed coin limits. We need a realisticness score"; "make sure the realism score
 * accounts from starting equipment"): how much of a build a good player really gets out of the shop (shop-run.ts), with the best
 * starting equipment for it: exactly that share of its value, nothing rounded up (until 2026-12-30 65% of the value counted as 100%, which
 * the owner caught: "there's no way a 180 coin build is realistic").
 * Only information: the score, the ratings and who's in a league don't look at it (owner, 2026-12-30: "dont give score multiplied by
 * achievability. you set a build once and then it can stay forever until you choose to change it. a low score doesnt make a build worse,
 * it just means you should try longer until you get it").
 *
 * Players see it as "achievable", beside what the items cost (always their own values) and the most a build like this can cost
 * (owner, 2026-12-30: "The coin value is a constant thing. Just add a percentage achievability score beside the cost. And make the
 * maximum cost dynamically change based on the items im getting and the number of rerolls it should take to get there and the average
 * mimic earnings per reroll"). Both come from the same shopping trips: the maximum is what they really brought in, on average.
 */
import { shopOf, shopPool } from '../economy';
import type { GameData } from '../loader';
import { availableSupplies, supplySummary } from '../validate';
import { pieceOf } from './account';
import { type ArenaEntry, type Limits, arenaRules, entryIssues, gearIds, loadoutOf, sideOf } from './league';
import { type Sacrifice, sacrificeFor } from './sacrifice';
import { RUNS, type ShopTripResult, shopTrip } from './shop-run';

export interface Realism extends ShopTripResult {
  /** 0 to 1: how achievable it is, the share of its value a good player gets. */
  realism: number;
  /** The starting equipment it's worked out with: the best for this build. */
  start: string[];
  /** Coins to begin with, the skins' included. */
  coins: number;
  /** Of the cost: the items a skin's quest takes (0: none). */
  sacrificed: number;
  /** The items' values together, as their details show them, with what a skin's quest takes. */
  cost: number;
  /** Coins' worth of these items a good player really gets, on average: more when they turn up sooner or merging pays more. */
  max: number;
  /** About the most a build of this class should cost with its Mimic: a suggestion, never a limit. */
  suggested: number;
  /** Its Mimic in words, for that suggestion. */
  mimic: string;
  /** The realistic score, 0 to 1: how often a good player gets (nearly) this build (config `close_enough_pct`). */
  chance: number;
}

/** The stars of the build's merge pet (Mimic); null: it doesn't bring one. */
export const mimicStars = (data: GameData, limits: Limits, e: Pick<ArenaEntry, 'pets'>): number | null => {
  const { pet } = shopOf(data).merge_coins;
  return e.pets.includes(pet) ? limits.pet(pet) : null;
};
const byMimic = (t: { without: number; by_stars: readonly number[] }, stars: number | null): number => (stars === null ? t.without : t.by_stars[Math.min(stars, t.by_stars.length - 1)]!);

/** About the most a build of this class should cost with its Mimic (owner, 2026-12-30: "a suggested max coin limit ish for each class", "not a hard limit tho"; 2026-12-31: "dependent on the build's mimic level"). */
export const suggestedCoins = (data: GameData, limits: Limits, e: Pick<ArenaEntry, 'hero' | 'pets'>): number => byMimic(arenaRules(data).class_coins[data.heroes.get(e.hero)!.class], mimicStars(data, limits, e));

/** "a 4★ Mimic" or "no Mimic". */
export function mimicText(data: GameData, limits: Limits, e: Pick<ArenaEntry, 'pets'>): string {
  const stars = mimicStars(data, limits, e);
  const name = data.pets.get(shopOf(data).merge_coins.pet)?.name;
  return stars === null ? `no ${name}` : `a ${stars}★ ${name}`;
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

const quests = new WeakMap<GameData, Map<string, Sacrifice | null>>();

/** What the build's skins' quests take (sacrifice.ts). A skin that does nothing for this bag needs no quest. */
export function sacrificeOf(data: GameData, limits: Limits, e: ArenaEntry): Sacrifice | undefined {
  const has = [
    ...itemsOf(data, e).map((id) => ({ tags: data.items.get(id)!.tags, rarity: data.items.get(id)!.rarity })),
    ...gearIds(e.gear).map((id, i) => ({ tags: data.gear.get(id)?.tags ?? [], rarity: pieceOf(limits, e, id, i).rarity })),
  ];
  const fits = (f: { tags_any?: readonly string[]; rarity?: readonly string[] }) => has.some((x) => (!f.tags_any || f.tags_any.some((t) => x.tags.includes(t))) && (!f.rarity || f.rarity.includes(x.rarity)));
  for (const id of e.skins ?? []) {
    const skin = data.skins.get(id);
    const q = skin?.quest_check;
    if (q?.type !== 'run' || !q.sacrifice || !skin!.effects.some((x) => !x.times_per_bag || fits(x.times_per_bag))) continue;
    if (!quests.has(data)) quests.set(data, new Map());
    const mine = quests.get(data)!;
    const key = `${id}|${e.hero}`;
    if (!mine.has(key)) {
      const { tiles, tags_any, rarity } = q.sacrifice;
      const { base, merged } = shopPool(data, data.heroes.get(e.hero)!.class, e.hero);
      mine.set(key, sacrificeFor(tiles, [...base.values(), ...merged.values()].flat().filter((i) => i.shape?.length && i.value > 0 && tags_any.some((t) => i.tags.includes(t)) && (rarity as string[]).includes(i.rarity))));
    }
    return mine.get(key) ?? undefined;
  }
  return undefined;
}

/** The chance (%) of one more item on sale in every shop, from the hero's own skills and the linked ones (players, 2026-12-31: Master Negotiator). */
export function extraSaleOf(data: GameData, e: Pick<ArenaEntry, 'hero' | 'links'>): number {
  const skills = new Set([...data.heroes.get(e.hero)!.skills.map((s) => s.id), ...e.links]);
  return Math.min(100, sum([...skills].map((id) => data.heroes.get(data.skills.get(id)?.hero ?? '')?.skill_effects[id]?.shop?.extra_sale_pct ?? 0)));
}

/** The items' values together, with what a skin's quest takes. */
export const costOf = (data: GameData, limits: Limits, e: ArenaEntry): number => sum(itemsOf(data, e).map((id) => data.items.get(id)!.value)) + (sacrificeOf(data, limits, e)?.cost ?? 0);

/** Why a build's price can't be had, on the ladder and in the puzzles; null: it can (owner, 2026-12-30: "if the coin cost is impossible ... block"). */
export function tooDear(data: GameData, limits: Limits, e: ArenaEntry): string | null {
  const cost = costOf(data, limits, e);
  const most = byMimic(arenaRules(data).coins_most, mimicStars(data, limits, e));
  return cost > most ? `it costs ${cost} coins, and a run with ${mimicText(data, limits, e)} can't bring in more than about ${most}` : null;
}

/** Why a build can't be played in a puzzle: what doesn't fit its league, and a price no run can pay. */
export function playIssues(data: GameData, limits: Limits, e: ArenaEntry): string[] {
  const issues = entryIssues(data, limits, e);
  const dear = issues.length ? null : tooDear(data, limits, e);
  return dear ? [`This can't be sent in: ${dear}.`] : issues;
}

/** The realistic score is so low that adding it asks first. */
export const askFirst = (data: GameData, r: Pick<Realism, 'chance'>): boolean => 100 * r.chance < arenaRules(data).ask_below_pct;

/** The realistic score in words. */
export const chanceText = (data: GameData, r: Pick<Realism, 'chance'>): string => `${Math.round(RUNS * r.chance)} of ${RUNS} runs get at least ${arenaRules(data).close_enough_pct}% of it`;

/** How realistic a build is. The starting equipment is picked for it, or `start`. */
export function realismOf(data: GameData, limits: Limits, e: ArenaEntry, start?: readonly string[]): Realism {
  const items = itemsOf(data, e).sort();
  const shop = shopOf(data);
  const pets = [shop.merge_coins.pet, shop.merged_shop.pet].filter((id) => e.pets.includes(id)).map((id) => ({ id, stars: limits.pet(id) }));
  if (!known.has(data)) known.set(data, new Map());
  const mine = known.get(data)!;
  const coins = sum((e.skins ?? []).map((id) => { const c = data.skins.get(id)?.shop_coins ?? [0]; return c[Math.min(limits.skin(id), c.length - 1)]!; }));
  const sacrifice = sacrificeOf(data, limits, e);
  const taken = sacrifice?.cost ?? 0;
  const extraSalePct = extraSaleOf(data, e);
  // The gear, other links and other pets don't change what the shop does.
  const key = JSON.stringify([limits.id, limits.hero(e.hero), e.hero, items, pets, start ?? null, coins, taken, extraSalePct]);
  const old = mine.get(key);
  if (old) return old;
  const go = (s: readonly string[], runs?: number) => shopTrip(data, { hero: e.hero, items, pets, start: s, runs, coins, sacrifice, extraSalePct });
  let best = start ?? [];
  if (!start && items.length) {
    let most = -1;
    for (const s of startSets(data, limits, e, items)) {
      const { share } = go(s, QUICK_RUNS);
      if (share > most) [best, most] = [s, share];
    }
  }
  const trip = items.length ? go(best) : { share: 1, done: 1, rerolls: 0, earned: 0, shares: [1] };
  const cost = costOf(data, limits, e);
  const max = items.length ? Math.round(cost * trip.share) : shop.start_coins + coins;
  const out: Realism = { ...trip, cost, sacrificed: taken, max, suggested: suggestedCoins(data, limits, e), mimic: mimicText(data, limits, e), chance: trip.shares.filter((s) => s >= arenaRules(data).close_enough_pct / 100 - 1e-9).length / trip.shares.length, realism: trip.share, start: [...best], coins: shop.start_coins + coins };
  if (mine.size > 5000) mine.clear();
  mine.set(key, out);
  return out;
}

/** In words: how achievable a build is, and why. */
export function realismText(data: GameData, r: Realism): string {
  const start = r.start.map((id) => data.items.get(id)?.name ?? id).join(', ');
  const perReroll = r.earned / Math.max(1, r.rerolls);
  return `${Math.round(100 * r.realism)}% achievable: these items cost ${r.cost} coins${r.sacrificed ? ` (${r.sacrificed} of them for what a skin's quest takes away)` : ''}, and a good player gets about ${r.max} coins' worth of them. That's the average of ${RUNS} simulated shopping trips from ${r.coins} coins, ${start ? `with ${start} as starting equipment, ` : ''}about ${Math.round(r.rerolls)} rerolls${r.earned >= 1 ? ` and ${perReroll.toFixed(1)} coins per reroll from merging` : ''}. The whole build came together in ${Math.round(RUNS * r.done)} of them.${r.cost > r.suggested ? ` Aim for about ${r.suggested} coins or less with this class and ${r.mimic}.` : ''}${r.realism < 1 ? ' A lower percentage only means it takes more tries to get: the score stays the same.' : ''}`;
}
