/** Placement puzzles: what the bot writes, and what `/puzzles setup` makes. The Discord side is in puzzles-discord.ts. */
import { RANDOM } from '../../src/engine/arena/league';
import type { BotConfig } from './config';
import { escape, rankedLines } from './leaderboard';
import type { ArenaFacts, ArenaResult, PuzzleFacts } from './puzzle-job';
import type { PuzzleEntry, Store } from './store';

export const CHANNELS = ['daily', 'arena', 'results', 'leaderboard', 'review'] as const;
/** Without these the puzzles are off. The arena posts in the other daily channel until it has its own. */
export const NEEDED = CHANNELS.filter((c) => c !== 'arena');
export type PuzzleChannel = (typeof CHANNELS)[number];
/** Everything setup makes, by the name it's remembered under in the store ("puzzle:id:<part>"). */
export type Part = 'category' | 'trainer' | 'official' | PuzzleChannel;
export const partKey = (part: Part) => `puzzle:id:${part}`;

type Cfg = BotConfig['puzzles'];

const WHO: Record<PuzzleChannel, string> = {
  daily: 'everyone reads, only I post',
  arena: 'everyone reads, only I post',
  results: 'everyone reads and writes',
  leaderboard: 'everyone reads, only I post',
  review: 'only officials see it',
};

/** What setup still has to make, as the list the owner reads before pressing Create. */
export function setupList(cfg: Cfg, missing: ReadonlySet<Part>, officialRoleId: string | null, rename: boolean, renamed: readonly PuzzleChannel[] = []): string[] {
  return [
    ...(rename ? [`- My name becomes **${cfg.bot_name}**`] : []),
    ...(missing.has('trainer') ? [`- Role **${cfg.trainer_role}** (no permissions): entries of players with it can train Optimize`] : []),
    ...(officialRoleId ? [`- <@&${officialRoleId}> may see the review channel and approve entries`] : missing.has('official') ? [`- Role **${cfg.official_role}** (no permissions): sees the review channel and approves entries`] : []),
    ...(missing.has('category') ? [`- Category **${cfg.category}**`] : []),
    ...renamed.map((c) => `- Channel **#${cfg.channels[c].was}** becomes **#${cfg.channels[c].name}**`),
    ...CHANNELS.filter((c) => missing.has(c)).map((c) => `- Channel **#${cfg.channels[c].name}**: ${WHO[c]}`),
  ];
}

export const ID = {
  create: 'ogp:create',
  cancel: 'ogp:cancel',
  /** ogp:<approved|rejected|pending>:<entry> */
  review: (state: 'approved' | 'rejected' | 'pending', id: number) => `ogp:${state}:${id}`,
};

export function parseReview(customId: string): { state: 'approved' | 'rejected' | 'pending'; id: number } | null {
  const m = /^ogp:(approved|rejected|pending):(\d+)$/.exec(customId);
  return m ? { state: m[1] as 'approved', id: Number(m[2]) } : null;
}

const row = (...components: object[]) => [{ type: 1, components }];
const link = (label: string, url: string) => ({ type: 2, style: 5, label, url });
const press = (label: string, style: number, custom_id: string) => ({ type: 2, style, label, custom_id });

/** The question under setup's list: `userId` is the only one who can answer. */
export const setupButtons = (userId: string, officialRoleId: string | null) =>
  row(press('Create', 3, `${ID.create}:${userId}:${officialRoleId ?? 'new'}`), press('Cancel', 2, `${ID.cancel}:${userId}:-`));

export const goalText = (p: PuzzleFacts) => (p.goal !== 'damage' ? `Beat **${p.opponent}**` : 'Deal the most damage in 30 seconds');
export const puzzleUrl = (site: string, what: string) => `${site}#puzzle=${what}`;

export function dailyPost(site: string, day: string, p: PuzzleFacts, winners: string[]) {
  return {
    content: [
      `# 🧩 Daily random puzzle, ${day}`,
      `**${p.hero}**: ${goalText(p)}`,
      'Put every item in the bag, press **Copy my best for Discord**, then send it with `/submit`. 100 = as good as Optimize.',
      ...(winners.length ? ['', "**Yesterday's best**", ...winners] : []),
    ].join('\n'),
    components: row(link("Play today's puzzle", puzzleUrl(site, 'daily'))),
  };
}

const num = (n: number) => Math.round(n * 10) / 10;

/** Best scores of a day, best first. */
export const dayBoard = (store: Store, day: string) => store.puzzleBests(day, day).map((r) => ({ userId: r.user_id, value: num(r.score) }));

/** Each player's best scores of the month's daily puzzles added up. */
export function monthBoard(store: Store, day: string): { userId: string; value: number }[] {
  const sum = new Map<string, number>();
  for (const r of store.puzzleBests(`${day.slice(0, 7)}-01`, `${day.slice(0, 7)}-31`)) sum.set(r.user_id, (sum.get(r.user_id) ?? 0) + r.score);
  return [...sum].map(([userId, value]) => ({ userId, value: num(value) })).sort((a, b) => b.value - a.value);
}

export function boardView(store: Store, day: string, names: ReadonlyMap<string, string>, show: number, now: number): string {
  const today = rankedLines(dayBoard(store, day), names, show);
  const month = rankedLines(monthBoard(store, day), names, show);
  return [
    '# 🧩 Daily random puzzle leaderboard',
    `**Today, ${day}**`,
    ...(today.length ? today : ['Nobody yet.']),
    '',
    '**This month** (best score of each day, added up)',
    ...(month.length ? month : ['Nobody yet.']),
    '',
    `Updated <t:${Math.round(now / 1000)}:R>`,
  ].join('\n').slice(0, 2000);
}

const PLACE = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;

/** The line in the results channel: never the code, or everyone could copy the arrangement. */
export const resultLine = (userId: string, score: number, place: number) => `<@${userId}> scored **${num(score)}** in the random puzzle (${PLACE(place)} so far).`;

/** "December 30". */
const dayName = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
/**
 * Over a day's first result, to set the days apart (owner, 2026-12-30): a puzzle's day starts at 00:00 UTC, so Discord's own
 * date line is somewhere else for most people. `under` is the day the last heading was for.
 */
export function underDay(line: string, day: string, under: string): string {
  if (day === under) return line;
  // Sent in before midnight, scored after the next day's first result.
  if (day < under) return `${line}\n-# Puzzle of ${dayName(day)}`;
  return `## 🧩 Puzzle of ${dayName(day)}\n${line}`;
}

/** What an entry's link opens. An arena build's keeps working when the league changes. */
export function reviewCode(e: Pick<PuzzleEntry, 'code' | 'league'>): string {
  const build = e.league && e.league !== RANDOM ? e.code.split('.')[3] : null;
  return build ? `OGL1.${e.league}.${build}` : e.code;
}

/** An entry for the officials. `p` is null for one that was sent in before its player was a trainer. */
export function reviewView(e: PuzzleEntry, p: PuzzleFacts | null, site: string) {
  return {
    content: [
      `**Entry #${e.id}** by <@${e.user_id}>: **${num(e.score)}** ${e.league ? `in ${escape(e.league[0]!.toUpperCase() + e.league.slice(1))}` : '(Optimize is 100)'}`,
      p ? `**${p.hero}**: ${goalText(p)}` : `Sent in for the puzzle of ${dayName(e.day!)}`,
      ...(e.note ? [`They say the simulator is wrong: ${escape(e.note)}`] : []),
    ].join('\n'),
    components: reviewRow(e.id, 'pending', puzzleUrl(site, reviewCode(e))),
  };
}

export function reviewRow(id: number, state: PuzzleEntry['review'], url: string) {
  const look = link('Look at it', url);
  return state === 'pending' ? row(press('Approve', 3, ID.review('approved', id)), press('Reject', 4, ID.review('rejected', id)), look) : row(press('Undo', 2, ID.review('pending', id)), look);
}

/** Why a code can't be scored. */
export const WHY = {
  unreadable: "I can't read that code. On the Puzzle page, press **Copy my best for Discord** and paste all of it.",
  changed: 'That puzzle has changed since you opened the page. Reload the page and arrange it again.',
  does_not_fit: "Those items don't fit in the bag like that. Copy the code from the Puzzle page again.",
} as const;

// ------------------------------------------------------------------ arena puzzles

export function arenaPost(site: string, day: string, leagues: readonly ArenaFacts[], winners: ReadonlyMap<string, string>) {
  return {
    content: [
      `# ⚔️ Daily arena puzzle, ${day}`,
      'Everyone has the same account in a league. Draft any build that beats the target, without losing to the rest of the league: each is half of your score.',
      ...leagues.map((l) => `**${l.leagueName}**: beat **${l.target}**`),
      'Press **Copy my best for Discord**, then send it with `/submit`. The first to find a build gets the credit.',
      ...(winners.size ? ['', "**Yesterday's best**", ...leagues.flatMap((l) => (winners.has(l.league) ? [`${l.leagueName}: ${winners.get(l.league)}`] : []))] : []),
    ].join('\n').slice(0, 2000),
    // Discord fits five buttons in a row.
    components: row(...leagues.slice(0, 5).map((l) => link(l.leagueName, puzzleUrl(site, l.seed)))),
  };
}

export const arenaDayBoard = (store: Store, day: string, league: string) => store.puzzleBests(day, day, league).map((r) => ({ userId: r.user_id, value: num(r.score) }));

/** Each player's best score of every day and league of the month, added up. */
export function arenaMonthBoard(store: Store, day: string, leagues: readonly ArenaFacts[]): { userId: string; value: number }[] {
  const sum = new Map<string, number>();
  for (const l of leagues) for (const r of store.puzzleBests(`${day.slice(0, 7)}-01`, `${day.slice(0, 7)}-31`, l.league)) sum.set(r.user_id, (sum.get(r.user_id) ?? 0) + r.score);
  return [...sum].map(([userId, value]) => ({ userId, value: num(value) })).sort((a, b) => b.value - a.value);
}

export function arenaBoardView(store: Store, day: string, leagues: readonly ArenaFacts[], names: ReadonlyMap<string, string>, show: number, now: number): string {
  const month = rankedLines(arenaMonthBoard(store, day, leagues), names, show);
  return [
    '# ⚔️ Daily arena puzzle leaderboard',
    ...leagues.flatMap((l) => {
      const lines = rankedLines(arenaDayBoard(store, day, l.league), names, show);
      return [`**${l.leagueName}, ${day}**`, ...(lines.length ? lines : ['Nobody yet.']), ''];
    }),
    '**This month** (best score of each day and league, added up)',
    ...(month.length ? month : ['Nobody yet.']),
    '',
    `Updated <t:${Math.round(now / 1000)}:R>`,
  ].join('\n').slice(0, 2000);
}

const share = (x: number) => `${Math.round(x * 100)}%`;
export const arenaScoreLine = (score: number, a: ArenaResult) => `You scored **${num(score)}** in ${a.leagueName}: ${share(a.won)} of the fights against ${a.target}, ${share(a.others)} on average against the league.`;
export const arenaResultLine = (userId: string, score: number, a: ArenaFacts, place: number) => `<@${userId}> scored **${num(score)}** in the ${a.leagueName} arena puzzle (${PLACE(place)} so far).`;
