/** Total ATK that carries over between fights (Meow Mage's Meow!, user 2026-12-12): the build's carried_atk: the flat bonus the stats page adds to base ATK. */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runBattle } from '../../src/engine/combat/battle';
import { buildPlayer } from '../../src/engine/combat/setup';
import { carryOverAtkSources } from '../../src/engine/combat/skillSources';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout, type Loadout } from '../../src/engine/loadout';
import { ItemEffectSchema, LayoutSchema, ProfileSchema } from '../../src/engine/model';
import { readBuild, writeBuild } from '../../src/engine/saves';
import { ENEMY, combatData, combatLoadout } from '../combat-fixture';

const SRC = 'source: manual, verified: true';
const ATK_EFFECT = (carry: boolean) => `{ trigger: passive, target: player, action: add_player_stat, player_stat: all_dmg_increase, amount: 0 }, { trigger: on_hit, watch: any, target: player, action: add_atk_pct, amount: 1${carry ? ', carries_over: true' : ''} }`;
/** A hero "tester" whose skill gains Total ATK on hit (carrying over or not), and a "helper" whose skill can be linked. */
function data(carry: boolean) {
  return combatData([
    {
      path: 'heroes/test.yaml',
      text: [
        `- { id: tester, name: Tester, class: warrior, rarity: legendary, base_supply_ability: 10, skills: [{ id: t_skill, name: Purr, text: "" }], skill_effects: { t_skill: { status: complete, effects: [${ATK_EFFECT(carry)}] } }, ${SRC} }`,
        `- { id: helper, name: Helper, class: warrior, rarity: rare, base_supply_ability: 10, skills: [{ id: h_skill, name: H Skill, text: "" }], skill_effects: { h_skill: { status: complete, effects: [] } }, ${SRC} }`,
      ].join('\n'),
    },
  ]);
}
const profile = (active: string, links = '') => `heroes: [{ id: tester, stars: 8 }, { id: helper, stars: 8${links ? `, links: [${links}]` : ''} }]\nactive_hero: ${active}\n`;
const withCarried = (lo: Loadout, atk: string | number | undefined): Loadout => ({ ...lo, layoutData: { ...lo.layoutData, ...(atk === undefined ? {} : { carried_atk: atk }) } });
const firstHit = (lo: Loadout) => runBattle(lo, ENEMY({ hp: '900B', traits: ['short_time_limit'] }), { durationS: 2, log: true, seed: 2 }).log.find((e) => e.type === 'damage' && e.side === 'player' && e.detail?.startsWith('weapon'))!.amount!;

describe('carried-over Total ATK', () => {
  it('starts the battle with the typed bonus ATK when the hero has a carry-over ATK skill', () => {
    const lo = combatLoadout(['blade'], '', data(true), profile('tester'));
    const atk = buildPlayer(lo).player.atk;
    expect(buildPlayer(lo).player.atkPct).toBe(0);
    // Half my ATK as bonus = +50% Total ATK.
    expect(buildPlayer(withCarried(lo, atk / 2)).player.atkPct).toBeCloseTo(50, 9);
    expect(firstHit(withCarried(lo, atk / 2))).toBeCloseTo(firstHit(lo) * 1.5, 0);
  });

  it('reads abbreviated numbers like the stats page shows them', () => {
    const lo = combatLoadout(['blade'], '', data(true), profile('tester'));
    const atk = buildPlayer(lo).player.atk;
    expect(buildPlayer(withCarried(lo, '1.2M')).player.atkPct).toBeCloseTo((100 * 1_200_000) / atk, 9);
  });

  it('keeps stacking on top of it during the battle', () => {
    const base = combatLoadout(['blade'], '', data(true), profile('tester'));
    const lo = withCarried(base, buildPlayer(base).player.atk / 2);
    const notes = runBattle(lo, ENEMY({ hp: '900B', traits: ['short_time_limit'] }), { durationS: 3, log: true, seed: 2 }).log.filter((e) => e.type === 'note' && e.detail?.includes('Total ATK'));
    expect(notes[0]!.detail).toMatch(/now \+51(\.0+\d*)?%/);
  });

  it('does nothing when the skill resets after each fight, or the build has no such skill', () => {
    expect(buildPlayer(withCarried(combatLoadout(['blade'], '', data(false), profile('tester')), 50)).player.atkPct).toBe(0);
    expect(buildPlayer(withCarried(combatLoadout(['blade'], '', data(true), profile('helper')), 50)).player.atkPct).toBe(0);
  });

  it('names what carries ATK over: the hero\'s own skill or a skill link', () => {
    expect(carryOverAtkSources(combatLoadout([], '', data(true), profile('tester')))).toEqual(['Tester: Purr']);
    expect(carryOverAtkSources(combatLoadout([], '', data(true), profile('helper')))).toEqual([]);
    expect(carryOverAtkSources(combatLoadout([], '', data(false), profile('tester')))).toEqual([]);
    const linked = combatLoadout([], '', data(true), profile('helper', 't_skill'));
    expect(carryOverAtkSources(linked)).toEqual(['Tester: Purr']);
    expect(buildPlayer(withCarried(linked, buildPlayer(linked).player.atk / 5)).player.atkPct).toBeCloseTo(20, 9);
  });

  it('only allows carries_over on add_atk_pct effects', () => {
    expect(ItemEffectSchema.safeParse({ trigger: 'on_hit', target: 'player', action: 'add_atk_pct', amount: 1, carries_over: true }).success).toBe(true);
    expect(ItemEffectSchema.safeParse({ trigger: 'on_hit', target: 'player', action: 'heal', value: 1, carries_over: true }).success).toBe(false);
  });

  it('is on for Meow Mage\'s Meow! in the real data', () => {
    const res = loadGameDataFromDir(join(__dirname, '..', '..', 'data'));
    const d = res.data!;
    const prof = ProfileSchema.parse({ basic_stats: { hp: 1000, atk: 100, initial_block: 0 }, heroes: [{ id: 'meow_mage', stars: 8 }], active_hero: 'meow_mage' });
    expect(carryOverAtkSources(buildLoadout(d, prof, LayoutSchema.parse({ placements: [] })))).toEqual(['Meow Mage: Meow!']);
  });
});

describe('carried ATK in saved builds', () => {
  it('is saved with the build and read back', () => {
    const text = writeBuild(LayoutSchema.parse({ name: 'endless', hero: 'tester', placements: [], carried_atk: '1.2M' }));
    expect(text).toMatch(/carried_atk: 1.2M/);
    expect(readBuild(text).layout.carried_atk).toBe('1.2M');
  });

  it('is left out at 0, and older builds without it load as 0', () => {
    expect(writeBuild(LayoutSchema.parse({ name: 'x', placements: [], carried_atk: 0 }))).not.toMatch(/carried_atk/);
    const old = readBuild('version: 10\nname: old\nhero: meow_mage\nplacements: []\n').layout;
    expect(old.carried_atk ?? 0).toBe(0);
  });

  it('drops the short-lived % version (those builds start at 0)', () => {
    const l = readBuild('version: 10\nname: old\nhero: meow_mage\ncarried_atk_pct: 40\nplacements: []\n').layout;
    expect(l.carried_atk ?? 0).toBe(0);
    expect(l.carried_atk_pct).toBeUndefined();
    expect(writeBuild(l)).not.toMatch(/carried_atk/);
  });
});
