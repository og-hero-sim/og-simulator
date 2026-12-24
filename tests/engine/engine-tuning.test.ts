/** Speed-up plan A3: the tuned battle loop gives the same battles; a battle without a breakdown differs only there. */
import { describe, expect, it } from 'vitest';
import { runBattle } from '../../src/engine/combat/battle';
import { runMonteCarlo } from '../../src/engine/combat/montecarlo';
import type { Combatant } from '../../src/engine/combat/types';
import { buildLoadout } from '../../src/engine/loadout';
import type { StatusData } from '../../src/engine/model';
import { hasBehaviour, statusPct } from '../../src/engine/statuses/runtime';
import { loadInputs } from '../../tools/bench/bench';

describe('battles without a breakdown', () => {
  const { data, profile, layout, opponents } = loadInputs();
  const lo = buildLoadout(data, profile, layout);
  it('are the same battles, with an empty trace', () => {
    for (const o of opponents)
      for (const seed of [1, 2]) {
        const full = runBattle(lo, o.enemy, { seed });
        const bare = runBattle(lo, o.enemy, { seed, trace: false });
        expect(full.trace.length).toBeGreaterThan(0);
        expect(bare.trace).toEqual([]);
        expect({ ...bare, trace: [] }).toEqual({ ...full, trace: [] });
      }
  });
  it('Monte Carlo keeps the sample battle’s breakdown', () => {
    expect(runMonteCarlo(lo, opponents[2]!.enemy, 3, { seed: 4 }).sample.trace.length).toBeGreaterThan(0);
  });
});

describe('status totals by behaviour', () => {
  const defs = new Map<string, StatusData>([
    ['a', { behaviour: 'haste', pct_per_stack: 2 } as StatusData],
    ['b', { behaviour: 'haste', pct_per_stack: 0.1 } as StatusData],
    ['c', { behaviour: 'stun' } as StatusData],
  ]);
  const holder = (st: [string, number][]) => ({ statuses: new Map(st.map(([id, n]) => [id, { stacks: n, inflicter: 'player', timed: [] }])) }) as unknown as Combatant;
  it('adds pct × stacks over every status with that behaviour, in the holder’s order', () => {
    expect(statusPct(holder([]), defs, 'haste')).toBe(0);
    expect(statusPct(holder([['b', 3]]), defs, 'haste')).toBe(3 * 0.1);
    expect(statusPct(holder([['b', 3], ['a', 5]]), defs, 'haste')).toBe(0 + 3 * 0.1 + 5 * 2);
    expect(hasBehaviour(holder([['a', 1]]), defs, 'stun')).toBe(false);
    expect(hasBehaviour(holder([['a', 1], ['c', 1]]), defs, 'stun')).toBe(true);
  });
});

describe('screenshot templates', () => {
  it('are reused by a second reading, which finds the same items', async () => {
    const { join } = await import('node:path');
    const { catalogFrom, findBags, recognizeItems } = await import('../../src/engine/screenshot');
    const { readPng, spriteLoader } = await import('../screenshot-helpers');
    const { data } = loadInputs();
    const catalog = catalogFrom([...data.items.values(), ...data.gear.values()], spriteLoader());
    const img = readPng(join(import.meta.dirname, '..', 'fixtures', 'screenshots', 'sim-small.png'));
    const bag = findBags(img)[0]!;
    const t0 = performance.now();
    const first = recognizeItems(img, bag, catalog, { spriteScale: bag.spriteScale });
    const t1 = performance.now();
    const second = recognizeItems(img, bag, catalog, { spriteScale: bag.spriteScale });
    const t2 = performance.now();
    expect(second).toEqual(first);
    expect(first.length).toBeGreaterThan(0);
    expect(t2 - t1).toBeLessThan(t1 - t0);
  }, 120_000);
});
