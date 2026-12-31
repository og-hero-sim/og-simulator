/**
 * One placement or arena puzzle worked out in a program of its own (started by puzzle-runner.ts), so the bot keeps answering
 * while the server's one slow core fights. Reads a Job as its argument, sends back a JobResult.
 */
import { readFileSync } from 'node:fs';
import { setPriority } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { GameData } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { ARENA_CODE, decodeArena, decodeEntry, encodeArena } from '../../src/engine/arena/code';
import { shownRating } from '../../src/engine/arena/groups';
import { RANDOM, isSameBuild, leagueList, leagueRatings } from '../../src/engine/arena/league';
import { type ArenaPuzzle, arenaBuildsOn, arenaDailySeed, arenaPuzzle, arenaScore, arenaSeedParts, buildName } from '../../src/engine/arena/puzzle';
import type { ArenaDraws } from '../../src/engine/arena/draw';
import { arenaFile, withPlayers } from '../../src/engine/arena/standings';
import type { Slot } from '../../src/engine/enhanced';
import { decodePuzzle, encodePuzzle } from '../../src/engine/placement/code';
import { type Puzzle, makePuzzle } from '../../src/engine/placement/puzzle';
import { SLOT_FIGHTS, optimizePuzzle, puzzleResult, puzzleScore, slotsFor } from '../../src/engine/placement/score';

export interface Job {
  gameDataDir: string;
  /** A player's arrangement to score, or a seed to describe the puzzle. */
  code?: string;
  seed?: string;
  /** A day: describes that day's arena puzzle of every league. */
  arenaDay?: string;
  /** Arena: the days' puzzles that came out of the build ladder. */
  draws?: ArenaDraws;
  /** Arena: adds these players' builds (their codes) to their leagues, from a day on. Nothing is written: `joined` has the new file. */
  arenaJoin?: { today: string; from: string; players: { code: string; by: string }[] };
  /** Arena: other players' builds of the same puzzle, first one first (their codes). */
  seen?: string[];
  /** With a seed: also work out Optimize's arrangement, so the first entry doesn't wait for it. */
  search?: boolean;
  /** Which fights count. The player never sees it. */
  seedBase: number;
  fights: number;
  /** For an arena entry: how many % of the page's fights. */
  fightsPct?: number;
  /** Optimize's arrangement when it's known already (as a code): that search is the slow part. */
  optimized?: string | null;
}

export interface PuzzleFacts {
  seed: string;
  goal: Puzzle['goal'] | 'arena';
  hero: string;
  /** Null for the target dummy. */
  opponent: string | null;
}

/** A league's arena puzzle. */
export interface ArenaFacts {
  seed: string;
  league: string;
  leagueName: string;
  target: string;
}

/** How an arena entry did. */
export interface ArenaResult extends ArenaFacts {
  /** Fights won, 0 to 1: against the target, and on average against the league's other builds. */
  won: number;
  others: number;
  /** The same build as one of the league's (its name), or as one of `seen` (its place in there). */
  same: { league: string } | { seen: number } | null;
}

export interface ArenaJoined {
  /** data/arena_builds.yaml as it was here, and as it should become. */
  before: string;
  after: string;
  /** The players' builds that made it into their league. */
  builds: { by: string; league: string; name: string; rating: number }[];
}

export type JobResult =
  | { ok: true; puzzle: PuzzleFacts; score: number | null; /** The arrangement, always written the same way. */ code: string | null; optimized: string | null; arena?: ArenaResult; /** For `arenaDay`. */ leagues?: ArenaFacts[]; joined?: ArenaJoined }
  | { ok: false; why: 'unreadable' | 'changed' | 'does_not_fit' };

const arenaFacts = (p: ArenaPuzzle): ArenaFacts => ({ seed: p.seed, league: p.league, leagueName: p.limits.name, target: p.target.name });

function runArena(data: GameData, job: Job, code: string): JobResult {
  const read = decodeArena(data, code, job.draws);
  if (!read.ok) return { ok: false, why: read.why };
  const { puzzle: p, entry } = read;
  const s = arenaScore(data, p, entry, job.seedBase, job.fightsPct);
  const known = [p.target, ...p.others].find((r) => isSameBuild(data, r.entry, entry));
  const seen = (job.seen ?? []).findIndex((c) => {
    const other = decodeEntry(ARENA_CODE.exec(c)?.[0].split('.')[3] ?? '');
    return !!other && isSameBuild(data, other, entry);
  });
  const arena: ArenaResult = { ...arenaFacts(p), won: s.target, others: s.field, same: known ? { league: known.name } : seen >= 0 ? { seen } : null };
  return { ok: true, puzzle: { seed: p.seed, goal: 'arena', hero: data.heroes.get(entry.hero)?.name ?? entry.hero, opponent: p.target.name }, score: s.score, code: encodeArena(p, entry), optimized: null, arena };
}

function joinArena(data: GameData, job: Job, add: NonNullable<Job['arenaJoin']>): JobResult {
  const players = add.players.flatMap(({ code, by }) => {
    const [, seed, , build] = ARENA_CODE.exec(code)?.[0].split('.') ?? [];
    const entry = build ? decodeEntry(build) : null;
    const league = seed && arenaSeedParts(seed)?.league;
    return entry && league ? [{ league, entry, by }] : [];
  });
  const leagues = leagueList(data).filter((l) => l.id !== RANDOM);
  const builds = leagues.flatMap(({ id }) => {
    const mine = players.filter((p) => p.league === id);
    return mine.length ? withPlayers(data, id, mine) : data.arena_builds.filter((b) => b.league === id);
  });
  const before = readFileSync(join(job.gameDataDir, 'arena_builds.yaml'), 'utf8');
  const had = new Set(data.arena_builds.map((b) => b.bag.join()));
  const joined: ArenaJoined = {
    before,
    after: arenaFile(before, builds, { from: add.from, before: arenaBuildsOn(data, add.today) }),
    builds: leagues.flatMap(({ id, name }) => {
      const mine = builds.filter((b) => b.league === id);
      const ratings = leagueRatings(mine);
      return mine.flatMap((b, i) => (b.by && !had.has(b.bag.join()) ? [{ by: b.by, league: name, name: buildName(data, b), rating: shownRating(ratings[i]!) }] : []));
    }),
  };
  return { ok: true, puzzle: { seed: add.from, goal: 'arena', hero: '', opponent: null }, score: null, code: null, optimized: null, joined };
}

export function runJob(data: GameData, job: Job): JobResult {
  const facts = (p: Puzzle): PuzzleFacts => {
    const nameOf = (id: string) => data.heroes.get(id)?.name ?? id;
    return { seed: p.seed, goal: p.goal, hero: nameOf(p.layout.hero!), opponent: p.opponent ? p.opponent.name : null };
  };
  if (job.arenaJoin) return joinArena(data, job, job.arenaJoin);
  if (job.arenaDay !== undefined) {
    const leagues = leagueList(data).flatMap((l) => arenaPuzzle(data, arenaDailySeed(l.id, job.arenaDay!), job.draws) ?? []).map(arenaFacts);
    return { ok: true, puzzle: { seed: job.arenaDay, goal: 'arena', hero: '', opponent: null }, score: null, code: null, optimized: null, leagues };
  }
  if (job.code !== undefined && /oga1\./i.test(job.code)) return runArena(data, job, job.code);
  const search = (p: Puzzle): { placements: ReadonlyArray<Puzzle['layout']['placements'][number]>; slots: Slot[] } => {
    const g = optimizePuzzle(data, p);
    let r = g.next();
    while (!r.done) r = g.next();
    const { placements } = r.value.best;
    const pick = slotsFor(data, p, placements);
    let s = pick.next();
    while (!s.done) s = pick.next(s.value.map((slots) => puzzleResult(data, p, placements, { fights: SLOT_FIGHTS, slots })));
    return { placements, slots: s.value };
  };
  const codeOf = (p: Puzzle, a: { placements: ReadonlyArray<Puzzle['layout']['placements'][number]>; slots: Slot[] }) => encodePuzzle(data, p, a.placements, a.slots);
  if (job.code === undefined) {
    const p = makePuzzle(data, job.seed!);
    return { ok: true, puzzle: facts(p), score: null, code: null, optimized: job.search ? codeOf(p, search(p)) : null };
  }
  const read = decodePuzzle(data, job.code);
  if (!read.ok) return read;
  const { puzzle } = read;
  const known = job.optimized ? decodePuzzle(data, job.optimized) : null;
  const best = known?.ok && known.puzzle.seed === puzzle.seed ? known : search(puzzle);
  // The same fights for both, so luck doesn't decide.
  const fights = { fights: job.fights, seedBase: job.seedBase };
  const score = puzzleScore(puzzle, puzzleResult(data, puzzle, read.placements, { ...fights, slots: read.slots }), puzzleResult(data, puzzle, best.placements, { ...fights, slots: best.slots }));
  return { ok: true, puzzle: facts(puzzle), score, code: codeOf(puzzle, read), optimized: codeOf(puzzle, best) };
}

if (process.send && process.argv[1] === fileURLToPath(import.meta.url)) {
  setPriority(10);
  const job = JSON.parse(process.argv[2]!) as Job;
  process.send(runJob(loadGameDataFromDir(job.gameDataDir).data, job), undefined, undefined, () => process.disconnect?.());
}
