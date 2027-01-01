/**
 * The Web Worker pool (speed-up plan step A1): spreads Monte Carlo runs, the optimizer's battles and screenshot
 * matching over the CPU's cores, so they run several times faster and the page stays responsive.
 *
 * Each worker keeps its own copy of the game data (sent once per data change). Work is split into shares and the
 * shares joined in order, so results are exactly what one thread gives, whatever the number of workers.
 * Without Web Workers (tests, very old browsers) the same code runs on the page, in one share.
 */
import { type MonteCarloResult, combineMonteCarlo, splitRuns, type MonteCarloPart } from '../../engine/combat/montecarlo';
import type { BattleOptions } from '../../engine/combat/battle';
import type { EnemyInput } from '../../engine/combat/enemy';
import type { SourceFile } from '../../engine/loader';
import type { Loadout } from '../../engine/loadout';
import type { BattleRequest } from '../../engine/optimize';
import type { ScoredBattle } from '../../engine/optimizer/score';
import { type CatalogItem, type Grid, type MatchOptions, type Recognized, type RgbaImage, type FoundMatch, pickMatches, variantCount } from '../../engine/screenshot';
import { type EngineAnswer, type EngineJob, type EngineMessage, EngineWorkerState, type OptimizeContext } from '../../engine/workers/handler';

/** What the pool needs from a worker (a real Worker, or an in-process stand-in). */
export interface EnginePort {
  postMessage(message: { id: number; job: EngineJob }): void;
  onmessage: ((e: { data: EngineMessage }) => void) | null;
  /** A real worker whose script failed to load or crashed. */
  onerror?: ((e: unknown) => void) | null;
  terminate?(): void;
}

/** A stand-in worker that runs on the page (one message at a time, after the current task). */
export function localPort(): EnginePort {
  const state = new EngineWorkerState();
  const port: EnginePort = {
    onmessage: null,
    postMessage({ id, job }) {
      setTimeout(() => state.handle(id, job, (m) => port.onmessage?.({ data: m })), 0);
    },
  };
  return port;
}

interface Pending {
  resolve: (v: EngineAnswer) => void;
  reject: (e: Error) => void;
  onProgress?: (p: number) => void;
}

export class EnginePool {
  private readonly ports: EnginePort[];
  private nextId = 1;
  private pending = new Map<number, Pending>();
  files: readonly SourceFile[] | null = null;
  private dataVersion = 0;
  private catalog: readonly CatalogItem[] | null = null;
  private catalogVersion = 0;
  private contextKey = 0;

  constructor(ports: EnginePort[]) {
    if (ports.length === 0) throw new Error('A worker pool needs at least one worker.');
    this.ports = ports;
    for (const p of ports) {
      p.onmessage = (e) => this.receive(e.data);
      p.onerror = () => this.fail('A worker stopped working.');
    }
  }

  /** Broken (a worker failed): every job waiting fails, and callers fall back to running on the page. */
  broken = false;

  private fail(why: string) {
    this.broken = true;
    for (const p of this.pending.values()) p.reject(new Error(why));
    this.pending.clear();
  }

  get size(): number {
    return this.ports.length;
  }

  private receive(m: EngineMessage) {
    const p = this.pending.get(m.id);
    if (!p) return;
    if ('progress' in m) return void p.onProgress?.(m.progress);
    this.pending.delete(m.id);
    if ('error' in m) p.reject(new Error(m.error));
    else p.resolve(m.value);
  }

  private send<T extends EngineAnswer>(port: EnginePort, job: EngineJob, onProgress?: (p: number) => void): Promise<T> {
    const id = this.nextId++;
    if (this.broken) return Promise.reject(new Error('The worker pool is broken.'));
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: EngineAnswer) => void, reject, onProgress });
      port.postMessage({ id, job });
    });
  }

  /** The game data every job uses (the files the page loaded, item editor edits included). Sent when it changes. */
  setData(files: readonly SourceFile[]): void {
    if (files === this.files) return;
    this.files = files;
    this.dataVersion++;
    const job: EngineJob = { type: 'data', version: this.dataVersion, files: [...files] };
    // Messages are handled in order, so every later job sees this data.
    for (const p of this.ports) void this.send(p, job).catch(() => {});
  }

  private needData() {
    if (!this.files) throw new Error('The worker pool has no game data yet.');
  }

  /** runMonteCarlo, spread over the workers. The loadout is rebuilt in each from its profile and layout. */
  async monteCarlo(loadout: Loadout, enemy: EnemyInput | EnemyInput[], runs: number, opts: Omit<BattleOptions, 'log'> = {}): Promise<MonteCarloResult> {
    this.needData();
    const shares = splitRuns(runs, this.ports.length);
    const parts = await Promise.all(
      shares.map(([from, count], k) =>
        this.send<MonteCarloPart>(this.ports[k]!, { type: 'monteCarlo', profile: loadout.profile, layout: loadout.layoutData, enemy, from, count, opts }),
      ),
    );
    return combineMonteCarlo(parts);
  }

  /** Starts an optimizer run: its opponents and battle options go to every worker once. Returns the run's key. */
  startOptimize(context: OptimizeContext): number {
    const key = ++this.contextKey;
    for (const p of this.ports) void this.send(p, { type: 'context', key, context }).catch(() => {});
    return key;
  }

  /** One build's battles (an OptimizeProgress.request), spread over the workers; results in job order. */
  async battles(key: number, request: BattleRequest): Promise<ScoredBattle[]> {
    this.needData();
    const shares = splitRuns(request.jobs.length, this.ports.length);
    const parts = await Promise.all(shares.map(([from, count], k) => this.send<ScoredBattle[]>(this.ports[k]!, { type: 'battles', key, request, from, to: from + count })));
    return parts.flat();
  }

  /** recognizeItems, with the sprite variants split between the workers. `onProgress` gets 0–1. */
  async recognize(img: RgbaImage, grid: Grid, catalog: readonly CatalogItem[], opts: Partial<MatchOptions> = {}, onProgress?: (done: number) => void): Promise<Recognized[]> {
    if (catalog !== this.catalog) {
      this.catalog = catalog;
      this.catalogVersion++;
      const job: EngineJob = { type: 'catalog', version: this.catalogVersion, catalog: [...catalog] };
      for (const p of this.ports) void this.send(p, job).catch(() => {});
    }
    const shares = splitRuns(variantCount(catalog), this.ports.length);
    const done = shares.map(() => 0);
    const report = () => onProgress?.(done.reduce((a, d, k) => a + d * shares[k]![1], 0) / Math.max(1, variantCount(catalog)));
    const parts = await Promise.all(
      shares.map(([from, count], k) =>
        this.send<FoundMatch[]>(this.ports[k]!, { type: 'match', img, grid, opts, from, to: from + count }, (p) => {
          done[k] = p;
          report();
        }),
      ),
    );
    onProgress?.(1);
    return pickMatches(parts.flat(), opts);
  }

  terminate(): void {
    for (const p of this.ports) p.terminate?.();
    for (const p of this.pending.values()) p.reject(new Error('The worker pool was stopped.'));
    this.pending.clear();
  }
}

/** Workers for this machine: one per core but one (the page's), at least 1, at most 8. */
export const workerCount = (cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 1) => Math.max(1, Math.min(8, (cores || 2) - 1));

let shared: EnginePool | null = null;

/** The page's pool: real workers where the browser has them, else one stand-in on the page. */
export function enginePool(): EnginePool {
  if (shared?.broken) {
    // Start over on the page, with the data the broken pool had.
    const files = shared.files;
    shared.terminate();
    shared = new EnginePool([localPort()]);
    if (files) shared.setData(files);
  }
  if (shared) return shared;
  if (typeof Worker === 'undefined') return (shared = new EnginePool([localPort()]));
  try {
    const ports = Array.from({ length: workerCount() }, () => new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' }) as unknown as EnginePort);
    shared = new EnginePool(ports);
  } catch {
    shared = new EnginePool([localPort()]);
  }
  return shared;
}
