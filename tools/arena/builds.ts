/**
 * Writes data/arena_builds.yaml, the arena puzzles' builds: `npm run arena-builds [minutes] [rounds]`.
 *
 * Each round:
 * 1. search.ts looks for the best builds of every league, each on its own CPU core, from the builds there are (minutes; 0 = use
 *    what the last search found). More rounds beat a longer one: a build has to win against the best of every round before.
 * 2. The best of each league fight each other again, on seeds the search never saw, and are put in order by rating (src/engine/arena/groups.ts).
 * 3. The best build is tried again with any items, realistic or not (`any_coins`, never an opponent).
 * 4. Each gets its name from what it deals the most damage with, its realism and its best starting equipment (src/engine/arena/realism.ts).
 * The builds there already compete too, so a good one isn't lost to a new fashion; of two nearly the same, the search's newer one stays.
 * Players' builds (`by`): the Discord bot adds each day's best by itself (src/engine/arena/standings.ts has the rules for who
 * stays). By hand: "<code> <player's name>" lines in tools/arena/entries.txt.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ARENA_CODE, decodeEntry } from '../../src/engine/arena/code';
import { type ArenaEntry, arenaRules, entryIssues, fromArenaBuild, guestRating, leagueRatings, limitsOf, sideOf } from '../../src/engine/arena/league';
import { shownRating } from '../../src/engine/arena/groups';
import { arenaSeedParts } from '../../src/engine/arena/puzzle';
import { type Found, anyCoinsWins, arenaFile, describe, leagueBuilds, standings } from '../../src/engine/arena/standings';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import type { ArenaBuild } from '../../src/engine/model';
import { optimize } from '../../src/engine/optimize';
import { opponentOf } from '../../src/engine/placement/score';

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

function finish(league: string, extra: number): ArenaBuild[] {
  const limits = limitsOf(data, league)!;
  const state = existsSync(out(league)) ? (JSON.parse(readFileSync(out(league), 'utf8')) as { members: { entry: ArenaEntry }[] }) : { members: [] };
  const here = leagueBuilds(data, league).map((b): Found => ({ entry: fromArenaBuild(b), ...(b.by ? { by: b.by } : {}) }));
  const players = [...here.filter((f) => f.by), ...approved(league)];
  const found = [...players, ...state.members.map((m): Found => ({ entry: m.entry })), ...here.filter((f) => !f.by)].filter((f) => f.by || arenaRules(data).simulator_pets.every((p) => f.entry.pets.includes(p)));
  const all = standings(data, league, found);
  const entries = all.map(fromArenaBuild);

  // The best build once more, with any items it wants.
  const field = (wins: number[]) => guestRating(all, wins);
  const versus = (e: ArenaEntry) => anyCoinsWins(data, league, e, entries);
  let rich = entries[0]!;
  let best = versus(rich);
  // The one from before is tried first.
  for (const b of data.arena_builds.filter((o) => o.league === league && o.any_coins)) {
    const e = fromArenaBuild(b);
    if (entryIssues(data, limits, e).length) continue;
    const got = versus(e);
    if (field(got) > field(best)) [rich, best] = [e, got];
  }
  const end = Date.now() + extra * 60_000;
  for (let k = 1; Date.now() < end; k++) {
    const from = k % 3 ? rich : entries[k % Math.min(4, entries.length)]!;
    const s = sideOf(data, limits, from);
    const g = optimize(data, s.profile, s.layout, entries.slice(0, 6).map((o, i) => ({ name: `${i}`, enemy: [opponentOf(sideOf(data, limits, o).profile, sideOf(data, limits, o).layout)] })), { mode: 'arena', goal: 'win', seeds: Math.ceil(100 / Math.min(6, entries.length)), iterations: 20, shieldWeight: 0, allowItemChanges: true, startingEquipment: false, valueBudget: Infinity, temperature: 6, seedBase: 77 + 100 * k, searchSeed: k });
    let r = g.next();
    while (!r.done) r = g.next();
    const e = { ...from, placements: r.value.best.placements.map((p, i) => ({ ...p, id: `p${i + 1}` })) };
    if (entryIssues(data, limits, e).length) continue;
    const got = versus(e);
    if (field(got) > field(best)) [rich, best] = [e, got];
  }
  // Only when that changed something.
  if (rich !== entries[0]) all.push({ ...describe(data, league, limits, { entry: rich }, entries, best), any_coins: true });
  return all;
}

const leagues = data.arena!.leagues.map((l) => l.id);
if (process.argv[2] === '--finish') writeFileSync(part(process.argv[3]!), JSON.stringify(finish(process.argv[3]!, Number(process.argv[4] ?? 0))));
else {
  const minutes = Number(process.argv[2] ?? 60);
  const rounds = minutes ? Number(process.argv[3] ?? 3) : 1;
  let builds: ArenaBuild[] = [];
  const rating = (b: ArenaBuild) => {
    const league = builds.filter((o) => o.league === b.league && !o.any_coins);
    return shownRating(b.any_coins ? guestRating(league, b.wins!) : leagueRatings(league)[league.indexOf(b)]!);
  };
  for (let round = 1; round <= rounds; round++) {
    if (minutes) {
      for (const l of leagues) rmSync(out(l), { force: true });
      await Promise.all(leagues.map((l) => run([join(HERE, 'search.ts'), l, String(minutes)])));
    }
    // The build with any items only for the last round.
    await Promise.all(leagues.map((l) => run([join(import.meta.filename), '--finish', l, round === rounds ? '4' : '0'])));
    builds = leagues.flatMap((l) => JSON.parse(readFileSync(part(l), 'utf8')) as ArenaBuild[]);
    const file = join(DATA, 'arena_builds.yaml');
    writeFileSync(file, arenaFile(readFileSync(file, 'utf8'), builds));
    console.log(`round ${round} of ${rounds}: ${leagues.map((l) => builds.find((b) => b.league === l)!).map((b) => `${b.hero} rating ${rating(b)}`).join(', ')}`);
  }
  for (const b of builds) console.log(`${b.league}  ${data.heroes.get(b.hero)!.name}: ${b.name}${b.any_coins ? '  (any items)' : ''}  rating ${rating(b)}  worst ${Math.min(...b.wins!.filter((_, i) => b.any_coins || i !== builds.filter((o) => o.league === b.league).indexOf(b)))}%`);
}
