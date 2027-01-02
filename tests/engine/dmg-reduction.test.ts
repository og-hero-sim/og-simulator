/**
 * How DMG Reduction lowers a hit, from three arena recordings of 2027-01-01 (two with a Poison Rose, one with a Trixie).
 * It comes off the attacker's DMG % bonuses instead of multiplying the finished blow, and Mithril Shield's 40% and the 25%
 * floor are shares of the blow without those bonuses. The numbers below are the damage numbers on screen, in millions.
 *
 * They're readings: if a newer recording says something else, it wins. Then change the rule, this test and the table
 * "How sure we are" in docs/combat-mechanics.md, and tell the owner about the conflict.
 */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runBattle } from '../../src/engine/combat/battle';
import { resolveEnemies } from '../../src/engine/combat/montecarlo';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { playerEnemy } from '../../src/ui/components/BattlePanel';
import { combatLoadout, combatProfile } from '../combat-fixture';

const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
for (const e of data.items.get('mithril_shield')!.effects!) if (e.trigger === 'before_attacked') e.chance_pct = 100;

/** The first hit of one weapon (or the first Poison) against an enemy with this DMG Reduction and this many Mithril Shields that always answer. */
function first(what: 'hit' | 'poison', stats: string, reduction: number, shields = 0): number {
  const me = combatLoadout(['training_sword@0,0', 'poison_powder@2,0'], `accuracy_bonus: 1000, crit_rate: -1000, ${stats}`, data);
  const placements = Array.from({ length: shields }, (_, x) => ({ id: `shield${x}`, item: 'mithril_shield', x, y: 1, rotation: 0 as const, supply: false }));
  const enemies = resolveEnemies(data, { mode: 'arena', enemy: playerEnemy('Foe', { profile: combatProfile(`dmg_reduction: ${reduction}`, data), placements }) });
  const { log } = runBattle(me, enemies, { mode: 'arena', log: true, seed: 1 });
  return log.find((e) => e.type === 'damage' && e.side === 'player' && (what === 'poison' ? e.status === 'poison' : e.status === undefined))!.amount!;
}
const share = (what: 'hit' | 'poison', stats: string, reduction: number, shields = 0) => first(what, stats, reduction, shields) / first(what, '', 0);

/** The Poison Rose: 9.65M ATK, +45% All DMG, +19% Final DMG in PvP. Her weapon hits deal 1x ATK. */
const ROSE = (berserk = 0) => `all_dmg_increase: ${45 + berserk}, final_dmg_pvp_increase: 19`;
const ATK = 9.65;

describe('DMG Reduction comes off the DMG % bonuses (arena recordings, 2027-01-01)', () => {
  it.each([
    ['57% DMG Reduction', 0, 57, 0, 10.11],
    ['57%, answered by Mithril Shield', 0, 57, 1, 6.25],
    ['57%, 9 stacks of Berserk', 65, 57, 0, 17.58],
    ['57%, 9 stacks of Berserk, answered', 65, 57, 1, 13.72],
    ['40%', 0, 40, 0, 12.06],
    ['40%, answered', 0, 40, 1, 8.2],
    ['40%, answered by two shields (a third of the 3x hit)', 0, 40, 2, 13.01 / 3],
    ['40%, 9 stacks of Berserk', 65, 40, 1, 15.68],
  ])('%s', (_, berserk, reduction, shields, seen) => {
    expect(Math.abs((share('hit', ROSE(berserk), reduction, shields) * ATK) / seen - 1)).toBeLessThan(0.003);
  });

  it('Poison too, with its own +35%: 0.1x ATK a stack', () => {
    const perStack = (reduction: number) => share('poison', `${ROSE()}, poison_dmg_increase: 35`, reduction) * ATK * 0.1;
    expect(perStack(57)).toBeCloseTo(189.4 / 134, 2);
    expect(perStack(40)).toBeCloseTo(201.2 / 125, 2);
  });

  it("a hit never drops below 25% of the blow without bonuses (the Trixie's answered Blizzard: 7.68M of 17.55M)", () => {
    const trixie = 'all_dmg_increase: 5, final_dmg_pvp_increase: 19';
    expect(share('hit', trixie, 57, 1)).toBeCloseTo(0.25, 5);
    expect(share('hit', trixie, 57, 1) / share('hit', trixie, 57)).toBeCloseTo(7.68 / 17.55, 2);
  });

  it('the old rule is still there as a setting: reduction multiplies the finished blow', () => {
    const { combat } = data.config!;
    combat.dmg_reduction_mode = 'final';
    const old = share('hit', ROSE(), 57);
    combat.dmg_reduction_mode = 'additive';
    expect(old).toBeCloseTo(1.45 * 1.19 * 0.43, 5);
  });
});
