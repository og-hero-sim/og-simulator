/** Made-up build ladder results for the checks: the leagues' puzzle builds with the wins they have in the data file, and a few with a weapon level of their own. */
import { decodeOwnBuild, encodeOwnBuild, withPlus } from '../../src/engine/arena/account';
import { encodeLeagueBuild } from '../../src/engine/arena/code';
import { candidatesOf, drawFrom } from '../../src/engine/arena/draw';
import { type LadderFile, rankTable } from '../../src/engine/arena/ladder';
import { RANDOM, fromArenaBuild, leagueList } from '../../src/engine/arena/league';
import type { GameData } from '../../src/engine/loader';

/** Every fourth build has its weapon at the highest + it can have, and its gear levels known, so its card says its HP and ATK too. */
const LEVELS = 4;
/** Like the real ones: none to five of them. */
const KINDS = [['spike', 'weapon', 'stall'], ['burn', 'spell', 'freeze'], ['poison'], ['spell', 'burn', 'freeze', 'stun', 'execute'], ['burn'], [], ['weapon', 'creature', 'stall']];

export function sampleLadder(data: GameData, updated = new Date().toISOString(), day?: string): LadderFile {
  const leagues = leagueList(data).map((l) => l.id).filter((id) => id !== RANDOM);
  const all = leagues.flatMap((league, l) => data.arena_builds.filter((b) => b.league === league && !b.gone).map((b, i) => ({ b, league, l, i })));
  const code = ({ b, league, i }: (typeof all)[number]) => {
    const plain = encodeLeagueBuild(league, fromArenaBuild(b));
    if (i % LEVELS !== 1) return plain;
    const own = decodeOwnBuild(data, plain)!;
    const top = data.config!.gear.max_tier[own.account.gear[0]!.rarity]!;
    return encodeOwnBuild(data, { ...withPlus(data, own.account, own.entry, top)!, levels: { hp: 75, atk: 75 } }, own.entry);
  };
  // Between leagues: the better one wins, by more the further apart they are.
  const wins = all.map((x) => all.map((y) => (x === y ? 50 : x.l === y.l ? (x.b.wins?.[y.i] ?? 50) : x.l < y.l ? 70 + 12 * (y.l - x.l) : 30 - 12 * (x.l - y.l))));
  const { order, ratings } = rankTable(wins.map((r) => r.map((w) => w / 100)));
  // Every league's puzzle of `day`, drawn from its own builds.
  const draw = (league: string) => {
    const from = candidatesOf(data, league, all.filter((x) => x.league === league).map(({ b, i }) => ({ name: b.name, ...(i % 3 ? {} : { by: 'A player with a long name' }), entry: fromArenaBuild(b) })));
    return from.length ? [[league, drawFrom(data, `arena-${league}-${day}`, from, from.map((_, i) => from.map((_, j) => (i === j ? 0.5 : i < j ? 0.7 : 0.3))))] as const] : [];
  };
  return {
    ...(day ? { days: { [day]: Object.fromEntries(leagues.flatMap(draw)) } } : {}),
    v: 2, updated, fights: 100, waiting: 2, left: 780, again: 763, minutes: 65,
    builds: order.map((i) => ({ code: code(all[i]!), name: all[i]!.b.name, ...(i % 3 === 0 ? { by: 'A player with a long name' } : {}), rating: ratings[i]!, wins: order.map((j) => wins[i]![j]!), cost: 100 + ((i * 37) % 90), max: 107, achievable: 40 + ((i * 13) % 60), kinds: KINDS[i % KINDS.length]! })),
  };
}
