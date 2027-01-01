/**
 * Runs an optimizer generator for the page: in ~40 ms slices so the page stays responsive, with each build's
 * battles sent to the worker pool when there is one (speed-up plan step A1). If the pool fails, the battles run
 * on the page instead, with the same results.
 */
import type { BattleRequest, OptimizeProgress, OptimizeResult } from '../../engine/optimize';
import type { ScoredBattle } from '../../engine/optimizer/score';

interface DriveHooks {
  onProgress?: (p: OptimizeProgress) => void;
  /** Checked after each slice: true ends the run with what it has (onStopped). */
  shouldStop?: () => boolean;
  onStopped?: (p: OptimizeProgress) => void;
  onDone: (r: OptimizeResult) => void;
  onError: (e: Error) => void;
}

type Gen = Generator<OptimizeProgress, OptimizeResult, ScoredBattle[] | undefined>;

export function driveOptimizer(gen: Gen, battles: ((r: BattleRequest) => Promise<ScoredBattle[]>) | null, hooks: DriveHooks, sliceMs = 40): void {
  let sent: ScoredBattle[] | undefined;
  let useWorkers = !!battles;
  const step = () => {
    try {
      const until = performance.now() + sliceMs;
      let r = gen.next(sent);
      sent = undefined;
      while (!r.done && !(useWorkers && r.value.request) && performance.now() < until) r = gen.next();
      if (r.done) return hooks.onDone(r.value);
      hooks.onProgress?.(r.value);
      if (hooks.shouldStop?.()) return hooks.onStopped?.(r.value);
      if (useWorkers && r.value.request && battles) {
        battles(r.value.request).then(
          (res) => {
            sent = res;
            step();
          },
          () => {
            // Workers failed: answer nothing, so the generator runs this build's battles itself (and every later one).
            useWorkers = false;
            step();
          },
        );
        return;
      }
      setTimeout(step, 0);
    } catch (e) {
      hooks.onError(e instanceof Error ? e : new Error(String(e)));
    }
  };
  setTimeout(step, 0);
}
