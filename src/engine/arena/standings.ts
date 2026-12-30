/**
 * Who's in a league and in what order: its builds fight each other, the weakest leave, and the rest are written to
 * data/arena_builds.yaml. Used by `npm run arena-builds` and by the Discord bot, which adds each day's top players' builds
 * (owner, 2026-12-29: "we need to add top user builds from each day as some of the new meta competitors").
 */
import { runBattle } from '../combat/battle';
import type { ArenaDay, GameData } from '../loader';
import type { ArenaBuild } from '../model';
import { type Breakdown, addToBreakdown } from '../optimize';
import { opponentOf } from '../placement/score';
import { ratingsOf } from './groups';
import { type ArenaEntry, type Limits, arenaRules, bagLines, entryIssues, fromArenaBuild, gearIds, limitsOf, loadoutOf, sameShare, sideOf } from './league';
import { winShare } from './puzzle';
import { realismOf } from './realism';

/** Two builds of the simulator's with this much in common count as one. */
const ALIKE = 0.7;
/** Fights per pair for a league's order (the owner, 2026-12-30: "make it 100", so nothing is picked for lucky fights). */
export const PAIR_FIGHTS = 100;
/** The same when the bot adds players' builds on its slow server: every build still has over 100 fights in all. */
const QUICK_FIGHTS = 20;

export interface Found {
  entry: ArenaEntry;
  /** The player who made it. */
  by?: string;
  /** It's in the data file already. */
  old?: ArenaBuild;
}


/** Every pair's share, on seeds the search never saw. `known`: what's in the data file is taken from there. */
function table(data: GameData, limits: Limits, found: readonly Found[], fights: number, known: readonly ArenaBuild[]): number[][] {
  const sides = found.map((f) => sideOf(data, limits, f.entry));
  const los = sides.map((s) => loadoutOf(data, s));
  const w = found.map(() => found.map(() => 0.5));
  for (let i = 0; i < found.length; i++)
    for (let j = i + 1; j < found.length; j++) {
      const at = known.indexOf(found[j]!.old!);
      const read = at >= 0 && known.includes(found[i]!.old!) ? found[i]!.old!.wins?.[at] : undefined;
      w[i]![j] = read !== undefined ? read / 100 : winShare(data, los[i]!, sides[i]!, sides[j]!, fights, 900_000);
      w[j]![i] = 1 - w[i]![j]!;
    }
  return w;
}

/** What it deals its damage with, most first. */
function damageOf(data: GameData, limits: Limits, e: ArenaEntry, foes: readonly ArenaEntry[]): string[] {
  const b: Breakdown = { myDamage: {}, foeDamage: {}, items: {} };
  const lo = loadoutOf(data, sideOf(data, limits, e));
  foes.forEach((f, i) => {
    const s = sideOf(data, limits, f);
    addToBreakdown(b, runBattle(lo, [opponentOf(s.profile, s.layout)], { mode: 'arena', seed: 700 + i, trace: false }));
  });
  return Object.entries(b.myDamage)
    .sort((x, y) => y[1] - x[1])
    .map(([k]) => data.statuses.get(k)?.name ?? k);
}

const inFile = (wins: readonly number[]) => wins.map((x) => Math.round(1000 * x) / 10);

/** Which build leaves, or undefined when the league is fine: a hero's third build by the simulator, then the simulator's weakest while it has more than its share, then the weakest of all. */
function leaves(data: GameData, found: readonly Found[], at: readonly number[]): number | undefined {
  const { builds_max, builds_simulator, builds_per_hero } = arenaRules(data);
  const order = found.map((_, i) => i).sort((a, b) => at[b]! - at[a]!);
  const sim = order.filter((i) => !found[i]!.by);
  const many = sim.find((i, k) => sim.slice(0, k).filter((o) => found[o]!.entry.hero === found[i]!.entry.hero).length >= builds_per_hero);
  if (many !== undefined) return many;
  if (found.length <= builds_max) return undefined;
  return sim.length > builds_simulator ? sim.at(-1) : order.at(-1);
}

/** The league's builds, best first, out of everything there is. Builds that don't fit the league, or are nearly the same as an earlier one, are left out. */
export function standings(data: GameData, league: string, all: readonly Found[], opts: { fights?: number; keepWins?: boolean } = {}): ArenaBuild[] {
  const limits = limitsOf(data, league)!;
  const same = arenaRules(data).same_build_pct / 100;
  let found = all.filter((f, i) => !entryIssues(data, limits, f.entry).length && !all.slice(0, i).some((o) => sameShare(data, o.entry, f.entry) >= (f.by ? same : ALIKE)));
  let w = table(data, limits, found, opts.fights ?? PAIR_FIGHTS, opts.keepWins ? leagueBuilds(data, league) : []);
  /** Rounded like in the file, so the order is the same when it's read back. */
  const realism = (f: Found) => Math.round(1000 * realismOf(data, limits, f.entry).realism) / 1000;
  let real = found.map(realism);
  for (;;) {
    const go = leaves(data, found, ratingsOf(w, real));
    if (go === undefined) break;
    found = found.filter((_, i) => i !== go);
    real = real.filter((_, i) => i !== go);
    w = w.filter((_, i) => i !== go).map((row) => row.filter((_, j) => j !== go));
  }
  const at = ratingsOf(w, real);
  const order = found.map((_, i) => i).sort((a, b) => at[b]! - at[a]!);
  const entries = order.map((i) => found[i]!.entry);
  const names = new Set<string>();
  return order.map((i) => {
    const wins = inFile(order.map((j) => w[i]![j]!));
    return describe(data, league, limits, found[i]!, entries, wins, names);
  });
}

/** A build as it goes in the file: named after what deals the most damage, with its best starting equipment. */
export function describe(data: GameData, league: string, limits: Limits, f: Found, foes: readonly ArenaEntry[], wins: number[], names?: Set<string>): ArenaBuild {
  const { entry } = f;
  const taken = (n: string) => !!names?.has(`${entry.hero}|${n}`);
  let name = f.old?.name;
  if (!name || taken(name)) {
    const from = damageOf(data, limits, entry, foes);
    const short = (n: number) => from.slice(0, n).join(' + ') || 'no damage';
    name = short(1);
    for (let n = 2; taken(name) && n < 5; n++) name = short(n);
  }
  names?.add(`${entry.hero}|${name}`);
  const real = realismOf(data, limits, entry);
  return { league, name, hero: entry.hero, gear: entry.gear, mythic: entry.mythic.filter((g) => gearIds(entry.gear).includes(g)), pets: entry.pets, links: entry.links, ...(entry.blessings?.length ? { blessings: entry.blessings } : {}), ...(entry.skins?.length ? { skins: entry.skins } : {}), bag: bagLines(entry.placements), ...(entry.slots?.length ? { slots: entry.slots.map((c) => `${c.x} ${c.y}`) } : {}), ...(f.by ? { by: f.by } : {}), realism: Math.round(1000 * real.realism) / 10, start: real.start, wins };
}

/** How a build does against each of the league's, in the file's form. */
export function anyCoinsWins(data: GameData, league: string, e: ArenaEntry, foes: readonly ArenaEntry[], fights = QUICK_FIGHTS): number[] {
  const limits = limitsOf(data, league)!;
  const mine = sideOf(data, limits, e);
  const me = loadoutOf(data, mine);
  return inFile(foes.map((o) => winShare(data, me, mine, sideOf(data, limits, o), fights, 950_000)));
}

export const leagueBuilds = (data: GameData, league: string) => data.arena_builds.filter((b) => b.league === league && !b.any_coins);
export const asFound = (b: ArenaBuild): Found => ({ entry: fromArenaBuild(b), ...(b.by ? { by: b.by } : {}), old: b });

/** A league with players' builds added. The fights there are already aren't fought again: only the new builds'. */
export function withPlayers(data: GameData, league: string, players: readonly { entry: ArenaEntry; by: string }[], fights = QUICK_FIGHTS): ArenaBuild[] {
  const builds = standings(data, league, [...leagueBuilds(data, league).map(asFound), ...players], { fights, keepWins: true });
  const rich = data.arena_builds.find((b) => b.league === league && b.any_coins);
  return rich ? [...builds, { ...rich, wins: anyCoinsWins(data, league, fromArenaBuild(rich), builds.map(fromArenaBuild), fights) }] : builds;
}

// ------------------------------------------------------------------ the file

const q = (s: string) => (/^[A-Za-z0-9][A-Za-z0-9 +'-]*$/.test(s) && !/^\d/.test(s) ? s : JSON.stringify(s));
const list = (xs: readonly string[]) => `[${xs.join(', ')}]`;
function lines(b: ArenaBuild): string {
  const g = b.gear;
  return [
    `  - league: ${b.league}`,
    `    name: ${q(b.name)}`,
    `    hero: ${b.hero}`,
    `    gear: { weapon: ${g.weapon}, shield: ${g.shield}, rings: ${list(g.rings)}, gloves: ${list(g.gloves)} }`,
    `    mythic: ${list(b.mythic)}`,
    `    pets: ${list(b.pets)}`,
    `    links: ${list(b.links)}`,
    ...(b.blessings?.length ? [`    blessings: ${list(b.blessings)}`] : []),
    ...(b.skins?.length ? [`    skins: ${list(b.skins)}`] : []),
    ...(b.by ? [`    by: ${JSON.stringify(b.by)}`] : []),
    ...(b.any_coins ? ['    any_coins: true'] : []),
    ...(b.was !== undefined ? [`    was: ${b.was}`] : []),
    ...(b.was_wins ? [`    was_wins: ${list(b.was_wins.map(String))}`] : []),
    ...(b.gone ? ['    gone: true'] : []),
    ...(b.realism !== undefined ? [`    realism: ${b.realism}`] : []),
    ...(b.start && !b.gone ? [`    start: ${list(b.start)}`] : []),
    ...(b.wins && !b.gone ? [`    wins: ${list(b.wins.map(String))}`] : []),
    ...(b.slots?.length ? [`    slots: ${list(b.slots.map((x) => JSON.stringify(x)))}`] : []),
    '    bag:',
    ...b.bag.map((l) => `      - ${l}`),
  ].join('\n');
}

const key = (b: ArenaBuild) => JSON.stringify([b.league, b.hero, b.gear, b.mythic, b.pets, b.links, b.bag, ...(b.slots ? [b.slots] : []), ...(b.blessings || b.skins ? [[b.blessings, b.skins]] : [])]);

/**
 * The file's new text. With `from`, the new builds count from that day on: the day's puzzles are the same for everyone, so
 * the builds from before stay in the file for the days before it (`was` and `was_wins` = their place and wins then, `gone` = only there for that).
 */
export function arenaFile(text: string, builds: readonly ArenaBuild[], change?: { from: string; before: ArenaDay }): string {
  const head = text.split(/\n(?:from|builds):/)[0]!;
  const plain = builds.map(({ was: _w, was_wins: _v, gone: _g, ...b }): ArenaBuild => b);
  if (!change) return `${head}\nbuilds:\n${plain.map(lines).join('\n')}\n`;
  const old = new Map(change.before.map((b, i) => [key(b), i]));
  const stays = plain.map((b) => {
    const i = b.any_coins ? undefined : old.get(key(b));
    return i === undefined ? b : { ...b, was: i, was_wins: change.before[i]!.wins };
  });
  const there = new Set(stays.map((b) => b.was));
  const left = change.before.flatMap((b, i): ArenaBuild[] => (there.has(i) ? [] : [{ ...b, was: i, was_wins: b.wins, gone: true }]));
  return `${head}\nfrom: "${change.from}"\nbuilds:\n${[...stays, ...left].map(lines).join('\n')}\n`;
}
