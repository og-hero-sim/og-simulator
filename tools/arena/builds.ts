/**
 * Writes data/arena_builds.yaml, the arena puzzles' builds: `npm run arena-builds [minutes] [rounds]`.
 *
 * Each round:
 * 1. search.ts looks for the best builds of every league, each on its own CPU core, from the builds there are (minutes; 0 = use
 *    what the last search found). More rounds beat a longer one: a build has to win against the best of every round before.
 * 2. The best of each league fight each other again, on seeds the search never saw, and are put in order by the average they win.
 * 3. The best build is tried again without the coin limit, to show what coins buy (`any_coins`, never an opponent).
 * 4. Each gets its name from what it deals the most damage with, and its best starting equipment (src/engine/arena/start.ts).
 * The builds there already compete too, so a good one isn't lost to a new fashion.
 * Players' builds (`by`) stay whatever they win. New ones: the codes officials approved on Discord (`/puzzles entries`), as
 * "<code> <player's name>" lines in tools/arena/entries.txt; they join tomorrow's puzzles.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ARENA_CODE, decodeEntry } from '../../src/engine/arena/code';
import { type ArenaEntry, type Limits, bagLines, coinsOf, entryIssues, fromArenaBuild, gearIds, limitsOf, loadoutOf, sameShare, sideOf } from '../../src/engine/arena/league';
import { arenaSeedParts, winShare } from '../../src/engine/arena/puzzle';
import { startPlanner } from '../../src/engine/arena/start';
import { runBattle } from '../../src/engine/combat/battle';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import type { ArenaBuild } from '../../src/engine/model';
import { type Breakdown, addToBreakdown, optimize } from '../../src/engine/optimize';
import { opponentOf } from '../../src/engine/placement/score';

const HERE = import.meta.dirname;
const DATA = join(HERE, '..', '..', 'data');
const { data } = loadGameDataFromDir(DATA);
/** Builds per league, how many of them one hero may play, and fights per pair. */
const PER_LEAGUE = 12;
const PER_HERO = 2;
const FIGHTS = 40;
const out = (league: string) => join(HERE, 'out', `${league}.json`);
const part = (league: string) => join(HERE, 'out', `${league}.builds.json`);

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const run = (args: string[]) =>
  new Promise<void>((done, fail) => {
    const p = spawn(process.execPath, ['--import', 'tsx', ...args], { stdio: 'inherit' });
    p.on('exit', (code) => (code ? fail(new Error(`${args.join(' ')} stopped with ${code}`)) : done()));
  });

interface Found {
  entry: ArenaEntry;
  by?: string;
  since?: string;
}

/** Players' builds approved on Discord. */
function approved(league: string): Found[] {
  const file = join(HERE, 'entries.txt');
  const since = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  return (existsSync(file) ? readFileSync(file, 'utf8').split('\n') : []).flatMap((line) => {
    const code = ARENA_CODE.exec(line)?.[0];
    const [, seed, , build] = code?.split('.') ?? [];
    const entry = build ? decodeEntry(build) : null;
    if (!entry || arenaSeedParts(seed!)?.league !== league) return [];
    return [{ entry, by: line.slice(line.indexOf(code!) + code!.length).trim() || 'a player', since }];
  });
}

/** Every pair's share, on new seeds. */
function table(limits: Limits, builds: ArenaEntry[]): number[][] {
  const sides = builds.map((e) => sideOf(data, limits, e));
  const los = sides.map((s) => loadoutOf(data, s));
  const w = builds.map(() => builds.map(() => 0.5));
  for (let i = 0; i < builds.length; i++)
    for (let j = i + 1; j < builds.length; j++) {
      w[i]![j] = winShare(data, los[i]!, sides[i]!, sides[j]!, FIGHTS, 900_000);
      w[j]![i] = 1 - w[i]![j]!;
    }
  return w;
}
const averages = (w: number[][]) => w.map((row, i) => mean(row.filter((_, j) => j !== i)));

/** What it deals its damage with, most first. */
function damageOf(limits: Limits, e: ArenaEntry, foes: ArenaEntry[]): string[] {
  const b: Breakdown = { myDamage: {}, foeDamage: {}, items: {} };
  const lo = loadoutOf(data, sideOf(data, limits, e));
  foes.forEach((f, i) => {
    const s = sideOf(data, limits, f);
    addToBreakdown(b, runBattle(lo, [opponentOf(s.profile, s.layout.placements)], { mode: 'arena', seed: 700 + i, trace: false }));
  });
  return Object.entries(b.myDamage)
    .sort((x, y) => y[1] - x[1])
    .map(([k]) => data.statuses.get(k)?.name ?? k);
}

function finish(league: string, extra: number): ArenaBuild[] {
  const limits = limitsOf(data, league)!;
  const state = existsSync(out(league)) ? (JSON.parse(readFileSync(out(league), 'utf8')) as { members: { entry: ArenaEntry }[] }) : { members: [] };
  const here: Found[] = data.arena_builds.filter((b) => b.league === league && !b.any_coins).map((b) => ({ entry: fromArenaBuild(b), by: b.by, since: b.since }));
  const players = [...here.filter((f) => f.by), ...approved(league)];
  let found: Found[] = [...players, ...here.filter((f) => !f.by), ...state.members.map((m): Found => ({ entry: m.entry }))].filter((f, i, all) => !entryIssues(data, limits, f.entry).length && (!all.slice(0, i).some((o) => sameShare(o.entry, f.entry) >= 0.7)));
  // Everyone against everyone, then the weakest (and a hero's third build) go, one at a time.
  let w = table(limits, found.map((f) => f.entry));
  for (;;) {
    const at = averages(w);
    const order = found.map((_, i) => i).sort((a, b) => at[b]! - at[a]!);
    const many = order.find((i, k) => !found[i]!.by && order.slice(0, k).filter((o) => found[o]!.entry.hero === found[i]!.entry.hero).length >= PER_HERO);
    const go = many ?? (found.length > PER_LEAGUE ? [...order].reverse().find((i) => !found[i]!.by) : undefined);
    if (go === undefined) {
      found = order.map((i) => found[i]!);
      w = order.map((i) => order.map((j) => w[i]![j]!));
      break;
    }
    found = found.filter((_, i) => i !== go);
    w = w.filter((_, i) => i !== go).map((row) => row.filter((_, j) => j !== go));
  }
  const entries = found.map((f) => f.entry);
  const names = new Set<string>();
  const build = (f: Found, wins: number[], any = false): ArenaBuild => {
    const { entry } = f;
    const from = damageOf(limits, entry, entries);
    const short = (n: number) => from.slice(0, n).join(' + ') || 'no damage';
    let name = short(1);
    for (let n = 2; !any && names.has(`${entry.hero}|${name}`) && n < 5; n++) name = short(n);
    if (!any) names.add(`${entry.hero}|${name}`);
    const start = startPlanner(data, limits, entry).best().items;
    return { league, name, hero: entry.hero, gear: entry.gear, mythic: entry.mythic.filter((g) => gearIds(entry.gear).includes(g)), pets: entry.pets, links: entry.links, bag: bagLines(entry.placements), ...(f.by ? { by: f.by } : {}), ...(f.since ? { since: f.since } : {}), ...(any ? { any_coins: true as const } : {}), start, wins: wins.map((x) => Math.round(1000 * x) / 10) };
  };
  const all = found.map((f, i) => build(f, w[i]!));

  // The best build once more, with all the coins it wants.
  const free: Limits = { ...limits, coins: 100_000 };
  const versus = (e: ArenaEntry) => entries.map((o) => winShare(data, loadoutOf(data, sideOf(data, free, e)), sideOf(data, free, e), sideOf(data, limits, o), FIGHTS / 2, 950_000));
  let rich = entries[0]!;
  let best = versus(rich);
  // The one from before is tried first.
  for (const b of data.arena_builds.filter((o) => o.league === league && o.any_coins)) {
    const e = fromArenaBuild(b);
    if (entryIssues(data, free, e).length) continue;
    const got = versus(e);
    if (mean(got) > mean(best)) [rich, best] = [e, got];
  }
  const end = Date.now() + extra * 60_000;
  for (let k = 1; Date.now() < end; k++) {
    const from = k % 3 ? rich : entries[k % Math.min(4, entries.length)]!;
    const s = sideOf(data, free, from);
    const g = optimize(data, s.profile, s.layout, entries.slice(0, 6).map((o, i) => ({ name: `${i}`, enemy: [opponentOf(sideOf(data, limits, o).profile, o.placements)] })), { mode: 'arena', goal: 'win', seeds: 2, iterations: 60, shieldWeight: 0, allowItemChanges: true, startingEquipment: false, valueBudget: Infinity, temperature: 6, seedBase: 77 + 100 * k, searchSeed: k });
    let r = g.next();
    while (!r.done) r = g.next();
    const e = { ...from, placements: r.value.best.placements.map((p, i) => ({ ...p, id: `p${i + 1}` })) };
    if (entryIssues(data, free, e).length) continue;
    const got = versus(e);
    if (mean(got) > mean(best)) [rich, best] = [e, got];
  }
  // Only when the coins changed something.
  if (coinsOf(loadoutOf(data, sideOf(data, free, rich))) > limits.coins) all.push(build({ entry: rich }, best, true));
  return all;
}

const q = (s: string) => (/^[A-Za-z0-9][A-Za-z0-9 +'-]*$/.test(s) && !/^\d/.test(s) ? s : JSON.stringify(s));
const list = (xs: readonly string[]) => `[${xs.join(', ')}]`;
function yaml(b: ArenaBuild): string {
  const g = b.gear;
  return [
    `  - league: ${b.league}`,
    `    name: ${q(b.name)}`,
    `    hero: ${b.hero}`,
    `    gear: { weapon: ${g.weapon}, shield: ${g.shield}, rings: ${list(g.rings)}, gloves: ${list(g.gloves)} }`,
    `    mythic: ${list(b.mythic)}`,
    `    pets: ${list(b.pets)}`,
    `    links: ${list(b.links)}`,
    ...(b.by ? [`    by: ${JSON.stringify(b.by)}`] : []),
    ...(b.since ? [`    since: "${b.since}"`] : []),
    ...(b.any_coins ? ['    any_coins: true'] : []),
    `    start: ${list(b.start ?? [])}`,
    `    wins: ${list((b.wins ?? []).map(String))}`,
    '    bag:',
    ...b.bag.map((l) => `      - ${l}`),
  ].join('\n');
}

const leagues = data.arena!.leagues.map((l) => l.id);
if (process.argv[2] === '--finish') writeFileSync(part(process.argv[3]!), JSON.stringify(finish(process.argv[3]!, Number(process.argv[4] ?? 0))));
else {
  const minutes = Number(process.argv[2] ?? 60);
  const rounds = minutes ? Number(process.argv[3] ?? 3) : 1;
  let builds: ArenaBuild[] = [];
  for (let round = 1; round <= rounds; round++) {
    if (minutes) {
      for (const l of leagues) rmSync(out(l), { force: true });
      await Promise.all(leagues.map((l) => run([join(HERE, 'search.ts'), l, String(minutes)])));
    }
    // The build without a coin limit only for the last round.
    await Promise.all(leagues.map((l) => run([join(import.meta.filename), '--finish', l, round === rounds ? '4' : '0'])));
    builds = leagues.flatMap((l) => JSON.parse(readFileSync(part(l), 'utf8')) as ArenaBuild[]);
    const file = join(DATA, 'arena_builds.yaml');
    const head = readFileSync(file, 'utf8').split('\nbuilds:')[0]!;
    writeFileSync(file, `${head}\nbuilds:\n${builds.map(yaml).join('\n')}\n`);
    console.log(`round ${round} of ${rounds}: ${leagues.map((l) => builds.find((b) => b.league === l)!).map((b) => `${b.hero} ${mean(b.wins!).toFixed(0)}%`).join(', ')}`);
  }
  for (const b of builds) console.log(`${b.league}  ${data.heroes.get(b.hero)!.name}: ${b.name}${b.any_coins ? '  (no coin limit)' : ''}  ${mean(b.wins!).toFixed(0)}%  worst ${Math.min(...b.wins!.filter((_, i) => b.any_coins || i !== builds.filter((o) => o.league === b.league).indexOf(b)))}%`);
}
