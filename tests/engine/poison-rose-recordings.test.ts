/**
 * Poison and spider eggs as two arena recordings of a Poison Rose show them (2027-01-01).
 * They're readings: a newer recording wins. Then change the rule, this test and "How sure we are" in docs/combat-mechanics.md.
 */
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { runBattle } from '../../src/engine/combat/battle';
import { ENEMY, combatLoadout } from '../combat-fixture';

const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
const EGGS = Array.from({ length: 8 }, (_, x) => `venomous_spider_egg_sack@${x},0`);

/** Every egg's Poison: when it came and how much. */
function hatches(resist: number, seed = 1) {
  const me = combatLoadout(EGGS, 'poison_inflict_increase: 50', data);
  const { log } = runBattle(me, ENEMY({ resistances: { all_debuff_resist: resist } }), { log: true, seed, durationS: 3.5 });
  const poison = log.filter((e) => e.type === 'status' && e.status === 'poison' && e.target === 'enemy' && e.source?.startsWith('venomous_spider_egg_sack'));
  const turned = log.filter((e) => /Mini Venomous Spider/.test(e.detail ?? '') && e.source?.startsWith('venomous_spider_egg_sack'));
  return { stacks: poison.map((e) => e.amount!), times: poison.map((e) => e.t), turned: turned.map((e) => e.t) };
}

describe('Debuff Resist comes off Poison Inflict', () => {
  it('5 Poison with +50% is exactly 6 against 30%, and 5 or 6 (5.5) against 40%', () => {
    expect(new Set(hatches(30).stacks)).toEqual(new Set([6]));
    expect(hatches(0).stacks.every((n) => n === 7 || n === 8)).toBe(true);
    expect(hatches(40).stacks.every((n) => n === 5 || n === 6)).toBe(true);
  });
});

describe('Debuff Resist comes off Burn Inflict', () => {
  it('10 Burn with +50% is exactly 8 against 70%, as Ignite and Deep Impact show it in a recording', () => {
    const me = combatLoadout(['wyrdwood_staff@3,1', 'intermediate_magic_ignite@1,1', 'fusion_magic_deep_impact@4,0'], 'burn_inflict_increase: 50, accuracy_bonus: 1000', data);
    const { log } = runBattle(me, ENEMY({ resistances: { all_debuff_resist: 70 } }), { log: true, seed: 1, durationS: 5 });
    const burn = log.filter((e) => e.type === 'status' && e.status === 'burn' && e.target === 'enemy');
    expect(new Set(burn.map((e) => e.source)).size).toBe(2);
    expect(new Set(burn.map((e) => e.amount))).toEqual(new Set([8]));
  });
});

describe('spider eggs hatch one by one', () => {
  it('each at its own random moment from 0.3 to 2.3s, with its Poison at that moment', () => {
    const all = [1, 2, 3].map((seed) => hatches(0, seed));
    for (const { times, turned } of all) {
      expect(times).toHaveLength(EGGS.length);
      expect(new Set(times).size).toBeGreaterThan(5);
      expect(Math.min(...times)).toBeGreaterThanOrEqual(0.3);
      expect(Math.max(...times)).toBeLessThanOrEqual(2.3);
      expect(new Set(turned)).toEqual(new Set(times));
    }
    expect(all[0]!.times).not.toEqual(all[1]!.times);
    expect(hatches(0, 1).times).toEqual(all[0]!.times);
  });
});
