/**
 * The build ladder (the owner, 2026-12-30: "make it a system where each build fights each other some 50 to 100 times on the server
 * and this live updates 24/7 when we add new builds"): the Discord bot fights every pair (bot/src/ladder.ts) and publishes one
 * file; the site only shows it. This is that file, and how the ratings come out of the fights.
 */
import type { GameData } from '../loader';
import { type OwnBuild, decodeOwnBuild } from './account';
import { type ArenaDraws, readDraws } from './draw';
import { eloOf } from './elo';
import { costOf } from './realism';

interface LadderBuild {
  /** The whole build with its stars, rarities and weapon level (account.ts). */
  code: string;
  name: string;
  by?: string;
  /** Chess Elo (elo.ts), the best around 2500; null while there's nobody to fight. */
  rating: number | null;
  /** % won against each build of the list, in its order (50 against itself). */
  wins: number[];
  /** What the shop asks for it (realism.ts), worked out on the server: it takes seconds. */
  cost?: number;
  max?: number;
  achievable?: number;
  /** What kind of build it is (kinds.ts), from its fights on the server. */
  kinds?: string[];
}

/**
 * One list for everyone (the owner, 2026-12-30: "You need to merge the 3 catalogues ... and just score each build"): strong and weak
 * accounts fight each other, with HP, ATK and Block as their gear gives them (account.ts).
 */
export interface LadderFile {
  v: 2;
  /** When the results last changed. */
  updated: string;
  /** The most fights per matchup. */
  fights: number;
  /** Best first. */
  builds: LadderBuild[];
  /** New builds that haven't fought everyone yet: not in the list. */
  waiting: number;
  /** Matchups still to fight, also ones fought again after an update of the simulator. */
  left: number;
  /** How many of those are fought again because an update changed fights. */
  again?: number;
  /** About how many minutes they all take. */
  minutes?: number;
  /** The arena puzzles drawn from the ladder, of the last days, today and (in the evening) tomorrow. */
  days?: ArenaDraws;
}

/** Ratings and order (best first) from a table of win shares (0 to 1), row against column. The ratings are worked out from all results together (elo.ts), so one new build moves everyone it should. */
export function rankTable(table: readonly (readonly number[])[]): { order: number[]; ratings: (number | null)[] } {
  const at = table.length > 1 ? eloOf(table) : table.map(() => null);
  const order = at.map((_, i) => i).sort((a, b) => (at[b] ?? 0) - (at[a] ?? 0) || a - b);
  return { order, ratings: at.map((x) => (x === null ? null : Math.round(x))) };
}

const isNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isText = (x: unknown): x is string => typeof x === 'string';

/** The published file as it came over the internet; null when it isn't one. Builds that aren't whole are left out, with their column. */
export function readLadder(raw: unknown): LadderFile | null {
  const f = raw as LadderFile | null;
  if (!f || f.v !== 2 || !isText(f.updated) || !isNumber(f.fights) || !Array.isArray(f.builds) || !isNumber(f.waiting) || !isNumber(f.left)) return null;
  const some = (x: unknown) => (isNumber(x) ? x : undefined);
  const whole = (b: LadderBuild) => !!b && isText(b.code) && isText(b.name) && (b.rating === null || isNumber(b.rating)) && Array.isArray(b.wins) && b.wins.length === f.builds.length && b.wins.every(isNumber);
  const builds = keepBuilds(f.builds, whole).map((b) => ({ ...b, kinds: Array.isArray(b.kinds) ? b.kinds.filter(isText) : [] }));
  return { ...f, again: some(f.again), minutes: some(f.minutes), builds, days: readDraws(f.days) };
}

function keepBuilds(builds: LadderBuild[], keep: (b: LadderBuild) => boolean): LadderBuild[] {
  const stays = builds.map(keep);
  return stays.every(Boolean) ? builds : builds.filter((_, i) => stays[i]).map((b) => ({ ...b, wins: b.wins.filter((_, j) => stays[j]) }));
}

export interface ShownBuild extends LadderBuild, OwnBuild {
  /** Its place by rating, from 1: it stays when the list is sorted or searched. */
  place: number;
  /** Its place in everyone's `wins`. */
  at: number;
}

/** The builds with everything in them, and their cost by today's rules (the server's can be from before an update). One this version of the site can't read (an item it doesn't have yet) is left out. */
export function ladderBuilds(data: GameData, f: Pick<LadderFile, 'builds'>): ShownBuild[] {
  const read = new Map(f.builds.map((b) => [b.code, decodeOwnBuild(data, b.code)] as const));
  return keepBuilds(f.builds, (b) => !!read.get(b.code)).map((b, i) => {
    const own = read.get(b.code)!;
    return { ...b, ...own, place: i + 1, at: i, ...(b.cost === undefined ? {} : { cost: costOf(data, own.limits, own.entry) }) };
  });
}
