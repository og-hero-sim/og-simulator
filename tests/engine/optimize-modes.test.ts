/** Each mode's own Optimize (user, 2026-12-24): its rules, its opponent, and what counts as better. */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runBattle } from '../../src/engine/combat/battle';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { LayoutSchema } from '../../src/engine/model';
import { type OptimizeOptions, optimize, optimizeStaged } from '../../src/engine/optimize';
import { damageScore, matchScore, scoredBattle } from '../../src/engine/optimizer/score';
import { bagForMode, optimizeSetup } from '../../src/ui/state/optimizeSetup';
import { DATA_, ENEMY, combatLoadout, combatProfile } from '../combat-fixture';

const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
const run = <T, R>(g: Generator<T, R>) => {
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value;
};
const battle = (b: object) => LayoutSchema.parse({ placements: [], battle: b }).battle;

describe('what each mode optimizes for', () => {
  it('Arena is always played by Arena rules, whatever the build was last fought in', () => {
    for (const b of [undefined, battle({ mode: 'stage' }), battle({ mode: 'raid', enemy: 'raid_boss' })]) {
      expect(optimizeSetup(data, 'arena', b)).toMatchObject({ mode: 'arena', goal: 'win', against: 'builds', shopItems: true });
      expect(optimizeSetup(data, 'arena', b).problem).toBeUndefined();
    }
    expect(data.config!.modes.arena!.berserk_start_seconds).toBe(15);
  });

  it('a raid is about damage to the raid boss, without shop items', () => {
    const s = optimizeSetup(data, 'raid', undefined);
    expect(s).toMatchObject({ mode: 'raid', goal: 'damage', shopItems: false, against: 'enemy' });
    expect(s.enemy!.fights.map((f) => f.name)).toEqual([data.enemies.get('raid_boss')!.name]);
  });

  it("chapters use the Battle page's enemy and kind of fight, and ask for one when there's none", () => {
    const enemy = { id: 'custom_enemy', name: 'Slime', hp: '1M', atk: 1 };
    expect(optimizeSetup(data, 'chapter', battle({ mode: 'boss_rush', enemy, chapter: { number: 10 } }))).toMatchObject({ mode: 'boss_rush', goal: 'win', enemy: { name: 'Slime (chapter 10)' } });
    expect(optimizeSetup(data, 'chapter', battle({ mode: 'gauntlet', enemies: [enemy, enemy, enemy, enemy] })).enemy!.fights).toHaveLength(4);
    expect(optimizeSetup(data, 'chapter', undefined)).toMatchObject({ pickOnBattlePage: true });
    // Another mode's enemy isn't a chapter's.
    expect(optimizeSetup(data, 'chapter', battle({ mode: 'raid', enemy: 'raid_boss' })).enemy).toBeUndefined();
  });

  it('testing follows its Battle page: the dummy for damage, the sandbox enemy to win, with the typed time limit', () => {
    expect(optimizeSetup(data, 'testing', battle({ mode: 'target_dummy', enemy: 'target_dummy', duration_s: 60 }))).toMatchObject({ kind: 'dummy', goal: 'damage', shopItems: true, durationS: 60 });
    expect(optimizeSetup(data, 'testing', battle({ mode: 'sandbox', enemy: { id: 'x', name: 'X', hp: '1M', atk: 1 }, duration_s: 12 }))).toMatchObject({ kind: 'sandbox', goal: 'win', durationS: 12 });
  });

  it('Endless Tower and Double Up say why they can\'t run', () => {
    for (const s of ['endless', 'double_up'] as const) {
      const setup = optimizeSetup(data, s, undefined);
      expect(setup.problem).toMatch(/monsters aren't entered/);
      expect(setup.pickOnBattlePage).toBeUndefined();
    }
  });

  it("a raid bag leaves shop items and pets' items out, and keeps gear and starting equipment", () => {
    const gear = [...data.gear.keys()][0]!;
    const spawn = [...data.items.values()].find((i) => i.kind === 'pet_spawn')!.id;
    const ps = [{ item: 'rock' }, { item: 'rock', supply: true }, { item: gear }, { item: spawn }];
    expect(bagForMode(data, { shopItems: false, pets: false }, ps)).toEqual({ placements: ps.slice(1, 3), left: [ps[0]] });
    expect(bagForMode(data, { shopItems: true, pets: true }, ps)).toEqual({ placements: ps, left: [] });
  });
});

describe('optimizing for damage', () => {
  const OPTS: OptimizeOptions = { seeds: 1, iterations: 60, shieldWeight: 0, allowItemChanges: false, temperature: 0, seedBase: 1, searchSeed: 7, durationS: 4.5, goal: 'damage' };
  const base = LayoutSchema.parse({ placements: [{ id: 'staff', item: 'staff', x: 0, y: 0 }, { id: 'bolt', item: 'bolt', x: 5, y: 4 }] });
  const sponge = [{ name: 'Sponge', enemy: [ENEMY({ hp: '100B', traits: ['short_time_limit'] })] }];

  it('scores % more damage than the starting build and keeps the build that deals the most', () => {
    const res = run(optimize(DATA_, combatProfile(), base, sponge, OPTS));
    expect(res.start.meanScore).toBe(0);
    expect(res.best.meanScore).toBeGreaterThan(0);
    const dealt = res.candidates.map((c) => c.opponents[0]!.dealt);
    expect(res.best.opponents[0]!.dealt).toBe(Math.max(...dealt));
    expect(res.best.objective).toBeCloseTo(damageScore(res.best.opponents[0]!.dealt, res.damageRef!));
    expect(damageScore(300, 200)).toBeCloseTo(50);
  });

  it('several runs are measured against the same start', () => {
    const res = run(optimizeStaged(DATA_, combatProfile(), base, sponge, { ...OPTS, iterations: 20 }, { first: 'series', a: 2, b: 0 }));
    for (const c of res.candidates) expect(c.meanScore).toBeCloseTo(damageScore(c.opponents[0]!.dealt, res.start.opponents[0]!.dealt));
  });

  it('never adds a shop item when the mode has none', () => {
    const res = run(optimize(DATA_, combatProfile(), base, sponge, { ...OPTS, allowItemChanges: true, shopItems: false, valueBudget: 999 }));
    expect(res.candidates.length).toBeGreaterThan(1);
    for (const c of res.candidates) expect(c.placements.filter((p) => !p.supply).map((p) => p.item).sort()).toEqual(['bolt', 'staff']);
  });
});

describe('a run of several fights', () => {
  it('counts enemies that were never reached as full HP, so getting further scores better', () => {
    const lo = buildLoadout(DATA_, combatProfile(), combatLoadout([]).layoutData);
    const killer = ENEMY({ hp: '1M', attacks: [{ damage: '100M', cooldown: 0.5, accuracy: 1000, hits: 1, crit_chance: 0 }] });
    const lost = runBattle(lo, [killer, killer, killer, killer], { mode: 'gauntlet' });
    expect(lost.fights).toHaveLength(1);
    expect(matchScore(scoredBattle(lost, 4), 0).foeHpPct).toBeCloseTo(100);
    const last = { ...scoredBattle(lost, 4), fightsLeft: 0 };
    expect(matchScore(last, 0).foeHpPct).toBeCloseTo(25);
  });
});
