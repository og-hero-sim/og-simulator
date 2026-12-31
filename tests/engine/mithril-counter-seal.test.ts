/**
 * Mithril Shield against Blizzard (the owner, 2026-12-31): "make sure it gets counter sealed by mithril shield right after it hits,
 * so it seals 3 but then gets locked for a bit if the mithril shield rng hits".
 */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runBattle } from '../../src/engine/combat/battle';
import type { BattleEvent } from '../../src/engine/combat/types';
import { resolveEnemies } from '../../src/engine/combat/montecarlo';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { playerEnemy } from '../../src/ui/components/BattlePanel';
import { combatLoadout, combatProfile } from '../combat-fixture';

const SHIELDS = [0, 1, 2, 3, 4, 5].map((x) => ({ id: `shield${x}`, item: 'mithril_shield', x, y: 1, rotation: 0 as const, supply: false }));

/** The real items, with Mithril Shield's chance set to always (100) or never (0). Two Training Staffs cast the same Blizzard together at 4s. */
function firstVolley(chance: number, shields: number) {
  const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
  for (const e of data.items.get('mithril_shield')!.effects!) if (e.trigger === 'before_attacked') e.chance_pct = chance;
  const me = combatLoadout(['ultimate_magic_blizzard@0,1', 'training_staff@0,2', 'training_staff@1,1'], 'accuracy: 1000, crit_rate: 0', data);
  const enemy = playerEnemy('Foe', { profile: combatProfile('', data), placements: SHIELDS.slice(0, shields) });
  const { log } = runBattle(me, resolveEnemies(data, { mode: 'arena', enemy }), { mode: 'arena', log: true, seed: 1 });
  const events = log.filter((e) => e.t > 0 && e.t < 5);
  const fromBlizzard = (e: BattleEvent) => !!e.source?.startsWith('ultimate_magic_blizzard');
  return {
    casts: events.filter((e) => e.type === 'activation' && fromBlizzard(e)).length,
    sealsBeforeHit: events.slice(0, events.findIndex((e) => e.type === 'hit' && fromBlizzard(e))).flatMap((e) => (e.type === 'status' && / seals /.test(e.detail!) ? [e.source!] : [])),
    sealedShields: events.filter((e) => fromBlizzard(e) && / seals /.test(e.detail!)).map((e) => /seals (.+) for 1\.8s/.exec(e.detail!)![1]!),
    counters: events.filter((e) => e.side === 'enemy' && /seals Ultimate Magic: Blizzard for 0\.6s/.test(e.detail ?? '')).map((e) => /^(.+): seals/.exec(e.detail!)![1]!),
    sealEnds: events.filter((e) => fromBlizzard(e) && /Seal ends/.test(e.detail!)).map((e) => e.t),
  };
}

describe('Mithril Shield and Blizzard', () => {
  it('Blizzard seals its 3 first, then the shields it left alone seal it for 0.6s, so the second staff cannot cast it', () => {
    const r = firstVolley(100, 6);
    expect(r.sealsBeforeHit).toEqual(Array(3).fill('ultimate_magic_blizzard0'));
    expect(new Set(r.sealedShields).size).toBe(3);
    expect(r.counters).toHaveLength(3);
    expect(r.counters.filter((s) => r.sealedShields.includes(s))).toEqual([]);
    expect(r.casts).toBe(1);
    expect(r.sealEnds).toEqual([4.6]);
  });

  it('when the roll misses, nothing seals Blizzard and both staffs cast it', () => {
    const r = firstVolley(0, 6);
    expect(r.counters).toEqual([]);
    expect(r.casts).toBe(2);
  });

  it('shields that Blizzard has just sealed cannot answer', () => {
    const r = firstVolley(100, 3);
    expect(r.sealedShields.slice(0, 3)).toHaveLength(3);
    expect(r.counters).toEqual([]);
    expect(r.casts).toBe(2);
  });
});
