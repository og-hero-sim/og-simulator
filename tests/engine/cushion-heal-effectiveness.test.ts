/** Owner, 2026-12-14: Waterdrop Cushion is a heal. Heal effectiveness (1 + Healing Power − Heal Amount Reduction) scales each stack. */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runBattle } from '../../src/engine/combat/battle';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { ENEMY, combatLoadout } from '../combat-fixture';

const real = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const seiren = 'pets: [{ id: seiren, stars: 0, active: true }]\n'; // 100 stacks at Start of Battle
// 100K of 1M max HP = 10% lost per hit; the hit inflicts `reduction` Heal Amount Reduction after the cushion refilled.
const fight = (reduction: number, detailed = '') =>
  runBattle(
    combatLoadout([], detailed, real, seiren),
    ENEMY({
      hp: '100B',
      traits: ['short_time_limit'],
      attacks: [{ damage: '100K', cooldown: 1, accuracy: 1000, hits: 1, crit_chance: 0, ...(reduction ? { on_hit: [{ status: 'heal_amount_reduction', stacks: reduction }] } : {}) }],
    }),
    { durationS: 2.05 },
  );

describe('Waterdrop Cushion and heal effectiveness', () => {
  it('-60% healing: each stack heals 0.4%, so 10% lost uses 25 stacks', () => {
    const r = fight(60); // 1st hit at 100%: 10 stacks; 2nd at 40%: 25 stacks
    expect(r.player.hp).toBe(r.player.maxHp);
    expect(r.player.statuses.waterdrop_cushion).toBe(65);
  });

  it('-100% or worse: the cushion heals nothing and keeps its stacks', () => {
    const r = fight(160);
    expect(r.player.hp).toBe(900_000);
    expect(r.player.statuses.waterdrop_cushion).toBe(90);
  });

  it('a part-percent missing uses that part of a stack (arena recording, 2027-01-01: the stacks fell by exactly the HP lost)', () => {
    const r = fight(0, 'healing_power_enhance: 60'); // 1.6% per stack: 10% lost is 6.25 stacks, twice
    expect(r.player.hp).toBe(r.player.maxHp);
    expect(r.player.statuses.waterdrop_cushion).toBeCloseTo(87.5, 6);
  });

  it('Healing Power boosts it: +100% heals 2% per stack', () => {
    const r = fight(0, 'healing_power_enhance: 100');
    expect(r.player.hp).toBe(r.player.maxHp);
    expect(r.player.statuses.waterdrop_cushion).toBe(90); // 5 + 5
  });
});
