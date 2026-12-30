/** `/ladder` in #mod-channel: only server admins (and the owner) may change what's in the build ladder. */
import { ARENA_CODE, decodeEntry, decodeLeagueBuild, encodeLeagueBuild } from '../../src/engine/arena/code';
import { type ArenaEntry, RANDOM, entryIssues, fromArenaBuild, gearIds, leagueList, limitsOf } from '../../src/engine/arena/league';
import { arenaSeedParts } from '../../src/engine/arena/puzzle';
import type { GameData } from '../../src/engine/loader';
import { tidyWork } from '../../src/ui/state/puzzleBag';
import { arenaFromCode } from '../../src/ui/state/puzzleCodes';
import type { CommandCall, Suggestion } from './commands';
import { type Ladder, plain } from './ladder';
import { pack } from './mod';

export type ReadBuild = { ok: true; league: string; code: string; /** What the league or hero can't have, left out. */ left: string[] } | { ok: false; why: string };

/** The same build always written the same way, so it can't join twice: the pets' items where the battle would put them, Mythic pieces in the gear's order. */
function oneWay(data: GameData, league: string, entry: ArenaEntry): ArenaEntry {
  const tidy = tidyWork(data, limitsOf(data, league)!, { entry, stored: [] }).entry;
  return { ...tidy, mythic: [...new Set(gearIds(tidy.gear))].filter((g) => tidy.mythic.includes(g)) };
}

/** One code: a link or code of the Puzzle page (they carry their league), or a normal build code with its profile (`league` says which). */
export function readBuildCode(data: GameData, text: string, league: string): ReadBuild {
  const done = (id: string, entry: ArenaEntry, left: string[] = []): ReadBuild => {
    const limits = id === RANDOM ? null : limitsOf(data, id);
    if (!limits) return { ok: false, why: 'it is from the random league, which changes every day' };
    const issues = entryIssues(data, limits, entry);
    if (!issues.length) entry = oneWay(data, id, entry);
    if (issues.length) return { ok: false, why: issues.slice(0, 3).join(' ') };
    const code = encodeLeagueBuild(id, entry);
    return decodeLeagueBuild(data, code) ? { ok: true, league: id, code, left } : { ok: false, why: "it can't be written as a league build" };
  };
  const own = /OGL1\.([a-z0-9]{1,20})\.([a-z0-9-]+)/i.exec(text);
  if (own) {
    const entry = decodeEntry(own[2]!.toLowerCase());
    return entry ? done(own[1]!.toLowerCase(), entry) : { ok: false, why: 'part of the code is missing' };
  }
  const puzzle = ARENA_CODE.exec(text.toLowerCase().replace('oga1.', 'OGA1.'))?.[0].split('.');
  if (puzzle) {
    const entry = decodeEntry(puzzle[3]!);
    const at = arenaSeedParts(puzzle[1]!);
    return entry && at ? done(at.league, entry) : { ok: false, why: 'part of the code is missing' };
  }
  const limits = limitsOf(data, league)!;
  try {
    const hero = [...data.heroes.keys()][0]!;
    const { work, left, bare } = arenaFromCode(data, limits, text, { entry: { hero, gear: { weapon: null, shield: null, rings: [], gloves: [] }, mythic: [], pets: [], links: [], placements: [] }, stored: [] });
    if (bare) return { ok: false, why: 'a normal build code needs its profile in it, or the skill links and blessings are missing. Tick the profile when you export' };
    return done(league, work.entry, left);
  } catch (e) {
    return { ok: false, why: `it can't be read (${plain(String((e as Error)?.message ?? e)).slice(0, 120)})` };
  }
}

/** The puzzles' own builds of a league, with their names. */
const puzzleBuilds = (data: GameData, league: string) =>
  data.arena_builds
    .filter((b) => b.league === league)
    .flatMap((b) => {
      const r = readBuildCode(data, encodeLeagueBuild(league, fromArenaBuild(b)), league);
      return r.ok ? [{ league, code: r.code, name: b.name, player: b.by ?? null }] : [];
    });

const time = (min: number) => (min < 90 ? `about ${min} minute${min === 1 ? '' : 's'}` : `about ${Math.round(min / 60)} hours`);

export function ladderCommand({ sub, opts }: CommandCall, d: { ladder: Ladder; data: GameData; who: string; published: boolean }): string[] {
  const { ladder, data } = d;
  const wait = () => {
    const min = ladder.minutesLeft();
    return min ? ` Everything is fought in ${time(min)}.` : '';
  };
  const league = opts.league ?? leagueList(data)[0]!.id;
  if (sub === 'add') {
    const codes = [...new Set((opts.codes ?? '').split(/\s+/).filter(Boolean))];
    const read = codes.map((c) => readBuildCode(data, c, league));
    const good = read.flatMap((r) => (r.ok ? [r] : []));
    const alone = codes.length === 1;
    const clean = (t: string | undefined) => (t ? plain(t).trim().slice(0, 40) : '');
    const { added, there, full } = ladder.add(good.map((r) => ({ league: r.league, code: r.code, name: alone ? clean(opts.name) : '', player: clean(opts.player) || null })), d.who);
    const leftOut = (code: string) => good.find((g) => g.code === code)!.left;
    return pack([
      added.length ? `Added ${added.length} build${added.length === 1 ? '' : 's'} to the build ladder. I'll post here when ${added.length === 1 ? 'it has' : 'they have'} fought everyone.${wait()}` : 'Nothing was added.',
      ...added.map((r) => `- ${ladder.title(r)} (${data.arena!.leagues.find((l) => l.id === r.league)!.name})${leftOut(r.code).length ? `, without ${plain(leftOut(r.code).join(', '))}: not possible in this league` : ''}`),
      ...there.map((r) => `- Already there: ${ladder.title(r)}`),
      ...(full ? [`- No room for ${full} more: take some out with \`/ladder remove\`, or raise \`max_builds\` in the bot's settings.`] : []),
      ...read.flatMap((r, i) => (r.ok ? [] : [`- ${alone ? 'The code' : `Code ${i + 1}`} didn't work: ${r.why}.`])),
    ]);
  }
  if (sub === 'puzzle-builds') {
    const { added, there, full } = ladder.add(puzzleBuilds(data, league), d.who);
    return [`Added ${added.length} puzzle builds.${there.length ? ` ${there.length} were there already.` : ''}${full ? ` No room for ${full} more.` : ''}${wait()}`];
  }
  if (sub === 'remove') {
    const gone = /^\d+$/.test(opts.build ?? '') ? ladder.remove(Number(opts.build)) : null;
    if (!gone) return ['Pick a build from the list.'];
    return [`Took out ${ladder.title(gone)}. To put it back:\n\`\`\`\n/ladder add codes:${gone.code}\n\`\`\``];
  }
  const all = ladder.standings();
  if (!all.length) return ['The build ladder is empty. Add builds with `/ladder add`, or the puzzles\' own with `/ladder puzzle-builds`.'];
  return pack([
    ...all.flatMap((s) => [
      `**${s.name}**: ${s.ranked.length} ranked${s.waiting.length ? `, ${s.waiting.length} waiting` : ''}${s.left ? `, ${s.left} matchups left` : ''}`,
      ...s.ranked.map((x, i) => `${i + 1}. ${ladder.title(x.row)}: ${x.rating ?? 'nobody to fight yet'}`),
    ]),
    `${all.some((s) => s.left) ? wait().trim() : 'Every fight is done.'}${d.published ? '' : " The site doesn't get it: GITHUB_TOKEN isn't set on the server."}`,
  ].filter(Boolean));
}

/** Builds to take out, while typing. */
export function suggestLadder(ladder: Ladder, typed: string): Suggestion[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  return ladder
    .list()
    .map((r) => ({ name: `${ladder.title(r)} (${r.league})`.slice(0, 100), value: String(r.id) }))
    .filter((s) => words.every((w) => s.name.toLowerCase().includes(w)))
    .slice(0, 25);
}
