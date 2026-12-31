/** Keeps ladder-job.ts running while there's something to fight, one job at a time. */
import { type ChildProcess, fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ALIVE, type LadderAnswer, type LadderJob } from './ladder-job';

export interface LadderRunner {
  run: (job: LadderJob) => Promise<LadderAnswer>;
  /** Nothing to do: its memory goes back to the server. */
  stop: () => void;
}

const FILE = fileURLToPath(new URL('./ladder-job.ts', import.meta.url));

/** `stuckMs`: a job that shows no sign of life for this long is stopped (it says so after every two battles). */
export function ladderRunner(dataDir: string, cpuPct: number, { stuckMs = 60_000, execArgv = process.execArgv } = {}): LadderRunner {
  let child: ChildProcess | null = null;
  const stop = () => {
    child?.kill('SIGKILL');
    child = null;
  };
  return {
    stop,
    run: (job) =>
      new Promise((done, fail) => {
        const c = (child ??= fork(FILE, [JSON.stringify({ dataDir, cpuPct })], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'], execArgv }));
        const end = (act: () => void) => {
          clearTimeout(timer);
          c.off('message', answered).off('exit', gone).off('error', broke);
          act();
        };
        const answered = (m: unknown) => (m === ALIVE ? void timer.refresh() : end(() => done(m as LadderAnswer)));
        const gone = (code: number | null, signal: string | null) => end(() => ((child = null), fail(new Error(`the ladder's fighter stopped (${signal ?? code})`))));
        const broke = (e: Error) => end(() => (stop(), fail(e)));
        const timer = setTimeout(() => end(() => (stop(), fail(new Error(`no battle finished in ${Math.round(stuckMs / 1000)} seconds`)))), stuckMs);
        c.on('message', answered).on('exit', gone).on('error', broke);
        c.send(job);
      }),
  };
}
