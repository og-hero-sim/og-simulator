/**
 * A Seal that lands with a hit (Mithril Shield's 50%, or a monster that seals the weapon that hit it) comes before the weapon's own
 * On Hit effects, so they don't go off on that hit. Other items that watch the hit still do (a tester and the owner, 2027-01-01).
 */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runBattle } from '../../src/engine/combat/battle';
import { resolveEnemies } from '../../src/engine/combat/montecarlo';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import type { ItemEffect } from '../../src/engine/model';
import { playerEnemy } from '../../src/ui/components/BattlePanel';
import { combatLoadout, combatProfile } from '../combat-fixture';

/** One Ice Spear (On Hit: 10 Freeze) against an item that always, or never, seals the weapon that hits it. Another item gives Freeze for each weapon hit. */
function iceSpear(chance: number) {
  const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
  const seal: ItemEffect = { trigger: 'before_attacked', chance_pct: chance, target: 'event_item', action: 'seal_item', duration_s: 0.6, uses_dots: false };
  const watch: ItemEffect = { trigger: 'on_weapon_hit', watch: 'any', target: 'enemy', action: 'apply_status', status: 'freeze', stacks: 1, uses_dots: false };
  data.items.get('wooden_shield')!.effects = [seal];
  data.items.get('buckler')!.effects = [watch];
  const spear = data.items.get('alchemy_magic_ice_spear')!;
  spear.stats = { ...spear.stats, accuracy: 1000, cooldown: 2 };
  const me = combatLoadout(['alchemy_magic_ice_spear@0,0', 'buckler@4,4'], 'crit_rate: 0', data);
  const enemy = playerEnemy('Foe', { profile: combatProfile('', data), placements: [{ id: 'sealer', item: 'wooden_shield', x: 0, y: 0, rotation: 0, supply: false }] });
  const { log } = runBattle(me, resolveEnemies(data, { mode: 'arena', enemy }), { mode: 'arena', log: true, seed: 1 });
  const first = log.filter((e) => e.t > 0 && e.t < 2.5);
  const freeze = (source: string) => first.filter((e) => e.type === 'status' && e.source?.startsWith(source) && /freeze on/.test(e.detail!)).length;
  return { hits: first.filter((e) => e.type === 'hit' && e.side === 'player').length, own: freeze('alchemy_magic_ice_spear'), other: freeze('buckler') };
}

describe('a weapon sealed by the hit it just made', () => {
  it('does nothing else on that hit, while other items that watch the hit still work', () => {
    expect(iceSpear(100)).toEqual({ hits: 1, own: 0, other: 1 });
  });

  it('works as usual when nothing seals it', () => {
    expect(iceSpear(0)).toEqual({ hits: 1, own: 1, other: 1 });
  });
});
