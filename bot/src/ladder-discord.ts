/** `/ladder` in #mod-channel: only server admins (and the owner) may change what's in the build ladder. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { type OwnBuild, decodeOwnBuild, encodeOwnBuild, withPlus } from '../../src/engine/arena/account';
import { ARENA_CODE, decodeEntry, encodeLeagueBuild } from '../../src/engine/arena/code';
import { type ArenaEntry, RANDOM, entryIssues, fromArenaBuild, leagueList, limitsOf } from '../../src/engine/arena/league';
import { arenaSeedParts } from '../../src/engine/arena/puzzle';
import type { GameData } from '../../src/engine/loader';
import { tidyWork } from '../../src/ui/state/puzzleBag';
import { ownFromCode } from '../../src/ui/state/puzzleCodes';
import type { CommandCall, Suggestion } from './commands';
import { type Ladder, plain } from './ladder';
import { pack } from './mod';

export type ReadBuild = { ok: true; league: string; code: string; /** What the hero can't have, left out. */ left: string[] } | { ok: false; why: string };

/** The same build always written the same way, so it can't join twice: the pets' items where the battle would put them. `plus`: with its weapon at that +x. */
function oneWay(data: GameData, b: OwnBuild, plus: number | null): string | null {
  const account = plus === null ? b.account : withPlus(data, b.account, b.entry, plus);
  return account && encodeOwnBuild(data, account, tidyWork(data, b.limits, { entry: b.entry, stored: [] }).entry);
}

/** One code: a link or code of the Puzzle page (with its league's stars and gear), or a normal build code with its profile (with that profile's own). */
export function readBuildCode(data: GameData, text: string, plus: number | null = null): ReadBuild {
  const done = (code: string, left: string[] = []): ReadBuild => {
    const b = decodeOwnBuild(data, code);
    if (!b) return { ok: false, why: "the hero can't have this build" };
    const one = oneWay(data, b, plus);
    if (!one) return { ok: false, why: `its weapon can't be +${plus}` };
    const read = decodeOwnBuild(data, one);
    return read ? { ok: true, league: read.league, code: one, left } : { ok: false, why: "it can't be written as a code" };
  };
  const league = (id: string, entry: ArenaEntry | null): ReadBuild => {
    if (!entry) return { ok: false, why: 'part of the code is missing' };
    const limits = id === RANDOM ? null : limitsOf(data, id);
    if (!limits) return { ok: false, why: 'it is from the random league, which changes every day' };
    const issues = entryIssues(data, limits, entry);
    return issues.length ? { ok: false, why: issues.slice(0, 3).join(' ') } : done(encodeLeagueBuild(id, entry));
  };
  const own = /OGC1\.[a-z0-9.-]+/i.exec(text);
  if (own) return done(`OGC1${own[0].slice(4).toLowerCase()}`);
  const known = /OGL1\.([a-z0-9]{1,20})\.([a-z0-9-]+)/i.exec(text);
  if (known) return league(known[1]!.toLowerCase(), decodeEntry(known[2]!.toLowerCase()));
  const puzzle = ARENA_CODE.exec(text.toLowerCase().replace('oga1.', 'OGA1.'))?.[0].split('.');
  if (puzzle) return league(arenaSeedParts(puzzle[1]!)?.league ?? RANDOM, decodeEntry(puzzle[3]!));
  try {
    const { code, left, bare } = ownFromCode(data, text);
    if (bare) return { ok: false, why: 'a normal build code needs its profile in it, or its stars, skill links and blessings are missing. Tick the profile when you export' };
    return done(code, left);
  } catch (e) {
    return { ok: false, why: `it can't be read (${plain(String((e as Error)?.message ?? e)).slice(0, 120)})` };
  }
}

/** The puzzles' own builds of a league, with their names. */
const puzzleBuilds = (data: GameData, league: string, plus: number | null) =>
  data.arena_builds
    .filter((b) => b.league === league && !b.gone)
    .flatMap((b) => {
      const r = readBuildCode(data, encodeLeagueBuild(league, fromArenaBuild(b)), plus);
      return r.ok ? [{ league, code: r.code, name: b.name, player: b.by ?? null }] : [];
    });

/** The builds that come with the bot. One that can't be read is left out (a test looks at them). */
export const ownList = (data: GameData, path = fileURLToPath(new URL('../ladder-builds.yaml', import.meta.url))) =>
  (parse(readFileSync(path, 'utf8')) as { name: string; code: string }[]).flatMap(({ name, code }) => {
    const r = readBuildCode(data, code);
    return r.ok ? [{ league: r.league, code: r.code, name }] : [];
  });

const time = (min: number) => (min < 90 ? `about ${min} minute${min === 1 ? '' : 's'}` : `about ${Math.round(min / 60)} hours`);

export function ladderCommand({ sub, opts }: CommandCall, d: { ladder: Ladder; data: GameData; who: string; published: boolean }): string[] {
  const { ladder, data } = d;
  const wait = () => {
    const min = ladder.minutesLeft();
    return min ? ` Everything is fought in ${time(min)}.` : '';
  };
  const plus = opts.plus === undefined ? null : Number(opts.plus);
  if (sub === 'add') {
    const codes = [...new Set((opts.codes ?? '').split(/\s+/).filter(Boolean))];
    const read = codes.map((c) => readBuildCode(data, c, plus));
    const good = read.flatMap((r) => (r.ok ? [r] : []));
    const alone = codes.length === 1;
    const clean = (t: string | undefined) => (t ? plain(t).trim().slice(0, 40) : '');
    const { added, there, full } = ladder.add(good.map((r) => ({ league: r.league, code: r.code, name: alone ? clean(opts.name) : '', player: clean(opts.player) || null })), d.who);
    const leftOut = (code: string) => good.find((g) => g.code === code)!.left;
    return pack([
      added.length ? `Added ${added.length} build${added.length === 1 ? '' : 's'} to the build ladder. I'll post here when ${added.length === 1 ? 'it has' : 'they have'} fought everyone.${wait()}` : 'Nothing was added.',
      ...added.map((r) => `- ${ladder.title(r)} ${leftOut(r.code).length ? `, without ${plain(leftOut(r.code).join(', '))}: the hero can't have that` : ''}`),
      ...there.map((r) => `- Already there: ${ladder.title(r)}`),
      ...(full ? [`- No room for ${full} more: take some out with \`/ladder remove\`, or raise \`max_builds\` in the bot's settings.`] : []),
      ...read.flatMap((r, i) => (r.ok ? [] : [`- ${alone ? 'The code' : `Code ${i + 1}`} didn't work: ${r.why}.`])),
    ]);
  }
  if (sub === 'puzzle-builds') {
    const { added, there, full } = ladder.add(leagueList(data).filter((l) => l.id !== RANDOM && l.id === (opts.league ?? l.id)).flatMap((l) => puzzleBuilds(data, l.id, plus)), d.who);
    return [`Added ${added.length} puzzle builds.${there.length ? ` ${there.length} were there already.` : ''}${full ? ` No room for ${full} more.` : ''}${wait()}`];
  }
  if (sub === 'remove') {
    const gone = /^\d+$/.test(opts.build ?? '') ? ladder.remove(Number(opts.build)) : null;
    if (!gone) return ['Pick a build from the list.'];
    return [`Took out ${ladder.title(gone)}. To put it back:\n\`\`\`\n/ladder add codes:${gone.code}\n\`\`\``];
  }
  const s = ladder.standing();
  if (!ladder.list().length) return ['The build ladder is empty. Add builds with `/ladder add`, or the puzzles\' own with `/ladder puzzle-builds`.'];
  return pack([
    `**Build ladder**: ${s.ranked.length} ranked${s.waiting.length ? `, ${s.waiting.length} waiting` : ''}${s.left ? `, ${s.left} matchups left` : ''}`,
    ...s.ranked.map((x, i) => `${i + 1}. ${ladder.title(x.row)}: ${x.rating ?? 'nobody to fight yet'}`),
    `${s.left ? wait().trim() : 'Every fight is done.'}${d.published ? '' : " The site doesn't get it: GITHUB_TOKEN isn't set on the server."}`,
  ].filter(Boolean));
}

/** Builds to take out, while typing. */
export function suggestLadder(ladder: Ladder, typed: string): Suggestion[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  return ladder
    .list()
    .map((r) => ({ name: ladder.title(r).slice(0, 100), value: String(r.id) }))
    .filter((s) => words.every((w) => s.name.toLowerCase().includes(w)))
    .slice(0, 25);
}
