/** Testing modes (user, 2026-12-12): Sandbox and Target dummy; Endless Tower / Double Up are set up but not simulated yet. */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runBattle } from '../../src/engine/combat/battle';
import { resolveEnemies } from '../../src/engine/combat/montecarlo';
import { loadProfile } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { LayoutSchema } from '../../src/engine/model';
import { endlessWave } from '../../src/ui/components/BattleTab';

const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const profile = loadProfile({ path: 'p.yaml', text: 'basic_stats: { hp: 5M, atk: 1.5M, initial_block: 0 }\nheroes: [{ id: erwen, stars: 3 }]\nactive_hero: erwen\n' }, data).profile!;
const lo = buildLoadout(data, profile, LayoutSchema.parse({ placements: [{ item: 'hunters_bow', x: 0, y: 0 }] }));
const battle = (b: Record<string, unknown>) => LayoutSchema.parse({ battle: b }).battle!;

describe('target dummy', () => {
  const b = battle({ mode: 'target_dummy', enemy: 'target_dummy', seed: 1, duration_s: 20 });
  const r = runBattle(lo, resolveEnemies(data, b), { mode: 'target_dummy', seed: 1, durationS: 20 });
  it('never attacks, survives the whole time limit, and is scored by damage per second', () => {
    expect(data.config!.modes.target_dummy!.score).toBe('damage');
    expect(r.duration).toBeCloseTo(20, 1);
    expect(r.enemy.damageDealt).toBe(0);
    expect(r.player.damageDealt).toBeGreaterThan(0);
    expect(r.dps).toBeCloseTo(r.player.damageDealt / r.duration, 3);
  });
  it('raids are scored by damage too; other modes by winning', () => {
    expect(data.config!.modes.raid!.score).toBe('damage');
    expect(data.config!.modes.stage!.score).toBe('win');
    expect(data.config!.modes.sandbox!.score).toBe('win');
  });
});

describe('sandbox', () => {
  it('a single fight against a typed-in enemy, with any time limit', () => {
    const b = battle({ mode: 'sandbox', seed: 2, duration_s: 45, enemy: { name: 'Practice', hp: '900B', atk: 0, block: 0, attacks: [] } });
    const r = runBattle(lo, resolveEnemies(data, b), { mode: 'sandbox', seed: 2, durationS: 45 });
    expect(r.duration).toBeCloseTo(45, 1);
  });
});

describe('Endless Tower and Double Up', () => {
  it("are 'later' modes: setting one up says it isn't simulated yet", () => {
    for (const mode of ['endless_tower', 'double_up']) {
      expect(data.config!.modes[mode]!.later).toBe(true);
      expect(() => runBattle(lo, resolveEnemies(data, battle({ mode, enemy: 'target_dummy' })), { mode })).toThrow(/isn't simulated yet/);
    }
  });
  it('Endless Tower: 4 rounds a line, 7 lines, then from monster 1 again at round 29; stats ×1.3 a round (compounding)', () => {
    const cfg = data.config!.endless_tower!;
    expect(cfg).toMatchObject({ waves: 100, line_length: 4, lines: 7, stat_growth_pct: 30, stat_growth: 'compound', heroes: 2 });
    expect(endlessWave(cfg, 1)).toMatchObject({ line: 1, monster: 1, statPct: 100 });
    expect(endlessWave(cfg, 4)!.monster).toBe(1);
    expect(endlessWave(cfg, 5)).toMatchObject({ line: 2, monster: 2 });
    expect(endlessWave(cfg, 28)).toMatchObject({ line: 7, monster: 7 });
    expect(endlessWave(cfg, 29)).toMatchObject({ line: 8, monster: 1 });
    expect(endlessWave(cfg, 3)!.statPct).toBeCloseTo(169, 5);
    expect(endlessWave({ ...cfg, stat_growth: 'flat' }, 3)!.statPct).toBeCloseTo(160, 5);
  });
  it('Double Up: 3 lines, the 1st and 3rd with the same monster', () => {
    expect(data.config!.double_up).toMatchObject({ lines: 3, line_monsters: [1, 2, 1], heroes: 2 });
  });
});
