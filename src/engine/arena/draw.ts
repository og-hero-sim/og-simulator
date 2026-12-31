/**
 * The day's arena puzzles out of the build ladder (the owner, 2026-12-31: "make it choose one of the current top builds and a random
 * subset of like a top chunk of the builds in its weight class ... maybe max is 5-6 mythic then diamond is 2-4 and plat 0-1").
 *
 * The Discord bot draws them the evening before (bot/src/arena-draw.ts) and publishes them with the ladder's results, so the site
 * and the bot have the same puzzle whatever happens to the ladder during the day. A build's weight class is how many of its gear
 * pieces are Mythic. In the puzzle everyone has the league's account: the ladder build only brings what it picked.
 */
import type { GameData } from '../loader';
import { Rng } from '../rng';
import { ratingsOf } from './groups';
import { decodeLeagueBuild, encodeLeagueBuild } from './code';
import { type ArenaEntry, arenaRules, bought, entryIssues, isSameBuild, keepSetup, limitsOf, linkChoices, mythicPieces } from './league';
import { tooDear } from './realism';

export interface DrawnBuild {
  /** With the league's account (OGL1). */
  code: string;
  name: string;
  by?: string;
  /** % won against each build of the draw, in its order (50 against itself), all with the league's account. */
  wins: number[];
}
/** The target first, then the others: by day, then by league. */
export type ArenaDraws = Record<string, Record<string, DrawnBuild[]>>;

/** The published draws as they came over the internet. A puzzle that isn't whole is left out. */
export function readDraws(raw: unknown): ArenaDraws {
  const each = <T>(x: unknown, of: (v: unknown) => T | null): Record<string, T> =>
    x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).flatMap(([k, v]) => { const r = of(v); return r === null ? [] : [[k, r]]; })) : {};
  const whole = (v: unknown): DrawnBuild[] | null => {
    const list = v as DrawnBuild[];
    const ok = Array.isArray(list) && list.length >= 2 && list.every((b) => !!b && typeof b.code === 'string' && typeof b.name === 'string' && (b.by === undefined || typeof b.by === 'string') && Array.isArray(b.wins) && b.wins.length === list.length && b.wins.every((w) => typeof w === 'number' && w >= 0 && w <= 100));
    return ok ? list : null;
  };
  return each(raw, (day) => each(day, whole));
}

/** A day's drawn builds of a league, ready to play; null: there's no draw, or this version of the game data can't read all of it. */
export function drawnOn(data: GameData, draws: ArenaDraws | undefined, day: string | null, league: string): (DrawnBuild & { entry: ArenaEntry })[] | null {
  const list = day ? draws?.[day]?.[league] : undefined;
  const read = list?.map((b) => ({ ...b, build: decodeLeagueBuild(data, b.code) }));
  if (!read?.length || read.some((b) => b.build?.league !== league)) return null;
  return read.map(({ build, ...b }) => ({ ...b, entry: build!.entry }));
}

/** The league this many Mythic pieces play in: the only one a ladder build is drawn for. */
export const classOf = (data: GameData, e: Pick<ArenaEntry, 'gear' | 'mythic'>): string | null => {
  const n = mythicPieces(e);
  return data.arena?.leagues.find(({ mythic_gear: [lo, hi] }) => n >= lo && n <= hi)?.id ?? null;
};

/** The build with a league's account: links its stars don't open and blessings too rare for it are left out. Null: it doesn't fit even so. */
export function fitToLeague(data: GameData, league: string, own: ArenaEntry): ArenaEntry | null {
  const limits = limitsOf(data, league)!;
  const links = linkChoices(data, limits, own.hero);
  const e: ArenaEntry = { ...own, links: own.links.filter((l) => links.skills.includes(l)).slice(0, links.open), ...keepSetup(data, limits, own), placements: bought(data, own.placements) };
  return entryIssues(data, limits, e).length || tooDear(data, limits, e) ? null : e;
}

export interface Candidate {
  code: string;
  name: string;
  by?: string;
}

/** The top of a league's weight class, from the ladder's builds, best first. Empty: too few to draw from. Two that are nearly the same count once. */
export function candidatesOf(data: GameData, league: string, ladder: readonly (Omit<Candidate, 'code'> & { entry: ArenaEntry })[]): Candidate[] {
  const { least, top_pct, top_least, top_most } = arenaRules(data).draw;
  const fit: ArenaEntry[] = [];
  const all = ladder.flatMap(({ entry, ...b }): Candidate[] => {
    const e = classOf(data, entry) === league ? fitToLeague(data, league, entry) : null;
    if (!e || fit.some((x) => isSameBuild(data, x, e))) return [];
    fit.push(e);
    return [{ ...b, code: encodeLeagueBuild(league, e) }];
  });
  return all.length < least ? [] : all.slice(0, Math.min(top_most, Math.max(top_least, Math.ceil((all.length * top_pct) / 100))));
}

/** The puzzle out of the candidates once they've fought each other with the league's account (`table`: win shares, 0 to 1). `last`: yesterday's target, not taken again. */
export function drawFrom(data: GameData, seed: string, from: readonly Candidate[], table: readonly (readonly number[])[], last?: string): DrawnBuild[] {
  const { targets, opponents } = arenaRules(data).draw;
  const rng = new Rng(`${seed}|draw`);
  const ratings = ratingsOf(table);
  const best = from.map((_, i) => i).sort((a, b) => ratings[b]! - ratings[a]! || a - b);
  const target = rng.pick(best.filter((i) => from[i]!.code !== last).slice(0, targets))!;
  const rest = best.filter((i) => i !== target);
  const picked = [target, ...(rest.length > opponents ? rng.sample(rest, opponents) : rest)];
  return picked.map((i) => ({ ...from[i]!, wins: picked.map((j) => Math.round(1000 * (i === j ? 0.5 : table[i]![j]!)) / 10) }));
}
