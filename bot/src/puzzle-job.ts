/**
 * One placement puzzle worked out in a program of its own (started by puzzle-runner.ts), so the bot keeps answering
 * while the server's one slow core fights. Reads a Job as its argument, sends back a JobResult.
 */
import { setPriority } from 'node:os';
import { fileURLToPath } from 'node:url';
import type { GameData } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { decodePuzzle, encodePuzzle } from '../../src/engine/placement/code';
import { type Puzzle, makePuzzle } from '../../src/engine/placement/puzzle';
import { optimizePuzzle, puzzleResult, puzzleScore } from '../../src/engine/placement/score';

export interface Job {
  gameDataDir: string;
  /** A player's arrangement to score, or a seed to describe the puzzle. */
  code?: string;
  seed?: string;
  /** With a seed: also work out Optimize's arrangement, so the first entry doesn't wait for it. */
  search?: boolean;
  /** Which fights count. The player never sees it. */
  seedBase: number;
  fights: number;
  /** Optimize's arrangement when it's known already (as a code): that search is the slow part. */
  optimized?: string | null;
}

export interface PuzzleFacts {
  seed: string;
  goal: Puzzle['goal'];
  hero: string;
  /** Null for the target dummy. */
  opponent: string | null;
}

export type JobResult =
  | { ok: true; puzzle: PuzzleFacts; score: number | null; /** The arrangement, always written the same way. */ code: string | null; optimized: string | null }
  | { ok: false; why: 'unreadable' | 'changed' | 'does_not_fit' };

export function runJob(data: GameData, job: Job): JobResult {
  const facts = (p: Puzzle): PuzzleFacts => {
    const nameOf = (id: string) => data.heroes.get(id)?.name ?? id;
    return { seed: p.seed, goal: p.goal, hero: nameOf(p.layout.hero!), opponent: p.opponent ? p.opponent.name : null };
  };
  const search = (p: Puzzle) => {
    const g = optimizePuzzle(data, p);
    let r = g.next();
    while (!r.done) r = g.next();
    return r.value.best.placements;
  };
  if (job.code === undefined) {
    const p = makePuzzle(data, job.seed!);
    return { ok: true, puzzle: facts(p), score: null, code: null, optimized: job.search ? encodePuzzle(data, p, search(p)) : null };
  }
  const read = decodePuzzle(data, job.code);
  if (!read.ok) return read;
  const { puzzle, placements } = read;
  const known = job.optimized ? decodePuzzle(data, job.optimized) : null;
  const best = known?.ok && known.puzzle.seed === puzzle.seed ? known.placements : search(puzzle);
  // The same fights for both, so luck doesn't decide.
  const fights = { fights: job.fights, seedBase: job.seedBase };
  const score = puzzleScore(puzzle, puzzleResult(data, puzzle, placements, fights), puzzleResult(data, puzzle, best, fights));
  return { ok: true, puzzle: facts(puzzle), score, code: encodePuzzle(data, puzzle, placements), optimized: encodePuzzle(data, puzzle, best) };
}

if (process.send && process.argv[1] === fileURLToPath(import.meta.url)) {
  setPriority(10);
  const job = JSON.parse(process.argv[2]!) as Job;
  process.send(runJob(loadGameDataFromDir(job.gameDataDir).data, job), undefined, undefined, () => process.disconnect?.());
}
