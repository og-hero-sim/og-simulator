/** Venomous Spider spawns and Rose's Impale, from the owner's Rose vs danalyze battle log (2026-12-14). */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runBattle } from '../../src/engine/combat/battle';
import { syncSpawnPlacements, withPetSpawns } from '../../src/engine/combat/spawns';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { DEFAULT_PROFILE } from '../../src/ui/app/defaultProfile';
import { ENEMY, combatLoadout } from '../combat-fixture';

const real = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const spider = (stars: number) => `pets: [{ id: venomous_spider, stars: ${stars}, active: true }]\n`;
const player = (patch: Record<string, unknown> = {}) =>
  ENEMY({ name: 'Mirror', hp: '1', traits: [], build: { profile: { ...DEFAULT_PROFILE, basic_stats: { hp: '10M', atk: '10K', initial_block: 0 } }, placements: [] }, ...patch });

describe('Venomous Spider spawns', () => {
  it('hatched spiders act even when another item activated before they hatched', () => {
    // Bug: 30% Item Haste makes the Hero's Circlet activate at 2.7 s, before the sacks hatch at 3 s. The
    // activation trigger list was cached then and never saw the Mini Venomous Spiders.
    const lo = combatLoadout(['heros_circlet@0,0'], 'crit_rate: 0, item_haste: 30', real, spider(5));
    const r = runBattle(lo, player(), { durationS: 12, log: true, seed: 7 });
    expect(r.log.some((e) => e.t < 3 && e.detail?.startsWith("Hero's Circlet: Every"))).toBe(true);
    const acts = (name: string) => r.log.filter((e) => e.detail?.startsWith(`${name}: Every 6s`)).length;
    expect(acts('Mini Venomous Spider')).toBeGreaterThanOrEqual(16);
    expect(acts('Large Venomous Spider')).toBeGreaterThanOrEqual(1);
  });

  it('the Hefty Egg Sack goes in first, then the small sacks fill around it', () => {
    const lo = combatLoadout([], '', real, spider(4));
    const placed = [...withPetSpawns(lo).loadout.layout.items.values()];
    const hefty = placed.find((i) => i.def.id === 'hefty_egg_sack')!;
    expect([hefty.placement.x, hefty.placement.y]).toEqual([0, 0]);
    expect(placed.filter((i) => i.def.id === 'venomous_spider_egg_sack')).toHaveLength(16);
    // The bag view's shadows use the same order.
    const synced = syncSpawnPlacements(lo)!;
    expect(synced.placements.find((p) => p.item === 'hefty_egg_sack')).toMatchObject({ x: 0, y: 0 });
    expect(synced.storage ?? []).toEqual([]);
  });

  it('5★ doubles the Poison of the hatched spiders, not of the hatching (the owner\'s pictures, 2027-01-01: sacks 7.5 and 15, spiders 6 and 30, all with +50% Poison Inflict)', () => {
    const at = (stars: number) => {
      const r = runBattle(combatLoadout([], 'crit_rate: 0, poison_inflict_increase: 50', real, spider(stars)), ENEMY({ hp: '100B', traits: ['short_time_limit'] }), { durationS: 7.5, log: true, seed: 7 });
      return ['Venomous Spider Egg Sack #1', 'Hefty Egg Sack', 'Mini Venomous Spider', 'Large Venomous Spider'].map((name) => Number(/: \+([\d.]+) poison/.exec(r.log.find((e) => e.detail?.startsWith(name) && / poison/.test(e.detail) && /: \+/.test(e.detail))?.detail ?? '')?.[1]));
    };
    // 7.5 lands as 8, 7, 8, 7...
    expect(at(5)).toEqual([8, 15, 6, 30]);
    expect(at(4)).toEqual([8, 15, 3, 15]);
  });
});

describe("Rose's Impale", () => {
  it("her Poison goes past the enemy's Block straight to HP (Rose's own skill, no link needed)", () => {
    const rose = `heroes: [{ id: rose, stars: 0 }]\nactive_hero: rose\n`;
    const run = (hero: string) =>
      runBattle(combatLoadout([], 'crit_rate: 0', real, spider(0) + hero), ENEMY({ hp: '100B', block: '900B', traits: ['short_time_limit'] }), { durationS: 8.05, log: true, seed: 7 });
    const poison = (r: ReturnType<typeof run>) => r.log.filter((e) => e.type === 'damage' && e.source === 'poison');
    expect(poison(run(rose)).length).toBeGreaterThan(0);
    expect(poison(run(rose)).every((e) => !e.detail!.includes('to block'))).toBe(true);
    expect(poison(run('')).length).toBeGreaterThan(0);
    expect(poison(run('')).every((e) => e.detail!.includes('to block'))).toBe(true);
  });
});

describe("Archwizard's Ring mythic: Burn Crit DMG from Burn Crit Rate", () => {
  it('has no cap by default; the config cap (if ever set) counts the rate only up to it', () => {
    const rings = `gear: { rings: [{ id: archwizards_ring, rarity: mythic }, { id: archwizards_ring, rarity: mythic }] }\n`;
    const run = (cap: number | null) => {
      const data = { ...real, config: { ...real.config!, combat: { ...real.config!.combat, status_crit_dmg_per_rate_cap_pct: cap } } };
      const r = runBattle(combatLoadout(['archwizards_ring@0,0', 'archwizards_ring@1,0', ...[2, 3, 4, 5, 6, 7].flatMap((x) => [`dagger@${x},0`, `dagger@${x},1`])], 'crit_rate: 0, crit_dmg: 100', data, rings), ENEMY({ hp: '100B', traits: ['short_time_limit'] }), { durationS: 30, log: true, seed: 3 });
      return r.log;
    };
    expect(real.config!.combat.status_crit_dmg_per_rate_cap_pct).toBeNull(); // user, 2026-12-14: scales without limit
    const burns = (log: ReturnType<typeof run>) => log.filter((e) => e.type === 'damage' && e.source === 'burn').map((e) => e.amount!);
    const capped = burns(run(100));
    const free = burns(run(null));
    expect(capped.length).toBe(free.length);
    // Burn Crit Rate when the last Burn lands: +3% per ring for every Burn hit before it.
    const log = run(null);
    const last = log.filter((e) => e.type === 'damage' && e.source === 'burn').at(-1)!;
    const rate = 3 * log.filter((e) => e.t <= last.t && e.detail?.endsWith('burn_crit_rate +3')).length - 6;
    expect(rate).toBeGreaterThan(100);
    // Crit DMG 100% + 2 rings × 200% × rate: capped at rate 100 → ×6; uncapped → ×(2 + 4 × rate).
    expect(capped.at(-1)! / free.at(-1)!).toBeCloseTo(6 / (2 + (4 * rate) / 100), 6);
    // Below 100% the cap changes nothing.
    expect(capped.slice(0, 5)).toEqual(free.slice(0, 5));
  });
});

describe('Berserk start by mode', () => {
  it("Arena: Berserk (and what enters with it, e.g. Nature's Ring) starts at 15 s; stages stay at 10 s", () => {
    const ring = `gear: { rings: [{ id: natures_ring, rarity: legendary }] }\n`;
    const run = (mode: 'arena' | 'stage') =>
      runBattle(combatLoadout(['natures_ring@0,0'], 'crit_rate: 0', real, ring), player({ hp: '100B' }), { mode, durationS: 30, log: true, seed: 3 }).log;
    const firstBerserk = (log: ReturnType<typeof run>) => log.find((e) => e.type === 'berserk')!.t;
    expect(firstBerserk(run('arena'))).toBe(15);
    expect(firstBerserk(run('stage'))).toBe(10);
    expect(run('arena').find((e) => e.detail === 'Me: poison_dmg_increase +100' || e.detail?.endsWith(': poison_dmg_increase +100'))!.t).toBe(15);
  });
});
