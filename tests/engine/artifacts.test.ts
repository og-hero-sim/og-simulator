/** Weapon artifacts and relics (user, 2026-12-12): data model, main stat, special-ability mods, relic stats, saves. */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { artifactMainStat, gearWithArtifact } from '../../src/engine/artifacts';
import { computeAccountStats } from '../../src/engine/accountStats';
import { runBattle } from '../../src/engine/combat/battle';
import { buildBreakdown } from '../../src/engine/combat/breakdown';
import type { BattleEvent, BattleResult } from '../../src/engine/combat/types';
import { formatIssue, loadGameData, loadProfile } from '../../src/engine/loader';
import { readDataDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { LayoutSchema } from '../../src/engine/model';
import { readAccount, writeAccount } from '../../src/engine/saves';
import { aggregateStats } from '../../src/engine/stats';
import { ENEMY, combatData, combatLoadout } from '../combat-fixture';

const G = 'source: manual, verified: true';
const BA = 'basic_attack: { damage: { ratio: 1, scales_with: atk }, cooldown: 1, accuracy: 1000 }';
const ART = (body: string, stat = 'dmg_reduction') => `artifact: { name: Test Artifact, main_stat: { stat: ${stat}, text: All DMG Reduction }, ${body}, ${G} }`;

const data = combatData([
  {
    path: 'gear/artifacts.yaml',
    text: `
- { id: artblade, name: Art Blade, slot: weapon, tags: [weapon], footprint: "#", ${BA},
    skill: { text: "", damage: { ratio: 1, scales_with: atk }, hits: 3, interval_s: 8, always_hit: true },
    effects: [
      { trigger: on_hit, target: enemy, action: apply_status, status: burn, stacks: 1 },
      { trigger: on_restun, target: player, action: apply_status, status: wish, stacks: 1 } ],
    ${ART(`mods: [
      { target: effect, match: { trigger: on_hit, action: apply_status, status: burn }, path: stacks, op: add, value: 3 },
      { target: skill, path: interval_s, op: add, value: -2, min_stars: 4 },
      { target: skill, path: hit_spacing_s, op: set, value: 0.1, assumption: "made-up spacing" },
      { target: effect, match: { trigger: on_restun }, path: trigger, op: set, value: on_stun, min_stars: 4 } ]`)}, ${G} }
- { id: badart, name: Bad Art, slot: weapon, tags: [weapon], footprint: "#", ${BA},
    ${ART(`mods: [{ target: effect, match: { trigger: on_heal }, path: event_pct, op: add, value: 15 }]`)}, ${G} }
- { id: dmgart, name: DMG Art, slot: weapon, tags: [weapon], footprint: "#", ${BA}, ${ART('mods: []', 'all_dmg_increase')}, ${G} }
- { id: poisonart, name: Poison Art, slot: weapon, tags: [weapon], footprint: "#", basic_attack: { damage: { ratio: 0.0001, scales_with: atk }, cooldown: 100, accuracy: 1000 },
    effects: [{ trigger: battle_start, target: enemy, action: apply_status, status: poison, stacks: 250 }],
    ${ART(`effects: [
      { trigger: on_status_applied, watch: any, params: { status: poison }, every: 120, every_combine: true, target: enemy, action: trigger_status, status: poison, max_stars: 3 },
      { trigger: on_status_applied, watch: any, params: { status: poison }, every: 60, every_combine: true, target: enemy, action: trigger_status, status: poison, min_stars: 4 } ]`)}, ${G} }
`,
  },
  {
    path: 'relics/test.yaml',
    text: `
- { id: goblet, name: Goblet, stat: poison_dmg_increase, stat_text: "Poison DMG", ${G} }
- { id: plume, name: Plume, stat: weapon_crit_dmg, stat_text: "Weapon Crit DMG", ${G} }
`,
  },
]);
const cfg = data.config!;

const profile = (extra: string) => {
  const r = loadProfile({ path: 'p.yaml', text: `basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\n${extra}` }, data);
  if (!r.profile) throw new Error(r.issues.map(formatIssue).join('\n'));
  return r.profile;
};
const weapon = (id: string, stars?: number) => `gear: { weapon: { id: ${id}, rarity: epic } }\n${stars !== undefined ? `artifacts: [{ id: ${id}, stars: ${stars} }]\n` : ''}`;

describe('artifact model', () => {
  const blade = data.gear.get('artblade')!;

  it('main stat: 25% at 0★, +3% per star, capped at 10★', () => {
    expect(artifactMainStat(cfg, blade.artifact!, undefined)).toEqual({ stat: 'dmg_reduction', amount: 25 });
    expect(artifactMainStat(cfg, blade.artifact!, 4)).toEqual({ stat: 'dmg_reduction', amount: 37 });
    expect(artifactMainStat(cfg, blade.artifact!, 10).amount).toBe(55);
    expect(artifactMainStat(cfg, blade.artifact!, 14).amount).toBe(55);
  });

  it('mods change the weapon by star: add, set, skill paths, matched effects only', () => {
    const at0 = gearWithArtifact(cfg, blade, 0);
    expect(at0.effects[0]!.stacks).toBe(4);
    expect(at0.skill!.interval_s).toBe(8);
    expect(at0.skill!.hit_spacing_s).toBe(0.1);
    expect(at0.effects[1]!.trigger).toBe('on_restun');
    const at4 = gearWithArtifact(cfg, blade, 4);
    expect(at4.skill!.interval_s).toBe(6);
    expect(at4.effects[1]!.trigger).toBe('on_stun');
    // The data itself is untouched.
    expect(blade.effects[0]!.stacks).toBe(1);
    expect(blade.skill!.interval_s).toBe(8);
  });

  it('adds the artifact effects for the stars', () => {
    const g = data.gear.get('poisonart')!;
    expect(gearWithArtifact(cfg, g, 3).effects.map((e) => e.every)).toEqual([undefined, 120]);
    expect(gearWithArtifact(cfg, g, 4).effects.map((e) => e.every)).toEqual([undefined, 60]);
  });

  it('a mod that matches nothing is reported', () => {
    const problems: string[] = [];
    gearWithArtifact(cfg, data.gear.get('badart')!, 0, problems);
    expect(problems).toHaveLength(1);
    const lo = buildLoadout(data, profile(weapon('badart', 0)), LayoutSchema.parse({ placements: [{ id: 'w', item: 'badart', x: 0, y: 0, rotation: 0, supply: false }] }));
    expect(lo.issues.map((i) => i.code)).toContain('bad_artifact');
  });
});

describe('artifact stars come from the account', () => {
  const place = [{ id: 'w', item: 'artblade', x: 0, y: 0, rotation: 0 as const, supply: false }];
  it('the placed weapon has the account stars; not listed = not owned: the weapon as it is (user, 2026-12-13)', () => {
    const lo0 = buildLoadout(data, profile(weapon('artblade', 0)), LayoutSchema.parse({ placements: place }));
    expect((lo0.entries.get('w')!.def as { skill?: { interval_s?: number } }).skill!.interval_s).toBe(8);
    expect((lo0.entries.get('w')!.def as { effects: { stacks?: number }[] }).effects[0]!.stacks).toBe(4);
    const none = buildLoadout(data, profile(weapon('artblade')), LayoutSchema.parse({ placements: place }));
    expect(none.entries.get('w')!.def).toBe(data.gear.get('artblade'));
    expect((none.entries.get('w')!.def as { effects: { stacks?: number }[] }).effects[0]!.stacks).toBe(1);
    const lo4 = buildLoadout(data, profile(weapon('artblade', 4)), LayoutSchema.parse({ placements: place }));
    expect((lo4.entries.get('w')!.def as { skill?: { interval_s?: number } }).skill!.interval_s).toBe(6);
  });

  it('the main stat counts while the weapon is equipped, placed or not', () => {
    const s = computeAccountStats(data, profile(weapon('dmgart', 2)), null);
    expect(s.detailed.all_dmg_increase).toBe(31);
    expect(s.parts.find((p) => p.stat === 'all_dmg_increase')!.label).toContain('Test Artifact (2★)');
    expect(computeAccountStats(data, profile('artifacts: [{ id: dmgart, stars: 2 }]\n'), null).detailed.all_dmg_increase).toBe(0);
    // Not owned: no main stat at all (not the 0★ 25%).
    expect(computeAccountStats(data, profile(weapon('dmgart')), null).detailed.all_dmg_increase).toBe(0);
    expect(computeAccountStats(data, profile(weapon('dmgart', 0)), null).detailed.all_dmg_increase).toBe(25);
  });

  it("battle warns about an artifact's assumed numbers", () => {
    const r = runBattle(buildLoadout(data, profile(weapon('artblade', 0)), LayoutSchema.parse({ placements: place })), ENEMY({ traits: ['short_time_limit'] }), { durationS: 0.1 });
    expect(r.warnings.some((w) => w.includes('made-up spacing'))).toBe(true);
    const none = runBattle(buildLoadout(data, profile(weapon('artblade')), LayoutSchema.parse({ placements: place })), ENEMY({ traits: ['short_time_limit'] }), { durationS: 0.1 });
    expect(none.warnings.some((w) => w.includes('made-up spacing'))).toBe(false);
  });
});

describe('artifact behaviour in battle', () => {
  const dmgTaken = (extra: string) => {
    const lo = combatLoadout([], '', data, extra);
    const r = runBattle(lo, ENEMY({ attacks: [{ damage: '100K', cooldown: 1, accuracy: 1000, hits: 1, crit_chance: 0 }], traits: ['short_time_limit'] }), { durationS: 1.05, log: true });
    return r.log.filter((e: BattleEvent) => e.type === 'damage' && e.side === 'enemy').map((e) => Math.round(e.amount!));
  };

  it('All DMG Reduction from gear and artifacts reduces the damage I take', () => {
    expect(dmgTaken('')).toEqual([100000]);
    expect(dmgTaken(weapon('artblade'))).toEqual([100000]); // not owned
    expect(dmgTaken(weapon('artblade', 0))).toEqual([75000]);
    expect(dmgTaken(weapon('artblade', 4))).toEqual([63000]);
  });

  it('skill hits use the skill hit spacing (hit_spacing_s)', () => {
    const lo = buildLoadout(data, profile(weapon('artblade', 0)), LayoutSchema.parse({ placements: [{ id: 'w', item: 'artblade', x: 0, y: 0, rotation: 0, supply: false }] }));
    const r = runBattle(lo, ENEMY({ traits: ['short_time_limit'] }), { durationS: 9, log: true });
    const t = r.log.filter((e) => e.type === 'damage' && e.side === 'player' && e.detail?.startsWith('skill')).map((e) => e.t);
    expect(t).toHaveLength(3);
    expect(Math.round((t[1]! - t[0]!) * 100) / 100).toBe(0.1);
    expect(Math.round((t[2]! - t[1]!) * 100) / 100).toBe(0.1);
  });

  it('every_combine: thresholds reached at once fire one combined activation', () => {
    const run = (stars: number) => {
      const lo = buildLoadout(data, profile(weapon('poisonart', stars)), LayoutSchema.parse({ placements: [{ id: 'w', item: 'poisonart', x: 0, y: 0, rotation: 0, supply: false }] }));
      const r = runBattle(lo, ENEMY({ traits: ['short_time_limit'] }), { durationS: 0.1, log: true });
      return r.log.filter((e) => e.type === 'effect' && e.detail?.includes('poison activates')).map((e) => e.detail);
    };
    // 250 Poison at once: 2 × 120 → one activation × 2; at 4★ 4 × 60 → one activation × 4.
    expect(run(0)).toHaveLength(1);
    expect(run(0)[0]).toContain('×2');
    expect(run(4)).toHaveLength(1);
    expect(run(4)[0]).toContain('×4');
  });
});

describe('relics', () => {
  it('add their stat to every build: 1% at 0★, +1% per star; not owned = nothing', () => {
    expect(computeAccountStats(data, profile(''), null).detailed.poison_dmg_increase).toBe(0);
    expect(computeAccountStats(data, profile('relics: [{ id: goblet, stars: 0 }]\n'), null).detailed.poison_dmg_increase).toBe(1);
    expect(computeAccountStats(data, profile('relics: [{ id: goblet, stars: 3 }]\n'), null).detailed.poison_dmg_increase).toBe(4);
    expect(computeAccountStats(data, profile('relics: [{ id: goblet, stars: 99 }]\n'), null).detailed.poison_dmg_increase).toBe(11);
  });

  it('Weapon Crit DMG only raises weapons', () => {
    const lo = combatLoadout(['sure', 'potion'], '', data, 'relics: [{ id: plume, stars: 4 }]\n');
    const { items } = aggregateStats(lo);
    expect(items.get('sure0')!.critDamage!.total).toBe(105);
  });

  it('artifacts and relics are saved in the account', () => {
    const p = profile('artifacts: [{ id: artblade, stars: 7 }]\nrelics: [{ id: goblet, stars: 2 }]\n');
    const back = readAccount(writeAccount(p, null)).profile;
    expect(back.artifacts).toEqual([{ id: 'artblade', stars: 7 }]);
    expect(back.relics).toEqual([{ id: 'goblet', stars: 2 }]);
  });
});

describe('the real artifacts and relics', () => {
  const files = readDataDir(join(__dirname, '..', '..', 'data'));
  const res = loadGameData(files);
  const real = res.data;
  const at = (id: string, stars: number) => gearWithArtifact(real.config!, real.gear.get(id)!, stars, (problems ??= []));
  let problems: string[] | undefined;

  it('load, with 6 artifacts and 6 relics, every mod finding its target', () => {
    expect(res.errors.map(formatIssue)).toEqual([]);
    expect([...real.gear.values()].filter((g) => g.artifact).map((g) => g.artifact!.name).sort()).toEqual(["Banshee's Hairpin", "Belladonna's Tear", 'Flameheart', 'Lifespring', 'Shattered Skyshard', 'Spine of Hatred']);
    expect(real.relics.size).toBe(6);
    problems = [];
    for (const g of real.gear.values()) if (g.artifact) for (const s of [0, 4, 10]) gearWithArtifact(real.config!, g, s, problems);
    expect(problems).toEqual([]);
  });

  it('Flameheart: basic attack Burn 1 + 3; 4★ skill every 6 s', () => {
    // 1 Burn, plus 3 that Burn Inflict doesn't raise (the card shows 4.5 at +50%).
    const burn = at('primal_flame', 0).effects.find((e) => e.trigger === 'on_hit')!;
    expect([burn.stacks, burn.stacks_flat]).toEqual([1, 3]);
    expect(at('primal_flame', 3).skill!.interval_s).toBe(8);
    expect(at('primal_flame', 4).skill!.interval_s).toBe(6);
  });

  it('Spine of Hatred: lethal save costs 4 (+4); 4★ adds a Spike trigger to every item but Ring of Chaotic Spikes', () => {
    const lethal = at('spiral_spear', 0).effects.find((e) => e.action === 'prevent_lethal')!;
    expect([lethal.stacks, lethal.stacks_growth]).toEqual([4, 4]);
    expect(at('spiral_spear', 3).effects.find((e) => e.action === 'trigger_status')!.count).toBe(6);
    const extra = (s: number) => at('spiral_spear', s).effects.find((e) => e.player_stat === 'spike_extra_triggers')?.amount;
    expect([extra(3), extra(4)]).toEqual([undefined, 1]);
    const ring = real.gear.get('ring_of_chaotic_spikes')!.effects.filter((e) => e.action === 'trigger_status');
    expect(ring.map((e) => e.no_extra_triggers)).toEqual([true, true]);
  });

  it('Lifespring: Block conversion 40%, 80% at 4★', () => {
    const pcts = (s: number) => at('staff_of_vitality', s).effects.filter((e) => e.action === 'gain_block').map((e) => e.event_pct);
    expect(pcts(0)).toEqual([40, 40]);
    expect(pcts(4)).toEqual([80, 80]);
  });

  it('Shattered Skyshard: meteors +3.12x ATK each (6.24x at 4★), 10 per second (assumed); 4★ every Stun makes a Wish', () => {
    expect(at('meteor_hammer', 0).skill!.damage!.ratio).toBeCloseTo(8.12);
    expect(at('meteor_hammer', 4).skill!.damage!.ratio).toBeCloseTo(11.24);
    expect(at('meteor_hammer', 0).skill!.hit_spacing_s).toBe(0.1);
    expect(at('meteor_hammer', 0).effects.find((e) => e.status === 'wish')!.trigger).toBe('on_restun');
    expect(at('meteor_hammer', 4).effects.find((e) => e.status === 'wish')!.trigger).toBe('on_stun');
    expect(real.gear.get('meteor_hammer')!.artifact!.mods.find((m) => m.path === 'hit_spacing_s')!.assumption).toMatch(/ASSUMED/);
  });

  it("Belladonna's Tear: a Poison activation per 120 Poison (60 at 4★)", () => {
    expect(at('elderwood_bow', 0).effects.filter((e) => e.every !== undefined).map((e) => e.every)).toEqual([120]);
    expect(at('elderwood_bow', 4).effects.filter((e) => e.every !== undefined).map((e) => e.every)).toEqual([60]);
  });
});

/** A chapter build of the owner's (2026-12-29): survive until the enemy goes Berserk at 20 s, when it all goes off at once. */
describe("Elderwood Bow with Belladonna's Tear and a Mythic Nature's Ring", () => {
  const real = loadGameData(readDataDir(join(__dirname, '../../data'))).data;
  const fight = (rarity: string) => {
    const p = loadProfile({ path: 'p.yaml', text: `basic_stats: { hp: 1B, atk: 100K, initial_block: 0 }\nheroes: [{ id: lua, stars: 9 }]\ngear: { weapon: { id: elderwood_bow, rarity: legendary }, rings: [{ id: natures_ring, rarity: ${rarity} }] }\nartifacts: [{ id: elderwood_bow, stars: 4 }]\n` }, real);
    if (!p.profile) throw new Error(p.issues.map(formatIssue).join('\n'));
    const at = [['elderwood_bow', 0, 0], ['natures_ring', 6, 5], ['venomous_fairy', 4, 0], ['venomous_fairy', 6, 0], ['venomous_fairy', 4, 2], ['venomous_fairy', 6, 2]] as const;
    const lo = buildLoadout(real, p.profile, LayoutSchema.parse({ hero: 'lua', placements: at.map(([item, x, y], i) => ({ id: `p${i}`, item, x, y, rotation: 0, supply: false })) }));
    expect(lo.layout.issues).toEqual([]);
    return runBattle(lo, ENEMY({ attacks: [], hp: '900B' }), { mode: 'stage', durationS: 20.9, log: true, seed: 1 });
  };
  const hits = (r: BattleResult) => r.log.filter((e) => e.type === 'damage' && e.side === 'player' && /poison/i.test(e.detail ?? ''));

  it('the stacks the ring adds count as inflicted, so the artifact deals one big Poison hit then', () => {
    const near = (log: BattleEvent[]) => log.filter((e) => e.t > 19.95 && e.t < 20.4);
    const [with25, without] = [near(hits(fight('mythic'))), near(hits(fight('legendary')))];
    expect(with25.length).toBeGreaterThan(without.length);
    const top = (l: BattleEvent[]) => Math.max(...l.map((e) => e.amount ?? 0));
    expect(top(with25)).toBeGreaterThan(3 * top(without));
  });

  it('the breakdown counts every time Poison acted, the ones the artifact and the bow set off too (owner, 2026-12-30)', () => {
    const r = fight('mythic');
    const poison = buildBreakdown(r, 'player', { status: (id) => id, stat: (id) => id }).tabs.find((t) => t.key === 'status:poison')!;
    const row = poison.rows.find((x) => x.source === 'status:poison')!;
    expect(row.fires).toBe(hits(r).length);
    // Every 2 s by itself: 10 times at most in 20.9 s.
    expect(row.procs!.hits).toBeLessThanOrEqual(10);
    expect(row.fires).toBeGreaterThan(row.procs!.hits);
  });
});
