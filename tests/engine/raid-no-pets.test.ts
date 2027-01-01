/** Pets can't be on in raids (owner, 2026-12-25): config modes.raid.pets. */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runBattle } from '../../src/engine/combat/battle';
import { resolveEnemies } from '../../src/engine/combat/montecarlo';
import { syncSpawnPlacements, withoutPets } from '../../src/engine/combat/spawns';
import { loadProfile } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { LayoutSchema } from '../../src/engine/model';

const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const build = (pets: string) => {
  const profile = loadProfile({ path: 'p.yaml', text: `basic_stats: { hp: 5M, atk: 1.5M, initial_block: 0 }\nheroes: [{ id: erwen, stars: 3 }]\nactive_hero: erwen\npets: [${pets}]\n` }, data).profile!;
  return buildLoadout(data, profile, LayoutSchema.parse({ placements: [{ id: 'bow', item: 'hunters_bow', x: 0, y: 0, supply: true }] }));
};
const fight = (lo: ReturnType<typeof build>, mode: 'raid' | 'target_dummy') => {
  const b = LayoutSchema.parse({ battle: { mode, enemy: mode === 'raid' ? 'raid_boss' : 'target_dummy' } }).battle!;
  return runBattle(lo, resolveEnemies(data, b), { mode, seed: 3, log: true });
};
const WOLF = '{ id: white_wolf_captain, stars: 6, active: true }';
const spider = [...data.pets.values()].find((p) => p.spawns.some((s) => s.stays_as))!;
const SPIDER = `{ id: ${spider.id}, stars: 5, active: true, kept: 2 }`;

describe('raids have no pets', () => {
  it("a pet's skill does nothing in a raid, and still works in other modes", () => {
    expect(fight(build(WOLF), 'raid').log).toEqual(fight(build(''), 'raid').log);
    expect(fight(build(WOLF), 'target_dummy').log).not.toEqual(fight(build(''), 'target_dummy').log);
  });

  it('nothing a pet puts in the bag fights: no egg sacks, no hatched spiders', () => {
    const plain = build(SPIDER);
    const withEggs = buildLoadout(data, plain.profile, syncSpawnPlacements(plain)!);
    expect(withEggs.entries.size).toBeGreaterThan(1);
    for (const lo of [plain, withEggs]) expect(Object.keys(fight(lo, 'raid').items).filter((id) => /spider|egg/.test(id))).toEqual([]);
    expect(fight(withEggs, 'raid').player.damageDealt).toBe(fight(build(''), 'raid').player.damageDealt);
    expect(Object.keys(fight(withEggs, 'target_dummy').items).length).toBeGreaterThan(1);
  });

  it('the build itself keeps its pets', () => {
    const lo = build(WOLF);
    expect(withoutPets(lo).profile.pets).toEqual([]);
    expect(lo.profile.pets).toHaveLength(1);
  });
});
