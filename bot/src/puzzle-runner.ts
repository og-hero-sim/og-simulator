/** Starts puzzle-job.ts, one at a time. */
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { ArenaDraws } from '../../src/engine/arena/draw';
import { ARENA_CODE } from '../../src/engine/arena/code';
import { arenaSeedParts } from '../../src/engine/arena/puzzle';
import type { Job, JobResult } from './puzzle-job';

export type RunPuzzle = (job: Omit<Job, 'gameDataDir'>) => Promise<JobResult>;

const FILE = fileURLToPath(new URL('./puzzle-job.ts', import.meta.url));

export function puzzleRunner(gameDataDir: string, timeoutMs: number): RunPuzzle {
  let last: Promise<unknown> = Promise.resolve();
  const start = (job: Omit<Job, 'gameDataDir'>) =>
    new Promise<JobResult>((done, fail) => {
      const child = fork(FILE, [JSON.stringify({ ...job, gameDataDir })], { timeout: timeoutMs, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
      let result: JobResult | null = null;
      let said = '';
      child.stderr!.on('data', (d: Buffer) => (said = (said + d).slice(-2000)));
      child.on('message', (m) => (result = m as JobResult));
      child.on('error', fail);
      child.on('close', (code, signal) => (result ? done(result) : fail(new Error(signal ? 'scoring a puzzle took too long' : `scoring a puzzle stopped with ${code}: ${said.trim().split('\n').at(-1) ?? ''}`))));
    });
  return (job) => {
    const next = last.then(() => start(job));
    last = next.catch(() => {});
    return next;
  };
}

/** Gives an arena job the day's draw it needs, and only that one: a job travels as an argument, which can't be long. */
export const withDraws = (run: RunPuzzle, draws: () => ArenaDraws): RunPuzzle => (job) => {
  const seed = ARENA_CODE.exec((job.code ?? '').trim().toLowerCase().replace(/^.*?oga1\./s, 'OGA1.'))?.[0].split('.')[1];
  const day = job.arenaDay ?? (seed && arenaSeedParts(seed)?.day);
  const mine = day ? draws()[day] : undefined;
  return run(mine ? { ...job, draws: { [day!]: mine } } : job);
};
