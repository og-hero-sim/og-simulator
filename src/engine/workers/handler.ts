/**
 * The engine side of the Web Worker pool (speed-up plan step A1): one worker's state and what it does with each
 * message. Plain engine code with no browser APIs, so tests run it in-process and the page's worker
 * (src/ui/workers/engine.worker.ts) only wires it to `postMessage`.
 *
 * Every job is a share of a bigger one (some Monte Carlo runs, some of a build's battles, some sprite variants);
 * the pool joins the shares so the result is exactly what one thread would have got.
 */
import type { BattleOptions } from '../combat/battle';
import { type MonteCarloPart, runMonteCarloPart } from '../combat/montecarlo';
import type { EnemyInput } from '../combat/enemy';
import { type GameData, type SourceFile, loadGameData } from '../loader';
import { buildLoadout } from '../loadout';
import type { LayoutData, Profile } from '../model';
import { type BattleRequest, type OptimizeOptions, runRequest } from '../optimize';
import type { ScoredBattle } from '../optimizer/score';
import { type CatalogItem, type FoundMatch, type Grid, type MatchOptions, type RgbaImage, collectMatches } from '../screenshot';

export interface OptimizeContext {
  opponents: { enemy: EnemyInput[] }[];
  opts: Pick<OptimizeOptions, 'mode' | 'durationS'>;
}

export type EngineJob =
  | { type: 'data'; version: number; files: SourceFile[] }
  | { type: 'monteCarlo'; profile: Profile; layout: LayoutData; enemy: EnemyInput | EnemyInput[]; from: number; count: number; opts: Omit<BattleOptions, 'log'> }
  | { type: 'context'; key: number; context: OptimizeContext }
  | { type: 'battles'; key: number; request: BattleRequest; from: number; to: number }
  | { type: 'catalog'; version: number; catalog: CatalogItem[] }
  | { type: 'match'; img: RgbaImage; grid: Grid; opts: Partial<MatchOptions>; from: number; to: number };

export type EngineAnswer = null | MonteCarloPart | ScoredBattle[] | FoundMatch[];

/** Sent to the page: an answer, a failure, or (matching) how far along it is, 0–1. */
export type EngineMessage = { id: number; value: EngineAnswer } | { id: number; error: string } | { id: number; progress: number };

export class EngineWorkerState {
  private data: GameData | null = null;
  /** Files sent but not read yet: read when the first job needs them. */
  private files: SourceFile[] | null = null;
  private dataVersion = -1;
  private catalog: CatalogItem[] = [];
  private catalogVersion = -1;
  private contexts = new Map<number, OptimizeContext>();

  private game(): GameData {
    if (this.files) {
      this.data = loadGameData(this.files).data;
      this.files = null;
    }
    if (!this.data) throw new Error('The worker has no game data yet.');
    return this.data;
  }

  /** Reads data sent but not read yet (a real worker does this right away, while it waits for work). */
  warm(): void {
    try {
      this.game();
    } catch {
      // No data yet: nothing to do.
    }
  }

  run(job: EngineJob, onProgress?: (done: number) => void): EngineAnswer {
    switch (job.type) {
      case 'data': {
        if (job.version === this.dataVersion) return null;
        this.files = job.files;
        this.data = null;
        this.dataVersion = job.version;
        this.contexts.clear();
        return null;
      }
      case 'monteCarlo':
        return runMonteCarloPart(buildLoadout(this.game(), job.profile, job.layout), job.enemy, job.from, job.count, job.opts);
      case 'context':
        // One optimizer run at a time per page: older contexts are dropped.
        this.contexts.clear();
        this.contexts.set(job.key, job.context);
        return null;
      case 'battles': {
        const ctx = this.contexts.get(job.key);
        if (!ctx) throw new Error('The worker has no optimizer run to score for.');
        return runRequest(this.game(), job.request, ctx.opponents, ctx.opts, job.from, job.to);
      }
      case 'catalog':
        if (job.version !== this.catalogVersion) {
          this.catalog = job.catalog;
          this.catalogVersion = job.version;
        }
        return null;
      case 'match':
        return collectMatches(job.img, job.grid, this.catalog, job.opts, job.from, job.to, onProgress);
    }
  }

  /** One message in, the messages to send back out (progress, then the answer or the error). */
  handle(id: number, job: EngineJob, send: (m: EngineMessage) => void): void {
    try {
      let last = 0;
      const value = this.run(job, (p) => {
        const now = Date.now();
        if (now - last < 50) return;
        last = now;
        send({ id, progress: p });
      });
      send({ id, value });
    } catch (e) {
      send({ id, error: e instanceof Error ? e.message : String(e) });
    }
  }
}
