/**
 * Arena puzzles (the owner's and players' idea, 2026-12-29): beat a target build of a league with any build that fits the
 * league, without losing to everyone else. The day's builds come from the build ladder (draw.ts), or from the league's own when it has too few. The score is half the win rate against the target and half the average win rate
 * against the league's other builds, where a strong build counts more and builds with the same weakness share their weight (groups.ts). Every pair fights from both sides, because the side that acts first in a tick has
 * a small edge. How achievable the build is (realism.ts) doesn't change it.
 */
import { type BattleOptions, runBattle } from '../combat/battle';
import type { BattleResult } from '../combat/types';
import type { ArenaDay, GameData } from '../loader';
import type { Loadout } from '../loadout';
import type { ArenaBuild } from '../model';
import { opponentOf } from '../placement/score';
import { Rng } from '../rng';
import { type ArenaDraws, drawnOn } from './draw';
import { type Losses, fieldAverage } from './groups';
import { playIssues } from './realism';
import { type ArenaEntry, type Limits, RANDOM, type Side, arenaRules, bought, entryIssues, fromArenaBuild, keepSetup, leagueRatings, limitsOf, lossesIn, loadoutOf, sideOf } from './league';

export interface ArenaRival extends Side {
  /** "Rebecca: Vamp". */
  name: string;
  entry: ArenaEntry;
  /** Whose build it is, when a player made it. */
  by?: string;
  /** The builds of its league it loses to (groups.ts), known from the data file. */
  losses: Losses;
  /** How strong it is against its league, 0 to 1: beating it counts by that much. */
  rating: number;
}

export interface ArenaPuzzle {
  seed: string;
  league: string;
  limits: Limits;
  target: ArenaRival;
  /** The league's other builds. */
  others: ArenaRival[];
  /** What else a score depends on: the shop's rules, and how many fights it comes from (scores of fewer fights were luckier). */
  fights: unknown;
}

const SEED = /^arena-([a-z]+)-([a-z0-9-]{1,24})$/;
/** Everyone's puzzle of a day in a league. */
export const arenaDailySeed = (league: string, day: string) => `arena-${league}-${day}`;
export const arenaSeedParts = (seed: string): { league: string; day: string | null } | null => {
  const m = SEED.exec(seed);
  return m ? { league: m[1]!, day: /^\d{4}-\d{2}-\d{2}$/.test(m[2]!) ? m[2]! : null } : null;
};

export const buildName = (data: GameData, b: Pick<ArenaBuild, 'hero' | 'name'>) => `${data.heroes.get(b.hero)?.name ?? b.hero}: ${b.name}`;

/** The builds that play on a day; null = as they are now. */
export const arenaBuildsOn = (data: GameData, day: string | null): ArenaDay =>
  day && data.arena_before && day < data.arena_before.from ? data.arena_before.builds : data.arena_builds;

/** A league's builds, best first. Random plays every league's, at the stars and rarities rolled for the day. */
export function rivalsOf(data: GameData, limits: Limits, day: string | null = null): ArenaRival[] {
  const all = arenaBuildsOn(data, day);
  const leagues = new Map([...new Set(all.map((b) => b.league))].map((l) => [l, all.filter((b) => b.league === l)] as const));
  const ratings = new Map([...leagues].flatMap(([, builds]) => leagueRatings(builds).map((r, i) => [builds[i]!, r] as const)));
  // By league and place: Random mixes the leagues.
  const losses = (b: ArenaBuild): Losses => Object.fromEntries(Object.entries(lossesIn(b, leagues.get(b.league)!.indexOf(b))).map(([k, x]) => [`${b.league} ${k}`, x]));
  return all
    .filter((b) => limits.id === RANDOM || b.league === limits.id)
    .flatMap((b) => {
      const entry = fromArenaBuild(b);
      if (limits.id === RANDOM) {
        // Links the rolled stars don't open are left out; so is a build that doesn't fit any more.
        entry.links = entry.links.filter((l, i) => entryIssues(data, limits, { ...entry, links: [...entry.links.slice(0, i), l] }).length === 0);
        // Blessings that are too rare on the day go too.
        Object.assign(entry, keepSetup(data, limits, entry));
        entry.placements = bought(data, entry.placements); // pets with other stars bring other items
        if (playIssues(data, limits, entry).length) return []; // also one that this day's Mimic can't pay for
      }
      return [{ name: buildName(data, b), entry, ...sideOf(data, limits, entry), ...(b.by ? { by: b.by } : {}), losses: losses(b), rating: ratings.get(b)! }];
    });
}

/** The puzzle of a seed ("arena-master-2026-12-30"), or null when there's none (no such league, or fewer than two builds in it). `draws`: the days' puzzles out of the build ladder; a day without one plays with the league's own builds. */
export function arenaPuzzle(data: GameData, seed: string, draws?: ArenaDraws): ArenaPuzzle | null {
  const at = arenaSeedParts(seed);
  const limits = at && limitsOf(data, at.league, seed);
  if (!limits) return null;
  const fights = [arenaRules(data).target_fights, arenaRules(data).other_fights];
  const drawn = drawnOn(data, draws, at.day, at.league);
  if (drawn) {
    const ratings = leagueRatings(drawn);
    const [target, ...others] = drawn.map(({ entry, name, by, ...b }, i): ArenaRival => ({ name: buildName(data, { hero: entry.hero, name }), entry, ...sideOf(data, limits, entry), ...(by ? { by } : {}), losses: lossesIn(b, i), rating: ratings[i]! }));
    return { seed, league: at.league, limits, target: target!, others, fights };
  }
  const pool = rivalsOf(data, limits, at.day);
  if (pool.length < 2) return null;
  const rng = new Rng(`${seed}|target`);
  const best = at.league !== RANDOM && rng.next() * 100 < arenaRules(data).best_target_pct;
  const pick = best ? 0 : at.league === RANDOM ? rng.int(pool.length) : 1 + rng.int(pool.length - 1);
  // Random has every league's builds: some of them are enough.
  const others = pool.filter((_, i) => i !== pick);
  const some = at.league === RANDOM && others.length > 11 ? rng.sample(others, 11) : others;
  return { seed, league: at.league, limits, target: pool[pick]!, others: some, fights };
}

/** Changes when anything that decides the score does: a code made with other data is refused instead of scored wrong. */
export const arenaCheck = (p: ArenaPuzzle): string =>
  Math.floor(new Rng(JSON.stringify([p.seed, p.limits.mythic, p.fights, [p.target, ...p.others].map((r) => [r.profile, r.layout, r.losses, r.rating.toFixed(3)])])).next() * 2 ** 32).toString(36);

/** One of the battles a score comes from. `turned`: fought from the opponent's side. */
export interface ArenaFight {
  seed: number | string;
  turned: boolean;
  won: boolean;
  duration: number;
}

/** One of those battles again, always seen from my side, with everything the breakdown needs: with the sides' order turned round a fight from the other side is the same fight. */
export function arenaFight(data: GameData, mine: Side, foe: Side & { name?: string }, f: Pick<ArenaFight, 'seed' | 'turned'>, watch: Pick<BattleOptions, 'log' | 'frames'> = {}): BattleResult {
  const config = data.config!;
  const seen: GameData = f.turned ? { ...data, config: { ...config, timing: { ...config.timing, side_order: 'enemy_first' } } } : data;
  return runBattle(loadoutOf(seen, mine), [opponentOf(foe.profile, foe.layout, foe.name)], { mode: 'arena', seed: f.seed, ...watch });
}

/** Share of fights won, half of them from each side. */
export function winShare(data: GameData, me: Loadout, mine: Side, foe: Side, fights: number, seedBase: number): number {
  const each = fights / 2;
  const them = loadoutOf(data, foe);
  let won = 0;
  for (let i = 0; i < each; i++) {
    if (runBattle(me, [opponentOf(foe.profile, foe.layout)], { mode: 'arena', seed: seedBase + i, trace: false }).winner === 'player') won++;
    if (runBattle(them, [opponentOf(mine.profile, mine.layout)], { mode: 'arena', seed: seedBase + i, trace: false }).winner === 'enemy') won++;
  }
  return won / (2 * each);
}

/** After this many fights an opponent who won or lost all of them is decided. The page also keeps this many to look at. */
export const LOOK_FIGHTS = 100;
export const isDecided = (won: number, fought: number): boolean => fought >= LOOK_FIGHTS && (won === 0 || won === fought);
/** Where the fights against each opponent start counting (0 = the target), far enough apart that no two share a seed. */
export const rivalSeed = (seedBase: number, i: number): number => seedBase + 10_000 * i;

/** winShare over up to `fights`, over early against an opponent who's decided. */
function scoreShare(data: GameData, me: Loadout, mine: Side, foe: Side, fights: number, seedBase: number): number {
  const first = Math.min(fights, LOOK_FIGHTS);
  const won = Math.round(first * winShare(data, me, mine, foe, first, seedBase));
  if (first === fights || isDecided(won, first)) return won / first;
  const rest = fights - first;
  return (won + Math.round(rest * winShare(data, me, mine, foe, rest, seedBase + first / 2))) / fights;
}

interface ArenaScore {
  /** 0 to 100. */
  score: number;
  /** Share won, 0 to 1. */
  target: number;
  others: number[];
  /** Their average, by rating and kind (groups.ts). */
  field: number;
}

/** `others` in the puzzle's order. */
export function scoreOf(data: GameData, p: Pick<ArenaPuzzle, 'others'>, target: number, others: readonly number[]): ArenaScore {
  const w = arenaRules(data).target_weight / 100;
  const field = fieldAverage(others, p.others.map((o) => o.losses), p.others.map((o) => o.rating));
  return { score: Math.round(1000 * (w * target + (1 - w) * field)) / 10, target, others: [...others], field };
}

/** An entry's score, fought right here (the Discord bot and the tools; the page uses its workers). `pct`: of the league rules' fights, on a slow computer. */
export function arenaScore(data: GameData, p: ArenaPuzzle, entry: ArenaEntry, seedBase = 1000, pct = 100): ArenaScore {
  const { target_fights, other_fights } = arenaRules(data);
  const [vsTarget, vsOther] = [target_fights, other_fights].map((n) => Math.max(2, 2 * Math.round((n * pct) / 200))) as [number, number];
  const mine = sideOf(data, p.limits, entry);
  const me = loadoutOf(data, mine);
  return scoreOf(data, p, scoreShare(data, me, mine, p.target, vsTarget, rivalSeed(seedBase, 0)), p.others.map((o, i) => scoreShare(data, me, mine, o, vsOther, rivalSeed(seedBase, i + 1))));
}
