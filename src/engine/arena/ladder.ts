/**
 * The build ladder (the owner, 2026-12-30: "make it a system where each build fights each other some 50 to 100 times on the server
 * and this live updates 24/7 when we add new builds"): the Discord bot fights every pair (bot/src/ladder.ts) and publishes one
 * file; the site only shows it. This is that file, and how the ratings come out of the fights.
 */
import type { GameData } from '../loader';
import { decodeLeagueBuild } from './code';
import { ratingsOf, shownRating } from './groups';
import type { ArenaEntry } from './league';

export interface LadderBuild {
  /** OGL1 code: the whole build and its league. */
  code: string;
  name: string;
  by?: string;
  /** 0 to 1000; null while there's nobody to fight. */
  rating: number | null;
  /** % won against each build of the list, in its order (50 against itself). */
  wins: number[];
  /** What the shop asks for it (realism.ts), worked out on the server: it takes seconds. */
  cost?: number;
  max?: number;
  achievable?: number;
}

export interface LadderLeague {
  league: string;
  /** Best first. */
  builds: LadderBuild[];
  /** New builds that haven't fought everyone yet: not in the list. */
  waiting: number;
  /** Matchups still to fight, also ones fought again after an update of the simulator. */
  left: number;
}

export interface LadderFile {
  v: 1;
  /** When the results last changed. */
  updated: string;
  /** The most fights per matchup. */
  fights: number;
  leagues: LadderLeague[];
}

/** Ratings and order (best first) from a table of win shares (0 to 1), row against column. The ratings go round until nothing moves (groups.ts), so one new build moves everyone it should. */
export function rankTable(table: readonly (readonly number[])[]): { order: number[]; ratings: (number | null)[] } {
  const at = table.length > 1 ? ratingsOf(table) : table.map(() => null);
  const order = at.map((_, i) => i).sort((a, b) => (at[b] ?? 0) - (at[a] ?? 0) || a - b);
  return { order, ratings: at.map((x) => (x === null ? null : shownRating(x))) };
}

const isNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isText = (x: unknown): x is string => typeof x === 'string';

/** The published file as it came over the internet; null when it isn't one. Builds that aren't whole are left out, with their column. */
export function readLadder(raw: unknown): LadderFile | null {
  const f = raw as LadderFile | null;
  if (!f || f.v !== 1 || !isText(f.updated) || !isNumber(f.fights) || !Array.isArray(f.leagues)) return null;
  const leagues = f.leagues.filter((l) => l && isText(l.league) && Array.isArray(l.builds) && isNumber(l.waiting) && isNumber(l.left));
  return { ...f, leagues: leagues.map((l) => keepBuilds(l, (b) => !!b && isText(b.code) && isText(b.name) && (b.rating === null || isNumber(b.rating)) && Array.isArray(b.wins) && b.wins.length === l.builds.length && b.wins.every(isNumber))) };
}

function keepBuilds(l: LadderLeague, keep: (b: LadderBuild) => boolean): LadderLeague {
  const stays = l.builds.map(keep);
  return { ...l, builds: l.builds.filter((_, i) => stays[i]).map((b) => ({ ...b, wins: b.wins.filter((_, j) => stays[j]) })) };
}

export interface ShownBuild extends LadderBuild {
  entry: ArenaEntry;
}

/** A league's builds with everything in them. One this version of the site can't read (an item it doesn't have yet) is left out. */
export function ladderBuilds(data: GameData, l: LadderLeague): ShownBuild[] {
  const entries = new Map(l.builds.map((b) => [b.code, decodeLeagueBuild(data, b.code)] as const));
  return keepBuilds(l, (b) => entries.get(b.code)?.league === l.league).builds.map((b) => ({ ...b, entry: entries.get(b.code)!.entry }));
}
