/**
 * Writes data/arena_builds.yaml, the arena puzzles' builds: `npm run arena-builds [minutes] [rounds]`.
 *
 * Each round:
 * 1. search.ts looks for the best builds of every league, each on its own CPU core, from the builds there are (minutes; 0 = use
 *    what the last search found). More rounds beat a longer one: a build has to win against the best of every round before.
 * 2. The best of each league fight each other again, on seeds the search never saw, and are put in order by rating (src/engine/arena/groups.ts).
 * 3. Each gets its name from what it deals the most damage with, its realism and its best starting equipment (src/engine/arena/realism.ts).
 * The builds there already compete too, so a good one isn't lost to a new fashion; of two nearly the same, the search's newer one stays.
 * Players' builds (`by`): the Discord bot adds each day's best by itself (src/engine/arena/standings.ts has the rules for who
 * stays). By hand: "<code> <player's name>" lines in tools/arena/entries.txt.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ARENA_CODE, decodeEntry } from '../../src/engine/arena/code';
import { type ArenaEntry, arenaRules, entryIssues, fromArenaBuild, leagueRatings, limitsOf } from '../../src/engine/arena/league';
import { shownRating } from '../../src/engine/arena/groups';
import { arenaSeedParts } from '../../src/engine/arena/puzzle';
import { type Found, arenaFile, leagueBuilds, standings } from '../../src/engine/arena/standings';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import type { ArenaBuild } from '../../src/engine/model';

const HERE = import.meta.dirname;
const DATA = join(HERE, '..', '..', 'data');
const { data } = loadGameDataFromDir(DATA);
const out = (league: string) => join(HERE, 'out', `${league}.json`);
const part = (league: string) => join(HERE, 'out', `${league}.builds.json`);

const run = (args: string[]) =>
  new Promise<void>((done, fail) => {
    const p = spawn(process.execPath, ['--import', 'tsx', ...args], { stdio: 'inherit' });
    p.on('exit', (code) => (code ? fail(new Error(`${args.join(' ')} stopped with ${code}`)) : done()));
  });

/** Players' builds approved on Discord. */
function approved(league: string): Found[] {
  const file = join(HERE, 'entries.txt');
  return (existsSync(file) ? readFileSync(file, 'utf8').split('\n') : []).flatMap((line) => {
    const code = ARENA_CODE.exec(line)?.[0];
    const [, seed, , build] = code?.split('.') ?? [];
    const entry = build ? decodeEntry(build) : null;
    if (!entry || arenaSeedParts(seed!)?.league !== league) return [];
    return [{ entry, by: line.slice(line.indexOf(code!) + code!.length).trim() || 'a player' }];
  });
}

function finish(league: string): ArenaBuild[] {
  const limits = limitsOf(data, league)!;
  const state = existsSync(out(league)) ? (JSON.parse(readFileSync(out(league), 'utf8')) as { members: { entry: ArenaEntry }[] }) : { members: [] };
  const here = leagueBuilds(data, league).map((b): Found => ({ entry: fromArenaBuild(b), ...(b.by ? { by: b.by } : {}) }));
  const players = [...here.filter((f) => f.by), ...approved(league)];
  const found = [...players, ...state.members.map((m): Found => ({ entry: m.entry })), ...here.filter((f) => !f.by)].filter((f) => f.by || arenaRules(data).simulator_pets.every((p) => f.entry.pets.includes(p)));
  return standings(data, league, found);
}

const leagues = data.arena!.leagues.map((l) => l.id);
if (process.argv[2] === '--finish') writeFileSync(part(process.argv[3]!), JSON.stringify(finish(process.argv[3]!)));
else {
  const minutes = Number(process.argv[2] ?? 60);
  const rounds = minutes ? Number(process.argv[3] ?? 3) : 1;
  let builds: ArenaBuild[] = [];
  const rating = (b: ArenaBuild) => {
    const league = builds.filter((o) => o.league === b.league );
    return shownRating(leagueRatings(league)[league.indexOf(b)]!);
  };
  for (let round = 1; round <= rounds; round++) {
    if (minutes) {
      for (const l of leagues) rmSync(out(l), { force: true });
      await Promise.all(leagues.map((l) => run([join(HERE, 'search.ts'), l, String(minutes)])));
    }
    await Promise.all(leagues.map((l) => run([join(import.meta.filename), '--finish', l])));
    builds = leagues.flatMap((l) => JSON.parse(readFileSync(part(l), 'utf8')) as ArenaBuild[]);
    const file = join(DATA, 'arena_builds.yaml');
    writeFileSync(file, arenaFile(readFileSync(file, 'utf8'), builds));
    console.log(`round ${round} of ${rounds}: ${leagues.map((l) => builds.find((b) => b.league === l)!).map((b) => `${b.hero} rating ${rating(b)}`).join(', ')}`);
  }
  for (const b of builds) console.log(`${b.league}  ${data.heroes.get(b.hero)!.name}: ${b.name}  rating ${rating(b)}  worst ${Math.min(...b.wins!.filter((_, i) => i !== builds.filter((o) => o.league === b.league).indexOf(b)))}%`);
}
