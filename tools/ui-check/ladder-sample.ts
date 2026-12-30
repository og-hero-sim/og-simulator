/** Made-up build ladder results for the checks: the leagues' puzzle builds with the wins they have in the data file. */
import { encodeLeagueBuild } from '../../src/engine/arena/code';
import { type LadderFile, rankTable } from '../../src/engine/arena/ladder';
import { RANDOM, fromArenaBuild, leagueList } from '../../src/engine/arena/league';
import type { GameData } from '../../src/engine/loader';

export function sampleLadder(data: GameData, updated = new Date().toISOString()): LadderFile {
  const leagues = leagueList(data).filter((l) => l.id !== RANDOM).map(({ id }) => {
    const builds = data.arena_builds.filter((b) => b.league === id);
    const wins = builds.map((b, i) => builds.map((_, j) => (i === j ? 50 : (b.wins?.[j] ?? 50))));
    const { order, ratings } = rankTable(wins.map((r) => r.map((w) => w / 100)));
    return {
      league: id,
      waiting: id === 'master' ? 2 : 0,
      left: id === 'master' ? 17 : 0,
      builds: order.map((i) => ({ code: encodeLeagueBuild(id, fromArenaBuild(builds[i]!)), name: builds[i]!.name, ...(i % 3 === 0 ? { by: 'A player with a long name' } : {}), rating: ratings[i]!, wins: order.map((j) => wins[i]![j]!), cost: 139, max: 107, achievable: 77 })),
    };
  });
  return { v: 1, updated, fights: 100, leagues };
}
