/** Changes from the game's official patch notes, 1.32.0 to 1.46.0 (data/SOURCES.md, 2026-12-24). */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { gearWithArtifact } from '../../src/engine/artifacts';
import { runBattle } from '../../src/engine/combat/battle';
import type { BattleEvent } from '../../src/engine/combat/types';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { ENEMY, combatData, combatLoadout, fight } from '../combat-fixture';

const real = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const ATK = (damage: string, cooldown = 1) => [{ damage, cooldown, accuracy: 1000, hits: 1, crit_chance: 0 }];
const calm = { traits: ['short_time_limit'] };
const crits = { stats: 'crit_rate: 100' };
const P = 'source: manual, verified: true';
const releases = (log: BattleEvent[]) => log.filter((e) => e.detail?.includes('releases')).length;

describe('Echoing Pain goes last (1.46.0)', () => {
  it("isn't used while another effect saves me, wherever the items are", () => {
    for (const items of [['screamer', 'angel'], ['angel', 'screamer']]) {
      const r = fight(items, { hp: '100M', attacks: ATK('2M', 5), ...calm }, { durationS: 6, ...crits });
      expect(r.log.some((e) => e.detail?.includes('avoids the killing blow'))).toBe(true);
      expect(r.player.hp).toBe(1_000_000);
      // Only the time limit sets it off, after the shield saved me at 5 s.
      expect(r.log.filter((e) => e.t < 5.9 && e.detail?.includes('releases'))).toEqual([]);
    }
  });

  it('goes off once when nothing saves me', () => {
    const r = fight(['screamer', 'angel'], { hp: '100M', attacks: ATK('2M', 5), ...calm }, { durationS: 20, ...crits });
    expect(r).toMatchObject({ winner: 'enemy', reason: 'death' });
    expect(releases(r.log)).toBe(1);
  });
});

describe('saves in order: Celestial Shield, then paying to survive (1.39.0)', () => {
  const data = combatData([
    {
      path: 'items/payer.yaml',
      text: `- { id: payer, name: Payer, rarity: common, value: 1, tags: [tool], footprint: "#", effects: [{ trigger: battle_start, target: player, action: apply_status, status: spike, stacks: 5 }, { trigger: on_lethal, target: player, action: prevent_lethal, status: spike, stacks: 5 }], ${P} }`,
    },
  ]);
  it("doesn't pay when the shield saves me, even if it comes first in the bag", () => {
    const r = runBattle(combatLoadout(['payer', 'angel'], '', data), ENEMY({ attacks: ATK('2M', 1), ...calm }), { durationS: 1.5, log: true });
    expect(r.player.statuses.spike).toBe(5);
    expect(r.player.statuses.invincible).toBeDefined();
  });
});

describe('Echoing Pain when time runs out (1.33.0)', () => {
  // 3 crits of 200K charge 300K Scream by 3 s.
  it('wins if it kills the enemy', () => {
    const r = fight(['screamer'], { hp: '800K', ...calm }, { durationS: 3.5, ...crits });
    expect(r).toMatchObject({ winner: 'player', reason: 'death' });
    expect(r.player.hp).toBe(1_000_000);
  });
  it('still loses if it does not', () => {
    const r = fight(['screamer'], { hp: '10M', ...calm }, { durationS: 3.5, ...crits });
    expect(r).toMatchObject({ winner: 'enemy', reason: 'timeout' });
    expect(releases(r.log)).toBe(1);
  });
});

describe('the data follows the notes', () => {
  it("Tracker's Bow, Nature's Ring, Flowing Blade", () => {
    expect(real.items.get('trackers_bow')!.effects!.find((e) => e.stat === 'crit_chance_pct')!.amount).toBe(0.5);
    expect(real.gear.get('natures_ring')!.effects.find((e) => e.action === 'multiply_status')!.pct).toBe(150);
    const mythic = real.gear.get('flowing_blade')!.effects.find((e) => e.gear_min_rarity === 'mythic')!;
    expect(mythic).toMatchObject({ stat: 'crit_damage_pct', amount: 5, max_stacks: 10 });
  });

  it('Sunspot Sphere comes at 15 s; two quests lost their round limit', () => {
    expect(new Set(real.skins.get('cecilia_arua_raven')!.effects.map((e) => e.at_s))).toEqual(new Set([15]));
    for (const id of ['lua_summer_vacation', 'rebecca_red_sun']) expect(real.skins.get(id)!.skill!.quest).not.toMatch(/round 4/i);
  });

  it("Banshee's Hairpin: Echoing Pain keeps the Scream, and battles say Echo is missing", () => {
    const g = real.gear.get('deathrattle')!;
    const release = (stars: number | null) => gearWithArtifact(real.config!, g, stars).effects.find((e) => e.action === 'release_counter')!;
    expect(release(null).keep_counter).toBeUndefined();
    expect(release(0).keep_counter).toBe(true);
    expect(g.artifact!.mods[0]!.assumption).toMatch(/Echo isn't simulated/);
  });

  it('keep_counter: the Scream is still there after the release', () => {
    const data = combatData([
      {
        path: 'items/keeper.yaml',
        text: `- { id: keeper, name: Keeper, rarity: common, value: 1, tags: [weapon], footprint: "#", stats: { damage: { ratio: 1, scales_with: atk }, cooldown: 1, accuracy: 1000 }, effects: [{ trigger: on_crit, target: player, action: charge_counter, status: scream, pct: 50 }, { trigger: on_lethal, target: enemy, action: release_counter, status: scream, keep_counter: true }], ${P} }`,
      },
    ]);
    const r = runBattle(combatLoadout(['keeper'], 'crit_rate: 100', data), ENEMY({ hp: '10M', ...calm }), { durationS: 3.5, log: true });
    expect(releases(r.log)).toBe(1);
    expect(r.player.statuses.scream).toBeGreaterThan(0);
  });
});
