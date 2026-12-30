/**
 * An arena puzzle's fight is the Battle page's Arena fight (the owner, 2026-12-30: "run the full game simulation using the exact same
 * specs and simulation engine as the regular shit, just feed the builds into the regular arena algorithm"): same engine, same rules, same result.
 */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type ArenaEntry, fromArenaBuild, limitsOf, sideOf } from '../../src/engine/arena/league';
import { arenaFight, winShare } from '../../src/engine/arena/puzzle';
import { runBattle } from '../../src/engine/combat/battle';
import { resolveEnemies, runMonteCarlo } from '../../src/engine/combat/montecarlo';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { LayoutSchema } from '../../src/engine/model';
import { playerEnemy } from '../../src/ui/components/BattlePanel';

const { data } = loadGameDataFromDir(join(__dirname, '../../data'));

/** What the Battle page does in Arena with these two builds on it. */
function battlePage(league: string, a: ArenaEntry, b: ArenaEntry) {
  const limits = limitsOf(data, league)!;
  const [me, foe] = [sideOf(data, limits, a), sideOf(data, limits, b)];
  const battle = { mode: 'arena' as const, seed: 1, runs: 1, enemy: playerEnemy('Foe', { profile: foe.profile, placements: foe.layout.placements, ...(foe.layout.enhanced_cells ? { enhanced_cells: foe.layout.enhanced_cells } : {}) }) };
  const loadout = buildLoadout(data, me.profile, LayoutSchema.parse({ ...me.layout, battle }));
  return { me, foe, loadout, enemy: resolveEnemies(data, battle) };
}

describe('an arena puzzle fight', () => {
  it.each(['master', 'diamond', 'platinum'])("is the Battle page's Arena fight, hit by hit: %s", (league) => {
    const builds = data.arena_builds.filter((b) => b.league === league).slice(0, 5).map(fromArenaBuild);
    for (const [i, a] of builds.entries()) {
      const b = builds[(i + 1) % builds.length]!;
      const { me, foe, loadout, enemy } = battlePage(league, a, b);
      for (const seed of [1, 2]) {
        const page = runBattle(loadout, enemy, { mode: 'arena', seed });
        const puzzle = arenaFight(data, me, { ...foe, name: 'Foe' }, { seed, turned: false });
        // Damage, healing, statuses, every item's work and the time it took.
        expect(puzzle).toEqual(page);
      }
    }
  });

  it('wins as often as there', () => {
    const [a, b] = data.arena_builds.filter((x) => x.league === 'master').map(fromArenaBuild) as [ArenaEntry, ArenaEntry];
    const [there, back] = [battlePage('master', a, b), battlePage('master', b, a)];
    const won = (x: typeof there) => runMonteCarlo(x.loadout, x.enemy, 10, { mode: 'arena', seed: 1 });
    const seeds = won(there).perRun.map((r) => r.seed as number);
    const share = (x: typeof there) => seeds.filter((seed) => runBattle(x.loadout, x.enemy, { mode: 'arena', seed }).winner === 'player').length / seeds.length;
    // Half the fights from each side.
    expect(winShare(data, there.loadout, there.me, there.foe, 20, seeds[0]!)).toBeCloseTo((share(there) + 1 - share(back)) / 2, 9);
  });
});
