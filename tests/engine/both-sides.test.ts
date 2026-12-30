/**
 * A build fights the same as the opponent as it does as me. Arena scores fight half of the battles from each side, so an effect
 * that only works on one side makes a build look bad (owner's spider build, 2026-12-30: Cobra Whip's Haste did nothing on the
 * opponent's side). With the order of the sides turned round as well, a fight is an exact mirror image of the same fight.
 */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeEntry } from '../../src/engine/arena/code';
import { type ArenaEntry, limitsOf, loadoutOf, sideOf } from '../../src/engine/arena/league';
import { runBattle } from '../../src/engine/combat/battle';
import type { GameData, Gear } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { shopItemsFor } from '../../src/engine/optimize';
import { scatter } from '../../src/engine/placement/puzzle';
import { opponentOf } from '../../src/engine/placement/score';
import { Rng } from '../../src/engine/rng';

const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
const turned: GameData = { ...data, config: { ...data.config!, timing: { ...data.config!.timing, side_order: 'enemy_first' } } };
const limits = limitsOf(data, 'master')!;

/** A random build for a hero, with items out of `wanted` first. */
function randomBuild(hero: string, rng: Rng, wanted: readonly string[]): ArenaEntry | null {
  const gear = (slot: Gear['slot']) => rng.pick([...data.gear.values()].filter((g) => g.slot === slot && g.shape))!.id;
  const g = { weapon: gear('weapon'), shield: gear('shield'), rings: [gear('ring')], gloves: [gear('glove')] };
  const worn = [g.weapon, g.shield, ...g.rings, ...g.gloves];
  const pets = rng.sample([...data.pets.values()].filter((p) => !p.ignored && p.role !== 'economy').map((p) => p.id), 2);
  const e: ArenaEntry = { hero, gear: g, mythic: worn, pets, links: [], placements: [] };
  const s = sideOf(data, limits, e);
  const shop = shopItemsFor(data, loadoutOf(data, s)).map((i) => i.id);
  const first = wanted.filter((id) => shop.includes(id));
  const items = [...worn, ...rng.sample(first, Math.min(4, first.length)), ...rng.sample(shop, 5)].map((item, i) => ({ id: `p${i + 1}`, item, x: 0, y: 0, rotation: 0 as const, supply: false }));
  const placements = scatter(data, s.profile, { hero, placements: [] }, items, rng);
  return placements && { ...e, placements };
}

describe('a fight seen from the other side', () => {
  it('is its mirror image, for random builds of every hero', { timeout: 120_000 }, () => {
    const rng = new Rng('both sides');
    // What counts stacks is worked out apart from the rest, so those items are in it for sure.
    const counts = [...data.items.values()].filter((i) => JSON.stringify(i.effects).includes('per_status')).map((i) => i.id);
    expect(counts).toContain('cobra_whip');
    const spider = decodeEntry('0dn-05e03j-0bw0bw-07u07u-05e03j0bw07u-0bd0ii096-0cq00f-0bw34007u64003j62005e4430bw74007u4400ig14003r02004f20004f30000g00000g40003e501')!;
    const builds = [spider, ...[...data.heroes.keys()].flatMap((h) => randomBuild(h, rng, counts) ?? [])];
    const other: Record<string, string> = { player: 'enemy', enemy: 'player' };
    builds.forEach((a, k) => {
      const b = builds[(k + 1) % builds.length]!;
      const [mine, foe] = [sideOf(data, limits, a), sideOf(data, limits, b)];
      const one = runBattle(loadoutOf(data, mine), [opponentOf(foe.profile, foe.layout)], { mode: 'arena', seed: 1 + k, trace: false });
      const two = runBattle(loadoutOf(turned, foe), [opponentOf(mine.profile, mine.layout)], { mode: 'arena', seed: 1 + k, trace: false });
      const what = `${a.hero} against ${b.hero}`;
      expect(two.duration, what).toBe(one.duration);
      expect(two.enemy.damageDealt, what).toBeCloseTo(one.player.damageDealt, 0);
      expect(other[two.winner!], what).toBe(one.winner);
    });
  });
});
