/** Two rules checked against the owner's words on 2026-12-24 that were already right: Seiren's overheal, and hats on Thunderstrike. */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runBattle } from '../../src/engine/combat/battle';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { ENEMY, combatLoadout } from '../combat-fixture';

const real = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;

describe('Seiren 2★ / 4★ / 6★: overheal from other sources becomes Waterdrop Cushion', () => {
  // One HP Potion at full HP: all of its 10% of max HP (at 5.5 s) is too much.
  const extra = (stars: number, items: string[]) => {
    const stacks = (list: string[]) =>
      runBattle(combatLoadout(list, 'crit_rate: 0', real, `pets: [{ id: seiren, stars: ${stars}, active: true }]\n`), ENEMY({ hp: '100B', traits: ['short_time_limit'] }), { durationS: 5.6, seed: 7 }).player.statuses.waterdrop_cushion ?? 0;
    return stacks(items) - stacks([]);
  };

  it.each([
    [0, 0],
    [1, 0],
    [2, 2],
    [3, 2],
    [4, 4],
    [5, 4],
    [6, 6],
  ])('at %i★, 10%% of max HP healed too much gives %i stacks', (stars, stacks) => {
    expect(extra(stars, ['hp_potion@0,0'])).toBeCloseTo(stacks, 6);
  });

  it.each([
    ['250K', 1], // 5% missing: the potion's 10% is half too much, and 20% of that is 1 stack
    ['400K', 0], // 20% missing: all of the potion is needed
  ])('only the excess counts (%s at 5 s)', (damage, stacks) => {
    // 2★ starts with 200 stacks: two hits of 90% use 180, the third uses the last 20 and leaves HP missing.
    const hit = (dmg: string, cooldown: number) => ({ damage: dmg, cooldown, accuracy: 1000, hits: 1, crit_chance: 0 });
    const r = runBattle(combatLoadout(['hp_potion@0,0'], 'crit_rate: 0', real, 'pets: [{ id: seiren, stars: 2, active: true }]\n'), ENEMY({ hp: '100B', traits: ['short_time_limit'], attacks: [hit('900K', 2), hit(damage, 5)] }), { durationS: 5.6, seed: 7 });
    expect(r.player.statuses.waterdrop_cushion ?? 0).toBeCloseTo(stacks, 6);
  });
});

describe("Wizard's Hat on Advanced Magic: Thunderstrike", () => {
  it('rolls its 20% on the first cast, on every extra attack and on every recast', () => {
    const lo = combatLoadout(['training_staff@2,3', 'advanced_magic_thunderstrike@2,1', 'wizards_hat@2,0'], 'crit_rate: 0', real);
    expect(lo.layout.issues).toEqual([]);
    const seen = { cast: 0, extra: 0, recast: 0 };
    const again = { cast: 0, extra: 0, recast: 0 };
    for (let seed = 1; seed <= 300; seed++) {
      const { log } = runBattle(lo, ENEMY({ hp: '100B', traits: ['short_time_limit'] }), { durationS: 30, log: true, seed });
      let last: keyof typeof seen | null = null;
      for (const e of log) {
        if (e.type === 'activation' && e.detail!.startsWith('Advanced Magic: Thunderstrike activated')) {
          // The staff casts it every 3.6 s, 0.7 s of cast times later; its own extra attacks come a moment later.
          last = e.detail!.includes('again') ? 'recast' : Math.abs((e.t - 0.7) / 3.6 - Math.round((e.t - 0.7) / 3.6)) < 1e-6 ? 'cast' : 'extra';
          seen[last]++;
        } else if (last && e.detail?.startsWith("Wizard's Hat: On [dot] Spell Activation")) again[last]++;
      }
    }
    for (const k of ['cast', 'extra', 'recast'] as const) {
      expect(seen[k], k).toBeGreaterThan(1000);
      expect(Math.abs(again[k] / seen[k] - 0.2), k).toBeLessThan(0.04);
    }
  });
});
