/** Black Feather + Seal (user, 2026-12-12): fully Sealed feathers never fire; an unsealed one counts every feather, Sealed ones too; one activation per battle for the whole bag. */
import { describe, expect, it } from 'vitest';
import { runBattle } from '../../src/engine/combat/battle';
import type { BattleEvent } from '../../src/engine/combat/types';
import { ENEMY, combatData, combatLoadout } from '../combat-fixture';

const P = 'value: 1, source: manual, verified: true';
// Same effect shape as data/items.yaml black_feather.
const ITEMS = `
- { id: feather, name: Feather, rarity: rare, tags: [tool], footprint: "#", effects: [{ trigger: hp_below, hp_pct: 50, limit: { per_battle: 1, shared: true }, target: player, action: apply_status, status: evade, stacks: 1, duration_s: 1, duration_per_item: feather }], ${P} }
- { id: sealall, name: Seal All, rarity: common, tags: [armor], footprint: "#", effects: [{ trigger: battle_start, target: all_items, filter: { tags_any: [tool] }, action: seal_item, duration_s: SECS }], ${P} }
- { id: sealtwo, name: Seal Two, rarity: common, tags: [armor], footprint: "o#o", effects: [{ trigger: battle_start, uses_dots: true, target: items_under_dots, action: seal_item, duration_s: 100 }], ${P} }
`;
const data = (sealSecs = 100) => combatData([{ path: 'items/feather.yaml', text: ITEMS.replace('SECS', String(sealSecs)) }]);

// Enemy hits 300K every second: 700K at 1s, 400K (≤ 50%) at 2s, then 100K at 3s and dead at 4s unless evading.
const enemy = ENEMY({ attacks: [{ damage: '300K', cooldown: 1, accuracy: 1000, hits: 1, crit_chance: 0 }], traits: ['short_time_limit'] });
const run = (items: string[], d = data()) => runBattle(combatLoadout(items, '', d), enemy, { log: true, durationS: 10 });
const fires = (log: BattleEvent[]) => log.filter((e) => e.type === 'effect' && /^feather/.test(e.source ?? '')).map((e) => [e.source, e.t]);
const evadeFor = (log: BattleEvent[]) => log.filter((e) => e.type === 'status' && /^feather/.test(e.source ?? '')).map((e) => e.detail!.match(/for (\S+)s/)![1]);
const evades = (log: BattleEvent[]) => log.filter((e) => e.type === 'miss' && e.detail?.includes('evades')).map((e) => e.t);

const THREE = ['feather@0,0', 'feather@2,0', 'feather@4,0'];

describe('Black Feather and Seal', () => {
  it('no Seal: one activation for the whole bag, counting all 3 feathers (3s of Evade)', () => {
    const r = run(THREE);
    expect(fires(r.log)).toEqual([['feather0', 2]]);
    expect(evadeFor(r.log)).toEqual(['3']);
    expect(evades(r.log)).toEqual([3, 4, 5]);
  });

  it('without shared, each copy has its own activation (3 fire)', () => {
    const own = data();
    for (const it of own.items.values()) if (it.id === 'feather') it.effects![0]!.limit = { per_battle: 1 };
    expect(fires(run(THREE, own).log)).toHaveLength(3);
  });

  it('all 3 feathers Sealed: none fire and Raven dies on the 4th hit', () => {
    const r = run([...THREE, 'sealall@6,0']);
    expect(fires(r.log)).toEqual([]);
    expect(evades(r.log)).toEqual([]);
    expect(r.winner).toBe('enemy');
    expect(r.duration).toBe(4);
  });

  it('1 unsealed feather of 3: only it fires, and it counts the 2 Sealed ones (3s of Evade)', () => {
    // Seal Two at (1,1) has its dots on (0,1) and (2,1), where 2 feathers sit; the third feather is on row 0.
    const r = run(['feather@0,1', 'feather@2,1', 'feather@4,0', 'sealtwo@1,1']);
    expect(fires(r.log)).toEqual([['feather2', 2]]);
    expect(evadeFor(r.log)).toEqual(['3']);
    expect(evades(r.log)).toEqual([3, 4, 5]);
    expect(r.duration).toBe(7);
  });

  it('a feather whose Seal ends while HP is already ≤ 50% fires right then, counting all 3', () => {
    // Sealed for 2.5s; HP drops to 40% at 2s while Sealed; the feathers fire as the Seal ends.
    const r = run([...THREE, 'sealall@6,0'], data(2.5));
    expect(fires(r.log)).toEqual([['feather0', 2.52]]);
    expect(evadeFor(r.log)).toEqual(['3']);
    expect(evades(r.log)).toEqual([3, 4, 5]);
  });

  it('with hp_below_waits_for_unseal off, the chance missed while Sealed is lost', () => {
    const d = data(2.5);
    d.config!.combat.hp_below_waits_for_unseal = false;
    const r = run([...THREE, 'sealall@6,0'], d);
    expect(fires(r.log)).toEqual([]);
    expect(r.duration).toBe(4);
  });
});
