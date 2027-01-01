/**
 * Several Large Venomous Spiders (owner, 2026-12-24): the Hefty Egg Sack's spider lasts and stays hatched, so a build
 * can bring the ones from earlier rounds (`kept`). Too many for the round, or more than 8, is only a warning.
 */
import { join } from 'node:path';
import { parse, stringify } from 'yaml';
import { describe, expect, it } from 'vitest';
import { runBattle } from '../../src/engine/combat/battle';
import { syncSpawnPlacements, wantedSpawns, withPetSpawns } from '../../src/engine/combat/spawns';
import { applySetup, setupFromProfile } from '../../src/engine/layoutSetup';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import type { LayoutData } from '../../src/engine/model';
import { readBuild, writeBuild } from '../../src/engine/saves';
import { DEFAULT_PARTS, decodeBuildCode, encodeBuildCode } from '../../src/engine/saves/buildCode';
import { validateLoadout } from '../../src/engine/validate';
import { ENEMY, combatLoadout } from '../combat-fixture';

const real = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
const spider = (stars: number, kept: number, active = true) => `pets: [{ id: venomous_spider, stars: ${stars}, active: ${active}, kept: ${kept} }]\n`;
const build = (stars: number, kept: number, active = true, data = real) => combatLoadout([], 'crit_rate: 0', data, spider(stars, kept, active));
const big = (placements: { item: string }[]) => placements.filter((p) => p.item === 'large_venomous_spider').length;

describe('big spiders from earlier rounds', () => {
  it("are in the bag on top of this round's Hefty Egg Sack, before the small sacks take the room", () => {
    const synced = syncSpawnPlacements(build(4, 3))!;
    expect(big(synced.placements)).toBe(3);
    expect(synced.placements.filter((p) => p.item === 'hefty_egg_sack')).toHaveLength(1);
    expect(synced.placements.filter((p) => p.item === 'venomous_spider_egg_sack')).toHaveLength(16);
    expect(synced.storage ?? []).toEqual([]);
    // With the spawns kept out of the bag, the battle puts the same ones in.
    expect(big(withPetSpawns(build(4, 3)).loadout.layoutData.placements)).toBe(3);
  });

  it('stay when the pet is switched off (owner, 2026-12-24), without any new sacks', () => {
    expect([...wantedSpawns(build(5, 3, false))]).toEqual([['large_venomous_spider', 3]]);
    expect(syncSpawnPlacements(build(5, 3, false))!.placements.map((p) => p.item)).toEqual(Array(3).fill('large_venomous_spider'));
    expect(wantedSpawns(build(5, 0, false)).size).toBe(0);
    // They fight as before: 4 s from 2★, double Poison from 5★.
    const log = runBattle(build(5, 2, false), ENEMY({ hp: '100B', traits: ['short_time_limit'] }), { durationS: 4.5, log: true, seed: 7 }).log;
    const hits = log.filter((e) => /: \+\d+ poison/.test(e.detail ?? ''));
    expect(hits.map((e) => e.t)).toEqual([4, 4]);
    expect(hits[0]!.detail).toContain('+20 poison');
  });

  it('only come from the 1★ line', () => {
    expect(wantedSpawns(build(0, 3)).has('large_venomous_spider')).toBe(false);
    expect(wantedSpawns(build(1, 0)).has('large_venomous_spider')).toBe(false);
  });

  it('start the fight hatched, with the 2★ cooldown (4 s) and the 5★ double Poison', () => {
    const log = (stars: number) => runBattle(build(stars, 2), ENEMY({ hp: '100B', traits: ['short_time_limit'] }), { durationS: 6.5, log: true, seed: 7 }).log;
    const hits = (stars: number) => log(stars).filter((e) => /^Large Venomous Spider( #\d)?: \+/.test(e.detail ?? ''));
    // 1★: both at 6 s (the sack's own spider hatches at 3 s, so it's not ready yet).
    expect(hits(1).map((e) => e.t)).toEqual([6, 6]);
    expect(hits(1)[0]!.detail).toContain('+10 poison');
    expect(hits(5).filter((e) => e.t === 4)).toHaveLength(2);
    expect(hits(5)[0]!.detail).toContain('+20 poison');
  });
});

describe('the big spider warning', () => {
  const at = (kept: number, battle: Partial<NonNullable<LayoutData['battle']>> | null, data = real) =>
    validateLoadout(build(1, kept, true, data), battle && { mode: 'stage', seed: 1, runs: 1, ...battle }).filter((i) => i.code === 'pet_lasting_spawns');
  const wave = (fight: number, play: 'sandbox' | 'playthrough' = 'sandbox') => ({ chapter: { number: 30, play, fight } });

  it('shows above one per round, counting the sack of this round, and never as an error', () => {
    expect(at(1, wave(2))).toEqual([]);
    const [w] = at(3, wave(2));
    expect(w).toMatchObject({ level: 'warning', ref: 'venomous_spider' });
    expect(w!.message).toBe("4 Large Venomous Spiders, counting this round's Hefty Egg Sack: by round 2 you can have 2 (Venomous Spider works once per round).");
  });

  it('with the pet off, only the hatched ones count', () => {
    const off = (kept: number) => validateLoadout(build(1, kept, false), { mode: 'stage', seed: 1, runs: 1, ...wave(2) }).filter((i) => i.code === 'pet_lasting_spawns');
    expect(off(2)).toEqual([]);
    expect(off(3)[0]!.message).toMatch(/^3 Large Venomous Spiders: by round 2 you can have 2/);
  });

  it('stops growing at 8, whatever the round', () => {
    expect(at(7, wave(12))).toEqual([]);
    expect(at(8, wave(12))[0]!.message).toContain('you can have up to 8');
  });

  it('outside chapters, or for a full playthrough, only the 8 count', () => {
    for (const b of [null, { mode: 'arena' }, { mode: 'raid', ...wave(1) }, wave(1, 'playthrough')]) {
      expect(at(7, b)).toEqual([]);
      expect(at(8, b)).toHaveLength(1);
    }
  });

  it('config decides what the round is', () => {
    const with_ = (round: 'wave' | 'chapter' | 'none') => ({ ...real, config: { ...real.config!, pets: { ...real.config!.pets, lasting_spawns: { max: 8, round } } } });
    expect(at(3, wave(2), with_('chapter'))).toEqual([]);
    expect(at(3, { chapter: { number: 2, play: 'sandbox', fight: 9 } }, with_('chapter'))[0]!.message).toContain('by chapter 2 you can have 2');
    expect(at(3, wave(1), with_('none'))).toEqual([]);
  });
});

describe('saving big spiders', () => {
  const layout = (kept?: number): LayoutData => ({ placements: [], setup: { pets: [{ id: 'venomous_spider', active: true, ...(kept ? { kept } : {}) }] } });

  it('a build file and a build code keep them, and none is left out', () => {
    const file = writeBuild(layout(3));
    expect(readBuild(file).layout.setup!.pets).toEqual([{ id: 'venomous_spider', active: true, kept: 3 }]);
    const code = encodeBuildCode(parse(file), DEFAULT_PARTS);
    const again = readBuild(stringify(decodeBuildCode(code).build));
    expect(again.notes).toEqual([]);
    expect(again.layout.setup!.pets).toEqual([{ id: 'venomous_spider', active: true, kept: 3 }]);
    expect(writeBuild(layout())).not.toContain('kept');
  });

  it('opening the build and saving it again keeps them', () => {
    const profile = applySetup(build(1, 0).profile, layout(3).setup);
    expect(profile.pets[0]).toMatchObject({ kept: 3 });
    expect(setupFromProfile(profile).pets).toEqual([{ id: 'venomous_spider', active: true, kept: 3 }]);
  });
});
