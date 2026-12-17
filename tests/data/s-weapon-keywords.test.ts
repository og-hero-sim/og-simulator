/** The blue tap-for-definition keywords on S weapons, and those weapons' skills, as the game shows them (user's screenshots, 2026-12-13). */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';

const d = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;

describe('S weapon keywords', () => {
  it('the statuses carry the in-game popup text, with the old text kept as a correction', () => {
    const cases: [string, string][] = [
      ['wish', 'When Meteor Hammer activates its skill, meteors fall equal to the number of times Wish was made.'],
      ['scream', 'When Deathrattle activates its skill, it deals DMG equal to the accumulated Scream.'],
      ['charge', "Increases DMG dealt by Omnicleaver's skill."],
    ];
    for (const [id, text] of cases) {
      const s = d.statuses.get(id)!;
      expect(s.description).toBe(text);
      expect(s.corrections?.some((c) => c.field === 'description')).toBe(true);
    }
  });

  it('the weapon skills have their in-game names', () => {
    const names = Object.fromEntries(['meteor_hammer', 'deathrattle', 'omnicleaver', 'thunderbolt_spike'].map((id) => [id, d.gear.get(id)!.skill!.name]));
    expect(names).toEqual({ meteor_hammer: 'Armageddon', deathrattle: 'Echoing Pain', omnicleaver: 'World Split', thunderbolt_spike: 'Raining Lightning' });
  });

  it('Meteor Hammer: a meteor is 5.0x ATK (37.60M beside a 9.02M 1.2x basic attack), one per Wish, none without', () => {
    const s = d.gear.get('meteor_hammer')!.skill!;
    expect(s.damage!.ratio).toBe(5);
    expect(s.hits).toBe(0);
    expect(s.extra_hits_per_status).toBe('wish');
    expect(d.gear.get('meteor_hammer')!.corrections).toContainEqual(expect.objectContaining({ field: 'skill.damage.ratio', wiki: 1.2 }));
  });

  it('Thunderbolt Spike has no skill timer, only the Skill Gauge', () => {
    const s = d.gear.get('thunderbolt_spike')!.skill!;
    expect(s.gauge).toBe(true);
    expect(s.interval_s).toBeUndefined();
    expect(s.hits).toBe(3);
  });

  it('Deathrattle releases Scream when taking lethal DMG', () => {
    const g = d.gear.get('deathrattle')!;
    expect(g.skill!.trigger_text).toBe('Activates when taking lethal DMG');
    expect(g.effects.find((e) => e.action === 'release_counter')!.trigger).toBe('on_lethal');
  });
});

describe("Primal Flame's Burn Inflict +50% (legendary)", () => {
  it('is a stat line, so it counts for every Burn I inflict, not just Primal Flame\'s own', () => {
    expect(d.gear.get('primal_flame')!.stat_lines).toContainEqual(expect.objectContaining({ rarity: 'legendary', stat: 'burn_inflict_increase', amount: 50 }));
  });

  it('Ignite-style 10 Burn becomes 15; 1 Burn (1.5) alternates 2, 1, 2 (rounds up first)', async () => {
    const { runBattle } = await import('../../src/engine/combat/battle');
    const { ENEMY, combatLoadout } = await import('../combat-fixture');
    const calm = { hp: '100B', traits: ['short_time_limit'] };
    const ten = runBattle(combatLoadout(['burnstart'], 'burn_inflict_increase: 50'), ENEMY(calm), { durationS: 0.5, log: true });
    expect(ten.log.filter((e) => e.type === 'status' && e.source === 'burnstart0').map((e) => e.amount)).toEqual([15]);
    // burner inflicts 1.5 per hit: the same as 1 Burn with +50%.
    const one = runBattle(combatLoadout(['burner']), ENEMY(calm), { durationS: 3.5, log: true });
    expect(one.log.filter((e) => e.type === 'status' && e.source === 'burner0').map((e) => e.amount)).toEqual([2, 1, 2]);
  });
});
