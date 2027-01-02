/**
 * A Sealed weapon and its skill. Two arena recordings of 2027-01-01 show the charge bar under the fighters: it stands still
 * while the weapon is chained. The owner, 2026-12-31: a sealed Primal Flame "can still use its ability", so a skill that is
 * under way still goes off. A Seal that the skill's own hit ran into (Mithril Shield's answer) stops its lines: both answered
 * Poison Explosions of an Elderwood Bow dealt their hit and no Poison.
 */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runBattle } from '../../src/engine/combat/battle';
import { resolveEnemies } from '../../src/engine/combat/montecarlo';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { playerEnemy } from '../../src/ui/components/BattlePanel';
import { combatData, combatLoadout, combatProfile } from '../combat-fixture';

type Mode = 'keeps' | 'pauses' | 'stops';

/** A real weapon against a Mithril Shield that answers every hit (or none) and seals for `sealS` seconds. */
function fight(weapon: string, mode: Mode, sealS: number, chance = 100) {
  const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
  data.config!.combat.seal_gear_skill = mode;
  for (const e of data.items.get('mithril_shield')!.effects!) if (e.trigger === 'before_attacked') Object.assign(e, { chance_pct: chance, ...(e.action === 'seal_item' ? { duration_s: sealS } : {}) });
  const me = combatLoadout([`${weapon}@0,0`], 'accuracy_bonus: 1000, crit_rate: -1000', data, `gear: { weapon: { id: ${weapon}, rarity: legendary } }`);
  const placements = [{ id: 'shield', item: 'mithril_shield', x: 0, y: 0, rotation: 0 as const, supply: false }];
  const enemy = playerEnemy('Foe', { profile: combatProfile('', data), placements });
  const r = runBattle(me, resolveEnemies(data, { mode: 'arena', enemy }), { mode: 'arena', log: true, seed: 1, durationS: 20 });
  const at = (detail: RegExp) => r.log.filter((e) => e.side === 'player' && detail.test(e.detail ?? '')).map((e) => e.t);
  return { at, seals: r.log.filter((e) => e.side === 'enemy' && / seals /.test(e.detail ?? '')).map((e) => e.t) };
}

describe('a Sealed weapon and its skill', () => {
  it("doesn't charge while Sealed: each 0.6s Seal makes the skill that much later", () => {
    const { at, seals } = fight('primal_flame', 'pauses', 0.6);
    const casts = at(/skill casting/);
    const before = seals.filter((t) => t < casts[0]!).length;
    expect(before).toBeGreaterThan(1);
    expect(Math.abs(casts[0]! - 8 - before * 0.6)).toBeLessThan(0.05 * before);
    expect(fight('primal_flame', 'keeps', 0.6).at(/skill casting/)[0]).toBe(8);
  });

  it('a weapon Sealed for good never gets its skill ready, unless it charges on (the rule before)', () => {
    expect(fight('primal_flame', 'pauses', 100).at(/skill activates/)).toEqual([]);
    expect(fight('primal_flame', 'stops', 100).at(/skill activates/)).toEqual([]);
    expect(fight('primal_flame', 'keeps', 100).at(/Activates Burn 9 times/)).toEqual([9.2, 17.2, 25.2]);
  });

  it("Elderwood Bow's Poison Explosion lands 1.2s after it's ready, and does nothing but its hit when that hit is answered", () => {
    const clean = fight('elderwood_bow', 'pauses', 0.6, 0);
    expect(clean.at(/skill casting/)[0]).toBe(8);
    expect(clean.at(/Poison Explosion/)[0]).toBe(9.2);
    const { at, seals } = fight('elderwood_bow', 'pauses', 0.6);
    // Only hits that were answered while the bow was still free: a skill under way on an already Sealed bow goes off.
    const sealedBefore = (t: number) => seals.some((s) => s < t && t - s < 0.6);
    const answered = at(/Elderwood Bow skill hits/).filter((t) => seals.includes(t) && !sealedBefore(t));
    expect(answered.length).toBeGreaterThan(0);
    expect(at(/Poison Explosion/).filter((t) => answered.includes(t))).toEqual([]);
  });

  it('is what the simulator plays with', () => {
    expect(combatData().config!.combat.seal_gear_skill).toBe('pauses');
  });
});
