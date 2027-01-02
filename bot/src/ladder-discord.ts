/** `/ladder` in #mod-channel: only server admins (and the owner) may change what's in the build ladder. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { decodeOwnBuild } from '../../src/engine/arena/account';
import { askFirst, chanceText, realismOf, tooDear } from '../../src/engine/arena/realism';
import { encodeLeagueBuild } from '../../src/engine/arena/code';
import { arenaRules, RANDOM, fromArenaBuild, leagueList } from '../../src/engine/arena/league';
import type { GameData } from '../../src/engine/loader';
import { readBuildCode } from '../../src/ui/state/puzzleCodes';
import type { CommandCall, Suggestion } from './commands';
import { type Ladder, plain, timeText } from './ladder';
import { pack } from './mod';
import { cut } from './words';

const priceOf = (data: GameData, code: string) => {
  const b = decodeOwnBuild(data, code)!;
  return { tooDear: tooDear(data, b.limits, b.entry) };
};
const realOf = (data: GameData, code: string) => {
  const b = decodeOwnBuild(data, code)!;
  return realismOf(data, b.limits, b.entry);
};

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

/** Every code in that file, also ones that don't fit the rules now. */
export const ownCodes = (path = fileURLToPath(new URL('../ladder-builds.yaml', import.meta.url))) => (parse(readFileSync(path, 'utf8')) as { code: string }[]).map((b) => b.code);

export function ladderCommand({ sub, opts }: CommandCall, d: { ladder: Ladder; data: GameData; who: string; published: boolean }): string[] {
  const { ladder, data } = d;
  const wait = () => {
    const min = ladder.minutesLeft();
    return min ? ` Everything is fought in ${timeText(min)}.` : '';
  };
  const plus = opts.plus === undefined ? null : Number(opts.plus);
  if (sub === 'add') {
    const codes = [...new Set((opts.codes ?? '').split(/\s+/).filter(Boolean))];
    const read = codes.map((c) => readBuildCode(data, c, plus));
    // What no run can pay for never joins; what hardly any run gets joins once somebody says it's right (owner, 2026-12-30).
    const why = (c: (typeof read)[number]): string | null => (c.ok ? priceOf(data, c.code).tooDear : `${c.why}`);
    const prices = new Map(read.flatMap((r) => (r.ok && !why(r) ? [[r.code, realOf(data, r.code)] as const] : [])));
    const asks = read.flatMap((r) => (r.ok && opts.sure !== 'yes' && prices.has(r.code) && askFirst(data, prices.get(r.code)!) ? [r] : []));
    const good = read.flatMap((r) => (r.ok && prices.has(r.code) && !asks.includes(r) ? [r] : []));
    const real = (code: string) => { const x = prices.get(code)!; return `${x.cost} coins (about ${x.suggested} is the most to aim for with ${x.earns}), ${Math.round(100 * x.realism)}% achievable, realistic score ${Math.round(100 * x.chance)}%`; };
    const alone = codes.length === 1;
    const { added, there, full } = ladder.add(good.map((r) => ({ league: r.league, code: r.code, name: alone ? clean(opts.name) : '', player: clean(opts.player) || null })), d.who);
    const leftOut = (code: string) => good.find((g) => g.code === code)!.left;
    return pack([
      added.length ? `Added ${added.length} build${added.length === 1 ? '' : 's'} to the build ladder. I'll post here when ${added.length === 1 ? 'it has' : 'they have'} fought everyone.${wait()}` : 'Nothing was added.',
      ...added.map((r) => `- ${ladder.title(r)} ${`: ${real(r.code)}`}${leftOut(r.code).length ? `, without ${plain(leftOut(r.code).join(', '))}: the hero can't have that` : ''}`),
      ...there.map((r) => `- Already there: ${ladder.title(r)}`),
      ...(full ? [`- No room for ${full} more: take some out with \`/ladder remove\`, or raise \`max_builds\` in the bot's settings.`] : []),
      ...read.flatMap((r, i) => (why(r) ? [`- ${alone ? 'The code' : `Code ${i + 1}`} ${r.ok ? "isn't added" : "didn't work"}: ${plain(why(r)!)}.`] : [])),
      ...(asks.length ? [`**Are you sure?** ${asks.length === 1 ? 'This build is' : 'These builds are'} hardly ever possible, so ${asks.length === 1 ? "it isn't" : "they aren't"} added yet:`] : []),
      ...asks.flatMap((r) => [`- ${real(r.code)}: ${chanceText(data, prices.get(r.code)!)}. To add it anyway:`, `\`\`\`\n/ladder add codes:${r.code} sure:yes${plus === null ? '' : ` plus:${plus}`}${alone && opts.name ? ` name:${clean(opts.name)}` : ''}${clean(opts.player) ? ` player:${clean(opts.player)}` : ''}\n\`\`\``]),
    ]);
  }
  if (sub === 'puzzle-builds') {
    const all = leagueList(data).filter((l) => l.id !== RANDOM && l.id === (opts.league ?? l.id)).flatMap((l) => puzzleBuilds(data, l.id, plus));
    const fine = all.filter((b) => !priceOf(data, b.code).tooDear);
    const { added, there, full } = ladder.add(fine, d.who);
    return [`Added ${added.length} puzzle builds.${all.length > fine.length ? ` Left out ${all.length - fine.length} that cost more coins than a run can ever bring in.` : ''}${there.length ? ` ${there.length} were there already.` : ''}${full ? ` No room for ${full} more.` : ''}${wait()}`];
  }
  if (sub === 'remove' || sub === 'rename') {
    const typed = opts.build ?? '';
    const id = typed.startsWith(PICKED) ? Number(typed.slice(PICKED.length)) : null;
    const was = ladder.list().find((r) => r.id === id);
    if (was && sub === 'rename') {
      const old = ladder.title(was);
      return [`Renamed ${old} to **${ladder.title(ladder.rename(was.id, clean(opts.name))!)}**. The site has it in a few minutes.${was.name ? ` To undo it, use \`/ladder rename\` again with the name \`${plain(was.name)}\`.` : ''}`];
    }
    const gone = was && ladder.remove(was.id);
    if (gone) return [`Took out ${ladder.title(gone)}. To put it back:\n\`\`\`\n/ladder add codes:${gone.code}\n\`\`\``];
    // Only a build picked from the list is changed: typed words or a number could mean another one.
    const all = everyBuild(ladder);
    const found = typed.startsWith(PICKED) || typed === WHOLE_LIST ? [] : matching(all, typed);
    return pack([
      `Nothing was ${sub === 'remove' ? 'taken out' : 'renamed'}. ${found.length ? `These fit "${plain(typed).slice(0, 100)}"` : `All ${all.length} builds`}. Type \`/ladder ${sub}\`, then a place such as #12 or part of a name, and pick the build from the list:`,
      ...(found.length ? found : all).map((b) => `- ${b.text}`),
    ]);
  }
  const s = ladder.standing();
  if (!ladder.list().length) return ['The build ladder is empty. Add builds with `/ladder add`, or the puzzles\' own with `/ladder puzzle-builds`.'];
  return pack([
    `**Build ladder**: ${s.ranked.length} ranked${s.waiting.length ? `, ${s.waiting.length} waiting` : ''}${s.left ? `, ${s.left} matchups left` : ''}`,
    ...s.ranked.map((x, i) => `${i + 1}. ${ladder.title(x.row)}: ${x.rating ?? 'nobody to fight yet'}`),
    `Tomorrow's arena puzzles can be drawn from: ${ladder.drawCounts().map((c) => `${c.league} ${c.builds}`).join(', ')}. A league with fewer than ${arenaRules(data).draw.least} builds plays with its own.`,
    `${s.left ? wait().trim() : 'Every fight is done.'}${d.published ? '' : " The site doesn't get it: GITHUB_TOKEN isn't set on the server."}`,
  ].filter(Boolean));
}

/** A name as it's kept: as long as the command takes, and nothing that formats a message. */
const clean = (t: string | undefined) => (t ? plain(t).trim().slice(0, 40) : '');

/** What picking a build in the list sends: its id, which can't be mistaken for a place somebody typed. */
const PICKED = 'build:';
/** What picking "… more" sends: the answer is every build. */
const WHOLE_LIST = 'whole list';
/** Discord shows at most this many. */
const MAX = 25;

/** Every build on the ladder with its place, best first; then those without one (new, or not fitting today's rules). */
function everyBuild(ladder: Ladder): { id: number; text: string }[] {
  const { ranked, waiting } = ladder.standing();
  const placed = new Set([...ranked.map((x) => x.row), ...waiting].map((r) => r.id));
  return [
    ...ranked.map(({ row, rating }, i) => ({ id: row.id, text: `#${i + 1} ${ladder.title(row)}${rating === null ? '' : `, Elo ${rating}`}` })),
    ...waiting.map((r) => ({ id: r.id, text: `New: ${ladder.title(r)}` })),
    ...ladder.list().filter((r) => !placed.has(r.id)).map((r) => ({ id: r.id, text: `Off the site: ${ladder.title(r)}` })),
  ];
}

/** The ones with every typed word in them. "#1" is number 1 only. */
function matching<T extends { text: string }>(builds: readonly T[], typed: string): T[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  return builds.filter(({ text }) => words.every((w) => (/^#\d+$/.test(w) ? text.startsWith(`${w} `) : text.toLowerCase().includes(w))));
}

/** Builds to take out or rename, while typing. When not all fit, the last line says how many more there are (owner, 2027-01-02: "Make sure admins can see and autofill all the builds"). */
export function suggestLadder(ladder: Ladder, typed: string): Suggestion[] {
  const found = matching(everyBuild(ladder), typed);
  const shown = found.length > MAX ? found.slice(0, MAX - 1) : found;
  const more = found.length - shown.length;
  return [
    ...shown.map((b) => ({ name: cut(b.text), value: `${PICKED}${b.id}` })),
    ...(more ? [{ name: `… ${more} more: type a place (#${MAX}), hero or name. Pick this to see every build`, value: WHOLE_LIST }] : []),
  ];
}
