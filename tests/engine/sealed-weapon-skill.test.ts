/** The owner, 2026-12-31: a sealed Primal Flame "can still use its ability". Seal stops the weapon's attacks, not its skill. */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runBattle } from '../../src/engine/combat/battle';
import { resolveEnemies } from '../../src/engine/combat/montecarlo';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { playerEnemy } from '../../src/ui/components/BattlePanel';
import { combatData, combatLoadout, combatProfile } from '../combat-fixture';

/** The real Primal Flame against a Mithril Shield whose Seal always lands and never ends: sealed from its first hit on. */
function sealedPrimalFlame(skillStops: boolean) {
  const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
  data.config!.combat.seal_stops_gear_skills = skillStops;
  for (const e of data.items.get('mithril_shield')!.effects!) if (e.action === 'seal_item') Object.assign(e, { chance_pct: 100, duration_s: 100 });
  const me = combatLoadout(['primal_flame@0,0'], 'accuracy: 1000, crit_rate: 0', data, 'gear: { weapon: { id: primal_flame, rarity: mythic } }');
  const placements = [{ id: 'shield', item: 'mithril_shield', x: 0, y: 0, rotation: 0 as const, supply: false }];
  const enemy = playerEnemy('Foe', { profile: combatProfile('', data), placements });
  const r = runBattle(me, resolveEnemies(data, { mode: 'arena', enemy }), { mode: 'arena', log: true, seed: 1 });
  const mine = Object.values(r.items).find((i) => i.side === 'player' && i.name === 'Primal Flame')!;
  return { attacks: mine.attacks, skills: mine.skillActivations, log: r.log };
}

describe('a Sealed weapon and its skill', () => {
  it('keeps using its skill, lines included, while its attacks stay stopped', () => {
    const r = sealedPrimalFlame(false);
    expect(r.log.some((e) => /seals Primal Flame for 100s/.test(e.detail ?? ''))).toBe(true);
    expect(r.attacks).toBe(1);
    // Every 8s in a 30s fight, all while Sealed; each one lands 1.2s (its cast) later with its own line.
    expect(r.skills).toBe(3);
    expect(r.log.filter((e) => e.detail === 'Primal Flame: On Skill Hit: Activates Burn 9 times.').map((e) => e.t)).toEqual([9.2, 17.2, 25.2]);
  });

  it('with seal_stops_gear_skills on, the Seal stops the skill too', () => {
    const r = sealedPrimalFlame(true);
    expect(r.attacks).toBe(1);
    expect(r.skills).toBe(0);
  });

  it('is what the simulator plays with', () => {
    expect(combatData().config!.combat.seal_stops_gear_skills).toBe(false);
  });
});
