/**
 * The ladder's fighter: a program of its own (started by ladder.ts) that fights one matchup after the other at the lowest
 * priority, resting between fights so it never takes more than its share of the server. It's gone while there's nothing to fight.
 */
import { setPriority } from 'node:os';
import { fileURLToPath } from 'node:url';
import { decodeOwnBuild } from '../../src/engine/arena/account';
import { decodeLeagueBuild } from '../../src/engine/arena/code';
import { type Side, fromArenaBuild, limitsOf, loadoutOf, sideOf } from '../../src/engine/arena/league';
import { realismOf } from '../../src/engine/arena/realism';
import { damageOf } from '../../src/engine/arena/standings';
import { runBattle } from '../../src/engine/combat/battle';
import type { GameData } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import type { Loadout } from '../../src/engine/loadout';
import { opponentOf } from '../../src/engine/placement/score';

export type LadderJob =
  /** `league`: both with that league's account (codes OGL1), as in its puzzle. */
  | { kind: 'pair'; a: string; b: string; seed: number; fightsMin: number; fights: number; league?: string }
  /** What it's called after and what it costs. */
  | { kind: 'facts'; code: string };

export interface LadderFacts {
  /** What deals its damage, most first. */
  damage: string[];
  cost: number;
  max: number;
  achievable: number;
}
export type LadderAnswer = { won: number; fights: number } | { facts: LadderFacts } | { error: string };

const read = (data: GameData, code: string) => {
  const b = decodeOwnBuild(data, code);
  if (!b) throw new Error('that build does not fit the rules any more');
  return b;
};
const known = new WeakMap<GameData, Map<string, { side: Side; loadout: Loadout }>>();
function fighter(data: GameData, code: string, league?: string) {
  const mine = known.get(data) ?? new Map<string, { side: Side; loadout: Loadout }>();
  known.set(data, mine);
  const key = `${league ?? ''}|${code}`;
  let f = mine.get(key);
  if (!f) {
    const inLeague = league ? decodeLeagueBuild(data, code) : null;
    const { limits, entry } = inLeague ? { limits: limitsOf(data, league!)!, entry: inLeague.entry } : read(data, code);
    const side = sideOf(data, limits, entry);
    mine.set(key, (f = { side, loadout: loadoutOf(data, side) }));
  }
  return f;
}

/** `rest`: called after every two fights with how long they took. The same seeds always give the same answer. */
export async function runLadderJob(data: GameData, job: LadderJob, rest: (ms: number) => Promise<void> = async () => {}): Promise<LadderAnswer> {
  if (job.kind === 'facts') {
    const { league, limits, entry } = read(data, job.code);
    const foes = data.arena_builds.filter((b) => b.league === league).slice(0, 5).map(fromArenaBuild);
    const { cost, max, realism } = realismOf(data, limits, entry);
    return { facts: { damage: damageOf(data, limits, entry, foes).slice(0, 4), cost, max, achievable: Math.round(100 * realism) } };
  }
  const [a, b] = [fighter(data, job.a, job.league), fighter(data, job.b, job.league)];
  let won = 0;
  let fights = 0;
  // Half from each side: who acts first in a tick has a small edge.
  for (let i = 0; fights < job.fights; i++) {
    const from = performance.now();
    const go = (me: typeof a, foe: typeof a) => runBattle(me.loadout, [opponentOf(foe.side.profile, foe.side.layout)], { mode: 'arena', seed: job.seed + i, trace: false }).winner === 'player';
    if (go(a, b)) won++;
    if (!go(b, a)) won++;
    fights += 2;
    await rest(performance.now() - from);
    if (fights >= job.fightsMin && (won === 0 || won === fights)) break;
  }
  return { won, fights };
}

if (process.send && process.argv[1] === fileURLToPath(import.meta.url)) {
  setPriority(19);
  process.on('disconnect', () => process.exit(0));
  const { dataDir, cpuPct } = JSON.parse(process.argv[2]!) as { dataDir: string; cpuPct: number };
  const { data } = loadGameDataFromDir(dataDir);
  const rest = (ms: number) => new Promise<void>((done) => setTimeout(done, (ms * (100 - cpuPct)) / cpuPct));
  process.on('message', (job: LadderJob) => {
    void runLadderJob(data, job, rest)
      .catch((e): LadderAnswer => ({ error: String((e as Error)?.message ?? e) }))
      .then((answer) => process.send!(answer));
  });
}
