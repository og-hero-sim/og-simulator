/** Spike and dodge archetypes (2026-10-17): batch 4 items, evade vs status damage, skills that are evaded or miss. */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runBattle } from '../../src/engine/combat/battle';
import { loadProfile } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { LayoutSchema } from '../../src/engine/model';
import { markRepeats } from '../../src/ui/components/BagGrid';
import { ENEMY, combatData, combatLoadout } from '../combat-fixture';

const real = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const calm = { traits: ['short_time_limit'] };
const atk = (damage: string, accuracy = 1000, cooldown = 1) => [{ damage, cooldown, accuracy, hits: 1, crit_chance: 0 }];

describe('batch 4 items', () => {
  it('Spiked Armor: Max HP +40% (HP rises too), then 5 Spike every 3.5 s', () => {
    const r = runBattle(combatLoadout(['spiked_armor'], '', real), ENEMY({ hp: '100B', ...calm }), { durationS: 3.6 });
    expect(r.player.maxHp).toBeCloseTo(1_400_000);
    expect(r.player.hp).toBeCloseTo(1_400_000);
    expect(r.player.statuses.spike).toBe(5);
  });

  it('Shadow Hunter attacks (2 hits) on each dodge; Black Bow makes its next attack hit twice', () => {
    const fight = (items: string[]) => runBattle(combatLoadout(items, '', real), ENEMY({ hp: '100B', attacks: atk('1', 0, 0.5), ...calm }), { durationS: 1.95, log: true, seed: 2 });
    const hunter = fight(['shadow_hunter']);
    expect(hunter.items.shadow_hunter0!.attacks).toBeGreaterThan(0); // its own cooldown is 2 s: these attacks came from dodges
    const later = runBattle(combatLoadout(['black_bow'], '', real), ENEMY({ hp: '100B', attacks: atk('1', 0, 0.5), ...calm }), { durationS: 2.25, log: true, seed: 2 });
    expect(later.log.find((e) => e.type === 'attack' && e.source === 'black_bow0')!.detail).toContain('(2 hits)');
  });

  it('Black Feather: below 50% HP, evade for 1 s per Black Feather in the bag', () => {
    const r = runBattle(combatLoadout(['black_feather@0,0', 'black_feather@2,0'], '', real), ENEMY({ hp: '100B', attacks: atk('600K'), ...calm }), { durationS: 1.1, log: true });
    expect(r.log.some((e) => e.detail?.includes('evade on') && e.detail.includes('for 2s'))).toBe(true);
  });
});

describe('evade vs status damage and skills', () => {
  const data = combatData([
    {
      path: 'items/skillburn.yaml',
      text: `- { id: burn_totem, name: Burn Totem, rarity: rare, tags: [tool], footprint: "#", value: 0, skill: { text: Flare, damage: { ratio: 0.01, scales_with: atk }, interval_s: 1, accuracy: 1000 }, effects: [{ trigger: on_skill_hit, target: enemy, action: trigger_status, status: burn, count: 2 }], source: manual, verified: true }`,
    },
  ]);
  it("an evaded skill hit activates no Burn, like a miss (owner, 2026-12-27); after Evade it does again", () => {
    const enemy = ENEMY({ hp: '100B', starting_statuses: [{ status: 'evade', stacks: 1, duration: 1.5 }], ...calm });
    const r = runBattle(combatLoadout(['burnstart', 'burn_totem@2,0'], '', data), enemy, { durationS: 2.35, log: true });
    const burns = r.log.filter((e) => e.type === 'damage' && e.detail?.includes('(burn)'));
    expect(r.log.some((e) => e.detail?.includes('evades'))).toBe(true);
    expect(burns.filter((e) => e.t < 1.5)).toHaveLength(0);
    expect(burns.filter((e) => e.t >= 1.5).length).toBeGreaterThanOrEqual(2); // the skill's 2, and its hit sets Burn off too
  });
  it("Evade doesn't stop status damage that no hit sets off", () => {
    const timed = combatData([
      {
        path: 'items/timedburn.yaml',
        text: `- { id: burn_clock, name: Burn Clock, rarity: rare, tags: [tool], footprint: "#", value: 0, effects: [{ trigger: timer, interval_s: 1, target: enemy, action: trigger_status, status: burn, count: 1 }], source: manual, verified: true }`,
      },
    ]);
    const enemy = ENEMY({ hp: '100B', starting_statuses: [{ status: 'evade', stacks: 1, duration: 30 }], ...calm });
    const r = runBattle(combatLoadout(['burnstart', 'burn_clock@2,0'], '', timed), enemy, { durationS: 1.35, log: true });
    expect(r.log.filter((e) => e.type === 'damage' && e.detail?.includes('(burn)'))).toHaveLength(1);
  });
  it('a skill that misses its accuracy roll activates no Burn (raid recordings, 2026-12-27)', () => {
    const sure = combatData([
      {
        path: 'items/skillmiss.yaml',
        text: `- { id: burn_totem, name: Burn Totem, rarity: rare, tags: [tool], footprint: "#", value: 0, skill: { text: Flare, damage: { ratio: 0.01, scales_with: atk }, interval_s: 1, accuracy: 0 }, effects: [{ trigger: on_skill_hit, target: enemy, action: trigger_status, status: burn, count: 2 }], source: manual, verified: true }`,
      },
    ]);
    // The lowest hit chance is 25%, so look at a few seeds: at least 2 Burns after a hit, none after a miss.
    const seen = { hit: 0, missed: 0 };
    for (let seed = 1; seed <= 12; seed++) {
      const r = runBattle(combatLoadout(['burnstart', 'burn_totem@2,0'], '', sure), ENEMY({ hp: '100B', ...calm }), { durationS: 1.35, log: true, seed });
      const missed = r.log.some((e) => e.detail?.includes('skill missed'));
      seen[missed ? 'missed' : 'hit']++;
      const burns = r.log.filter((e) => e.type === 'damage' && e.detail?.includes('(burn)')).length;
      if (missed) expect(burns).toBe(0);
      else expect(burns).toBeGreaterThanOrEqual(2);
    }
    expect(seen.hit).toBeGreaterThan(0);
    expect(seen.missed).toBeGreaterThan(0);
  });
});

describe('limits on dodge effects (two raid recordings, 2026-12-25)', () => {
  /** Every attack misses: `hits` at once, every 0.4 s. */
  const flurry = (hits: number) =>
    ENEMY({ hp: '100B', starting_statuses: [], attacks: [{ damage: '1', cooldown: 0.4, accuracy: 0, hits, crit_chance: 0 }], ...calm });
  // Raven's Outlaw Tactics evades everything for the first 3 s.
  const raven = loadProfile(
    { path: 'p.yaml', text: 'basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\nheroes: [{ id: raven, stars: 8, links: [agile_movement] }, { id: acrobat, stars: 8 }]\nactive_hero: raven\n' },
    real,
  ).profile!;

  it("Acrobat's Agile Movement adds +10% at most once a second", () => {
    const lo = buildLoadout(real, raven, LayoutSchema.parse({ placements: [] }));
    const r = runBattle(lo, flurry(4), { durationS: 2.9, log: true, seed: 1 });
    const gains = r.log.filter((e) => e.detail?.includes('all_dmg_increase +10 for 2s')).map((e) => e.t);
    expect(r.log.filter((e) => /evades|dodges/.test(e.detail ?? '')).length).toBeGreaterThan(20);
    expect(gains.length).toBeGreaterThan(1);
    for (let i = 1; i < gains.length; i++) expect(gains[i]! - gains[i - 1]!).toBeGreaterThanOrEqual(1 - 1e-9);
  });

  it('Winged Boots give 1 Swift for misses that come together', () => {
    const swift = (hits: number) => {
      const lo = buildLoadout(real, raven, LayoutSchema.parse({ placements: [{ item: 'winged_boots', x: 0, y: 0 }] }));
      return runBattle(lo, flurry(hits), { durationS: 2.9, seed: 1 }).player.statuses.swift;
    };
    expect(swift(1)).toBe(7);
    expect(swift(4)).toBe(7);
  });
});

describe('dots', () => {
  it('a second dot on an item already touched is drawn hollow (it counts once)', () => {
    const out = markRepeats([
      { status: 'touches', target: 'bow' },
      { status: 'touches', target: 'bow' },
      { status: 'touches', target: 'gloves' },
      { status: 'empty' },
    ]);
    expect(out.map((d) => d.status)).toEqual(['touches', 'repeat', 'touches', 'empty']);
  });
});
