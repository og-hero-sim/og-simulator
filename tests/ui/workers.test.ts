/**
 * The Web Worker pool (speed-up plan step A1): work split between workers gives exactly what one thread gives.
 * In-process stand-in workers run the same handler as the page's real workers.
 */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { combineMonteCarlo, runMonteCarlo, runMonteCarloPart, splitRuns } from '../../src/engine/combat/montecarlo';
import { readDataDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { type OptimizeOptions, type OptimizeResult, optimizeStaged } from '../../src/engine/optimize';
import { catalogFrom, findBags, recognizeItems } from '../../src/engine/screenshot';
import { type EnginePort, EnginePool, localPort, workerCount } from '../../src/ui/workers/pool';
import { driveOptimizer } from '../../src/ui/workers/drive';
import { loadInputs } from '../../tools/bench/bench';
import { DATA, readPng, spriteLoader } from '../screenshot-helpers';

const { data, profile, layout, enemies, opponents } = loadInputs();
const files = readDataDir(DATA);
const pool = (n: number) => {
  const p = new EnginePool(Array.from({ length: n }, localPort));
  p.setData(files);
  return p;
};
/** New items the optimizer adds get ids from a counter shared by every run in this process. */
const same = (x: unknown) => JSON.stringify(x).replace(/#opt\d+/g, '#opt');

describe('splitting work', () => {
  it('splits runs into near-equal shares that cover every run once', () => {
    expect(splitRuns(10, 3)).toEqual([[0, 4], [4, 3], [7, 3]]);
    expect(splitRuns(2, 8)).toEqual([[0, 1], [1, 1]]);
    expect(splitRuns(5, 1)).toEqual([[0, 5]]);
  });

  it('joins Monte Carlo shares, in any order, into the one-thread result', () => {
    const lo = buildLoadout(data, profile, layout);
    const whole = runMonteCarlo(lo, enemies, 12, { seed: 3 });
    const parts = [runMonteCarloPart(lo, enemies, 7, 5, { seed: 3 }), runMonteCarloPart(lo, enemies, 0, 7, { seed: 3 })];
    expect(JSON.stringify(combineMonteCarlo(parts))).toBe(JSON.stringify(whole));
  });

  it('uses one worker per core but one, from 1 to 8', () => {
    expect(workerCount(4)).toBe(3);
    expect(workerCount(1)).toBe(1);
    expect(workerCount(32)).toBe(8);
  });
});

describe('the worker pool', () => {
  it('runs a Monte Carlo over 3 workers with the same result as one thread', async () => {
    const lo = buildLoadout(data, profile, layout);
    const got = await pool(3).monteCarlo(lo, enemies, 9, { seed: 11 });
    expect(JSON.stringify(got)).toBe(JSON.stringify(runMonteCarlo(lo, enemies, 9, { seed: 11 })));
  });

  it('scores the optimizer’s builds over the workers and finds the same builds as one thread', async () => {
    const o: OptimizeOptions = { seeds: 2, iterations: 4, shieldWeight: 50, allowItemChanges: true, valueBudget: 1000, temperature: 0, seedBase: 1, searchSeed: 7 };
    const plan = { first: 'parallel' as const, a: 2, b: 0 };
    const g = optimizeStaged(data, profile, layout, opponents, o, plan);
    let r = g.next();
    while (!r.done) r = g.next();
    const plain = r.value;

    const p = pool(3);
    const key = p.startOptimize({ opponents, opts: { mode: o.mode, durationS: o.durationS } });
    const viaPool = await new Promise<OptimizeResult>((resolve, reject) =>
      driveOptimizer(optimizeStaged(data, profile, layout, opponents, o, plan), (req) => p.battles(key, req), { onDone: resolve, onError: reject }),
    );
    expect(same(viaPool)).toBe(same(plain));
  });

  it('runs the battles on the page when the workers fail, with the same builds', async () => {
    const o: OptimizeOptions = { seeds: 1, iterations: 2, shieldWeight: 50, allowItemChanges: true, valueBudget: 1000, temperature: 0, seedBase: 1, searchSeed: 3 };
    const plan = { first: 'parallel' as const, a: 1, b: 0 };
    const g = optimizeStaged(data, profile, layout, opponents, o, plan);
    let r = g.next();
    while (!r.done) r = g.next();

    const dead: EnginePort = { onmessage: null, onerror: null, postMessage() { setTimeout(() => dead.onerror?.(new Error('crashed')), 0); } };
    const p = new EnginePool([dead]);
    p.setData(files);
    const key = p.startOptimize({ opponents, opts: {} });
    const got = await new Promise<OptimizeResult>((resolve, reject) =>
      driveOptimizer(optimizeStaged(data, profile, layout, opponents, o, plan), (req) => p.battles(key, req), { onDone: resolve, onError: reject }),
    );
    expect(p.broken).toBe(true);
    expect(same(got)).toBe(same(r.value));
  });

  it('reads a screenshot over 3 workers with the same items as one thread', async () => {
    const catalog = catalogFrom([...data.items.values(), ...data.gear.values()], spriteLoader());
    const img = readPng(join(import.meta.dirname, '..', 'fixtures', 'screenshots', 'sim-small.png'));
    const bag = findBags(img)[0]!;
    const progress: number[] = [];
    const got = await pool(3).recognize(img, bag, catalog, { spriteScale: bag.spriteScale }, (p) => progress.push(p));
    expect(got).toEqual(recognizeItems(img, bag, catalog, { spriteScale: bag.spriteScale }));
    expect(got.length).toBeGreaterThan(0);
    expect(progress.at(-1)).toBe(1);
  }, 120_000);
});
