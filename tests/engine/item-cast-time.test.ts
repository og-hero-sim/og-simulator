/**
 * Read from raid recordings (2026-12-26): how long the owner's side's attacks take to land, Flameheart's +3 Burn, and
 * Archmage's Staff's "Spell DMG increases by 40%".
 */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runBattle } from '../../src/engine/combat/battle';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { aggregateStats } from '../../src/engine/stats';
import { ENEMY, combatData, combatLoadout } from '../combat-fixture';

const P = 'value: 1, source: manual, verified: true';
const data = combatData([
  {
    path: 'items/cast.yaml',
    text: `
- { id: slow, name: Slow Staff, rarity: common, tags: [weapon, staff], footprint: "#o", stats: { damage: { ratio: 0.5, scales_with: atk }, cooldown: 2, cast_s: 0.4, accuracy: 1000 }, effects: [{ trigger: on_attack, uses_dots: true, target: items_under_dots, filter: { tags_any: [spell] }, action: activate_item }], ${P} }
- { id: slow_miss, name: Missing Staff, rarity: common, tags: [weapon, staff], footprint: "#o", stats: { damage: { ratio: 0.5, scales_with: atk }, cooldown: 2, cast_s: 0.4, accuracy: 0 }, effects: [{ trigger: on_attack, uses_dots: true, target: items_under_dots, filter: { tags_any: [spell] }, action: activate_item }], ${P} }
- { id: zap, name: Zap, rarity: common, tags: [weapon, spell], footprint: "#", stats: { damage: { ratio: 1.2, scales_with: atk }, cast_s: 0.3, accuracy: 1000 }, ${P} }
- { id: ratio_up, name: Ratio Up, rarity: common, tags: [tool], footprint: "#o", stats: {}, effects: [{ trigger: battle_start, uses_dots: true, target: items_under_dots, action: add_stat_pct, stat: atk_ratio_pct, amount: 40 }], ${P} }
- { id: igniter, name: Igniter, rarity: common, tags: [tool], footprint: "#", stats: {}, effects: [{ trigger: battle_start, target: enemy, action: apply_status, status: burn, stacks: 2, stacks_flat: 3 }], ${P} }
`,
  },
]);
const fight = (items: string[], durationS: number, stats = '') =>
  runBattle(combatLoadout(items, stats, data), ENEMY({ traits: ['short_time_limit'], hp: '100B' }), { durationS, log: true });
const at = (r: ReturnType<typeof fight>, type: string, id: string) => r.log.filter((e) => e.type === type && e.source === id).map((e) => Math.round(e.t * 100) / 100);

describe('cast time of my own items', () => {
  it('an attack lands that long after its cooldown is up, and the cooldown keeps running', () => {
    const r = fight(['slow@0,0'], 6.5);
    expect(at(r, 'attack', 'slow0')).toEqual([2, 4, 6]);
    expect(at(r, 'hit', 'slow0')).toEqual([2.4, 4.4, 6.4]);
  });

  it('a staff sets off its spell when it lands, and the spell adds its own cast time', () => {
    const r = fight(['slow@0,0', 'zap@1,0'], 3);
    expect(at(r, 'hit', 'zap1')).toEqual([2.7]);
  });

  it('a staff that misses still sets off its spell', () => {
    const r = fight(['slow_miss@0,0', 'zap@1,0'], 5);
    expect(r.items.slow_miss0!.attacks).toBe(2);
    const missed = at(r, 'miss', 'slow_miss0').length;
    expect(missed).toBeGreaterThan(0);
    expect(at(r, 'hit', 'zap1')).toEqual([2.7, 4.7]);
  });

  it('an attack still being cast when the fight ends is lost', () => {
    expect(at(fight(['slow@0,0'], 2.3), 'hit', 'slow0')).toEqual([]);
  });

  it('the measured items have theirs in the data', () => {
    const real = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
    const cast = (id: string) => real.items.get(id)!.stats.cast_s;
    expect(['hunters_bow', 'shadow_hunter', 'dagger', 'archmages_staff', 'wyrdwood_staff', 'training_staff'].map(cast)).toEqual(Array(6).fill(0.4));
    // One chapter recording, 2026-12-27.
    expect(['staff_of_the_sage', 'maestro', 'thunder_dragon'].map(cast)).toEqual([0.4, 0.4, 0.4]);
    expect(['intermediate_magic_spark', 'advanced_magic_thunderstrike'].map(cast)).toEqual([0.3, 0.3]);
    expect(['primal_flame', 'archwizards_ring'].map((id) => real.gear.get(id)!.basic_attack!.cast_s)).toEqual([0.5, 0.5]);
  });
});

describe('numbers read from raid recordings', () => {
  it('stacks_flat is added after Burn Inflict (2 Burn at +50%, then 3 more = 6)', () => {
    expect(fight(['igniter@0,0'], 0.1, 'burn_inflict_increase: 50').log.find((e) => /\+\d+ burn/.test(e.detail ?? ''))!.amount).toBe(6);
  });

  it("atk_ratio_pct adds to the item's own ATK ratio: 1.2x becomes 1.6x", () => {
    const lo = combatLoadout(['ratio_up@0,0', 'zap@1,0'], '', data);
    const zap = aggregateStats(lo).items.get('zap1')!.damage!;
    const plain = aggregateStats(combatLoadout(['zap@1,0'], '', data)).items.get('zap0')!.damage!;
    expect(zap.base / plain.base).toBeCloseTo(1.6 / 1.2, 6);
  });

  it('the staffs have the numbers on their codex cards', () => {
    const items = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data.items;
    const cooldowns = { training_staff: 3.6, wyrdwood_staff: 3, archmages_staff: 2.5, flame_staff: 2.6, ice_spear_staff: 2.5, lightning_rod_wand: 2.5, astrape: 2, staff_of_the_sage: 2.3, maestro: 2.2 };
    expect(Object.keys(cooldowns).map((id) => [id, items.get(id)!.stats.cooldown])).toEqual(Object.entries(cooldowns));
    // The same words on all three cards: "deal an additional ... DMG".
    const extra = (id: string) => items.get(id)!.effects.find((e) => 'stat' in e && e.stat === 'atk_ratio_pct');
    expect(['archmages_staff', 'staff_of_the_sage', 'maestro'].map((id) => (extra(id) as { amount?: number } | undefined)?.amount)).toEqual([40, 40, 60]);
    expect(items.get('intermediate_magic_spark')!.value).toBe(5);
  });
});
