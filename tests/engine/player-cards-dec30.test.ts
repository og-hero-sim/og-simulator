/** Numbers players read off their in-game cards at the end of December 2026 (Discord suggestions), and rules the owner gave with them. */
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runBattle } from '../../src/engine/combat/battle';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { Rng } from '../../src/engine/rng';
import { blessingText } from '../../src/ui/state/blessingText';
import { ENEMY, combatLoadout } from '../combat-fixture';

const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
afterEach(() => vi.restoreAllMocks());

/** The chances rolled for one weapon's Stun, with Meteor Hammer's Stun Rate +20% and an enemy whose Stun Resist Guard's Gloves took to -25%. */
function stunChance(item: string, rate = 20, resist = -25): number[] {
  const chance = vi.spyOn(Rng.prototype, 'chance');
  runBattle(combatLoadout([item], `stun_rate: ${rate}, accuracy: 1000`, data), ENEMY({ resistances: { stun_resistance: resist } }), { durationS: 8, seed: 1 });
  const base = data.items.get(item)!.effects.find((e) => e.status === 'stun')!.chance_pct!;
  return [...new Set(chance.mock.calls.map(([p]) => p))].filter((p) => p >= base * 0.99 && p <= 100 && p !== data.items.get(item)!.stats!.accuracy);
}

describe('chances to Stun', () => {
  it('Stun Rate and lowered Stun Resist are added up and raise the chance itself (cards: 65.2%, 87%, 100%)', () => {
    expect(stunChance('combat_hammer')).toContainEqual(expect.closeTo(65.25));
    expect(stunChance('pulverizing_hammer')).toContainEqual(expect.closeTo(87));
    expect(stunChance('stone_hammer')).toContain(100);
  });
  it('Stun Rate +20% alone makes 45% into 54%', () => {
    expect(stunChance('combat_hammer', 20, 0)).toContainEqual(expect.closeTo(54));
  });
});

describe('Gladius', () => {
  it("gives the weapon beside it a flat 0.3x ATK, which other DMG bonuses on that weapon don't raise", () => {
    const sword = (items: string[], bonus: number) => {
      const r = runBattle(combatLoadout(items, `accuracy: 1000, crit_rate: 0, attack_dmg_increase: ${bonus}`, data), ENEMY(), { durationS: 3, seed: 2 });
      const row = r.items['training_sword0']!;
      return row.damage / row.hits;
    };
    for (const bonus of [0, 100]) expect(sword(['training_sword@3,1', 'gladius@2,1'], bonus) - sword(['training_sword@3,1'], bonus)).toBeCloseTo(0.3 * 100_000);
  });
});

describe('Lance', () => {
  it('has both dots beside its lowest slot', () => {
    expect(data.items.get('lance')!.footprint).toBe('.#. / .#. / .#. / o#o');
  });
});

describe('what a blessing does', () => {
  const text = (id: string, value: number) => blessingText(data.blessings.get(id)!, value);
  it('is its own words with the value in them', () => {
    expect(text('trixie_consider_this_yours', 10)).toBe('Debuff Reflection +10%');
    expect(text('kai_sword_master', 2)).toBe('+2% DMG per stack');
    expect(text('sniper_ultra_focus', -30)).toBe('HP threshold for Focus loss reduced by 30%');
    expect(text('cecilia_instant_casting', -2)).toBe('Base Cooldown -2s');
  });
});
