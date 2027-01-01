/** Placement puzzles on Discord (owner, 2026-12-29): one bot for both, channels made by the bot, no Claude tokens. */
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ChannelType, Collection, PermissionFlagsBits as P } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { encodeArena } from '../../src/engine/arena/code';
import { arenaPuzzle } from '../../src/engine/arena/puzzle';
import { encodePuzzle } from '../../src/engine/placement/code';
import { makePuzzle } from '../../src/engine/placement/puzzle';
import { loadConfig } from '../src/config';
import { GitHub } from '../src/github';
import { Bot } from '../src/discord';
import { type ArenaFacts, type ArenaResult, type Job, type JobResult, runJob } from '../src/puzzle-job';
import { arenaScoreLine, underDay } from '../src/puzzles';
import { Puzzles } from '../src/puzzles-discord';
import { Requests } from '../src/requests';
import { Store } from '../src/store';
import { slash } from './helpers';

const cfg = loadConfig();
const DAY = Date.UTC(2026, 11, 29, 12);
const TODAY = 'daily-2026-12-29';

interface Made { id: string; name: string; type?: ChannelType; parent?: string; permissions?: unknown[]; permissionOverwrites?: { id: string; allow?: bigint[]; deny?: bigint[] }[] }
type Sent = { id: string; content: string; allowedMentions: unknown; components?: { components: { label: string; custom_id?: string; url?: string }[] }[] };

/** A pretend server with a #mod-channel, and scoring that gives the scores the test wants (by the code's last part). */
function world(o: { can?: bigint[] } = {}) {
  let n = 0;
  const w = {
    can: new Set(o.can ?? [P.ManageChannels, P.ManageRoles]),
    now: DAY,
    scores: {} as Record<string, number>,
    jobs: [] as Omit<Job, 'gameDataDir'>[],
    failAt: null as string | null,
    problems: [] as string[],
    username: 'Monster Bot',
    leagues: [] as ArenaFacts[],
    order: [] as string[],
    same: {} as Record<string, ArenaResult['same']>,
    joins: [] as NonNullable<Job['arenaJoin']>[],
    /** The league file on main, and the bot's pull requests with what they'd make of it. */
    main: 'old', data: 'old',
    pulls: [] as { number: number; state: string; branch: string; file: string; body: string }[],
    told: [] as string[],
    /** Roles given to players, whether the bot may give any, and whether "gone" left the server. */
    given: {} as Record<string, string[]>,
    noRoles: false,
    left: false,
    gh: {},
  };
  const files: Record<string, string> = {};
  const url = (number: number) => `https://github.com/x/y/pull/${number}`;
  w.gh = {
    headSha: async () => 'head',
    createBranch: async (name: string) => void (files[name] = w.main),
    readFile: async (_: string, ref: string) => ({ text: ref === 'main' ? w.main : files[ref], sha: ref === 'main' ? w.main : `${files[ref]}` }),
    writeFile: async (_: string, branch: string, text: string) => {
      files[branch] = text;
      for (const p of w.pulls) if (p.branch === branch) p.file = text;
    },
    openPull: async (branch: string, _: string, body: string) => {
      w.pulls.push({ number: w.pulls.length + 1, state: 'open', branch, file: files[branch]!, body });
      return { number: w.pulls.length, html_url: url(w.pulls.length) };
    },
    pull: async (k: number) => ({ ...w.pulls[k - 1]!, html_url: url(k) }),
    closePull: async (k: number) => void (w.pulls[k - 1]!.state = 'closed'),
    updatePullBody: async (k: number, body: string) => void (w.pulls[k - 1]!.body = body),
  };
  const roles = new Collection<string, Made>([['everyone', { id: 'everyone', name: '@everyone' }]]);
  const channels = new Collection<string, Made>();
  const sent: Record<string, Sent[]> = {};
  const live = new Map<string, object>();
  const edits: { id: string; name: string }[] = [];
  const open = (id: string, name: string) => {
    sent[name] = [];
    const ch = {
      id, name, guildId: 'g', guild,
      send: async (m: Omit<Sent, 'id'>) => {
        const s = { ...m, id: `${id}-${sent[name]!.length}`, edit: async (x: object) => Object.assign(s, x) } as Sent & { edit: unknown };
        sent[name]!.push(s);
        return s;
      },
      messages: { fetch: async (mid: string) => sent[name]!.find((s) => s.id === mid) },
    };
    live.set(id, ch);
    return ch;
  };
  const make = (into: Collection<string, Made>) => async (x: Omit<Made, 'id'>) => {
    if (w.failAt === x.name) throw new Error('Missing Permissions');
    const made = { ...x, id: `id${++n}` };
    into.set(made.id, made);
    if (into === channels) open(made.id, made.name);
    return made;
  };
  const guild = {
    roles: { everyone: { id: 'everyone' }, fetch: async () => roles, create: make(roles) },
    channels: { fetch: async () => channels, create: make(channels), edit: async (id: string, x: { name: string }) => (edits.push({ id, name: x.name }), Object.assign(channels.get(id)!, { name: x.name })) },
    members: { fetchMe: async () => ({ permissions: { has: (b: bigint) => w.can.has(b) } }), fetch: async (id: string) => {
      if (id === 'gone' && w.left) throw Object.assign(new Error('Unknown Member'), { code: 10007 });
      const add = async (r: string) => {
        if (w.noRoles) throw new Error('Missing Permissions');
        (w.given[id] ??= []).push(r);
      };
      return { displayName: `Name ${id}`, roles: { cache: { has: (r: string) => !!w.given[id]?.includes(r) }, add } };
    } },
  };
  const mod = open('mod', 'mod');
  const client = {
    user: { id: 'bot', get username() { return w.username; }, setUsername: async (x: string) => void (w.username = x) },
    channels: { fetch: async (id: string) => live.get(id) ?? Promise.reject(Object.assign(new Error('Unknown Channel'), { code: 10003 })) },
  };
  const store = new Store(':memory:', () => w.now);
  const run = async (job: Omit<Job, 'gameDataDir'>): Promise<JobResult> => {
    w.order.push(job.arenaJoin ? 'join' : job.arenaDay ? 'arena' : job.search ? 'search' : job.code ? 'entry' : 'puzzle');
    if (job.arenaJoin) {
      w.joins.push(job.arenaJoin);
      const { players, from } = job.arenaJoin;
      return { ok: true, puzzle: { seed: from, goal: 'arena', hero: '', opponent: null }, score: null, code: null, optimized: null, joined: { before: w.data, after: `${from} ${players.map((p) => p.by).join()}`, builds: players.map((p) => ({ by: p.by, league: 'Master', name: 'Rose: Burn', rating: 800 })) } };
    }
    if (job.arenaDay) return { ok: true, puzzle: { seed: job.arenaDay, goal: 'arena', hero: '', opponent: null }, score: null, code: null, optimized: null, leagues: w.leagues.map((l) => ({ ...l, seed: `arena-${l.league}-${job.arenaDay}` })) };
    w.jobs.push(job);
    if (/^OGA1/.test(job.code ?? '')) {
      const [, at, , end] = job.code!.split('.') as [string, string, string, string];
      if (end === 'illegal') return { ok: false, why: 'does_not_fit' };
      const league = at.split('-')[1]!;
      const twin = (job.seen ?? []).findIndex((c) => c.split('.').at(-1)!.split('-')[0] === end.split('-')[0]);
      const arena: ArenaResult = { seed: at, league, leagueName: league === 'master' ? 'Master' : 'Diamond', target: 'Spark: Burn', won: 0.9, others: 0.5, same: w.same[end] ?? (twin >= 0 ? { seen: twin } : null) };
      return { ok: true, puzzle: { seed: at, goal: 'arena', hero: 'Rose', opponent: 'Spark: Burn' }, score: w.scores[end] ?? 50, code: job.code!, optimized: null, arena };
    }
    const seed = job.seed ?? job.code!.split('.')[1]!;
    const puzzle = { seed, goal: 'win' as const, hero: 'Venom', opponent: 'Rebecca: Spike' };
    if (!job.code) return { ok: true, puzzle, score: null, code: null, optimized: job.search ? `OGP1.${seed}.abc.best` : null };
    const last = job.code.split('.').at(-1)!;
    if (last === 'old') return { ok: false, why: 'changed' };
    return { ok: true, puzzle, score: w.scores[last] ?? 50, code: job.code, optimized: 'OGP1.best' };
  };
  const puzzles = new Puzzles({ cfg: cfg.puzzles, site: cfg.site, client: client as never, store, run, problem: async (where, e) => void w.problems.push(`${where}: ${(e as Error)?.message ?? e}`), now: () => w.now, secret: () => 777, github: { gh: w.gh as never, base: 'main' }, tell: async (t) => void w.told.push(t) });
  const bot = new Bot({ cfg, data: {}, store, client, puzzles, modChannelId: 'mod', listingChannelId: 'list', log: () => {} } as never);
  const press = async (channelId: string, message: Sent, label: string, user = 'owner') => {
    const b = message.components!.flatMap((r) => r.components).find((c) => c.label === label)!;
    const replies: string[] = [];
    await bot.onButton({ customId: b.custom_id, user: { id: user, username: user }, channelId, guild, message: { ...message, edit: async (x: object) => Object.assign(message, x) }, update: async (x: object) => Object.assign(message, x), reply: async (m: { content: string }) => void replies.push(m.content) } as never);
    return replies;
  };
  const setup = async (opts: Record<string, string> = {}) => {
    await slash(bot, mod as never, 'puzzles setup', opts);
    return sent.mod!.at(-1)!;
  };
  const submit = async (user: string, end: string, x: { wrong?: string; trainer?: boolean; seed?: string; code?: string } = {}) => {
    const out: string[] = [];
    let hidden = false;
    await bot.onCommand({
      commandName: 'submit', channelId: 'anywhere', user: { id: user, username: user }, member: { roles: x.trainer ? [store.get('puzzle:id:trainer')] : [] },
      options: { getString: (k: string) => (k === 'code' ? (x.code ?? `OGP1.${x.seed ?? TODAY}.abc.${end}`) : (x.wrong ?? null)) },
      deferReply: async (r: { flags?: number }) => void (hidden = !!r.flags), reply: async (m: { content: string }) => void out.push(m.content), editReply: async (m: { content: string }) => void out.push(m.content),
    } as never);
    return { text: out.at(-1)!, hidden };
  };
  return { w, edits, store, bot, puzzles, sent, roles, channels, live, press, setup, submit };
}

const ready = async () => {
  const s = world();
  await s.press('mod', await s.setup(), 'Create');
  return s;
};
const chan = (s: ReturnType<typeof world>, name: string) => s.channels.find((c) => c.name === name)!;

it("an arena score's line has the wins and nothing about how achievable the build is (owner, 2026-12-30)", () => {
  const line = arenaScoreLine(70, { seed: 'arena-master-2026-12-30', league: 'master', leagueName: 'Master', target: 'Spark: Burn', won: 0.9, others: 0.5, same: null });
  expect(line).toBe('You scored **70** in Master: 90% of the fights against Spark: Burn, 50% on average against the league.');
  expect(line).not.toMatch(/achievable/);
});

describe('/puzzles setup', () => {
  it('shows the whole list first and makes nothing before Create', async () => {
    const s = world();
    const m = await s.setup();
    for (const t of ['Overgeared Hero Simulator Bot', 'Puzzle Trainer', 'Puzzle Official', 'Placement puzzles', '#daily-random-puzzle', '#daily-arena-puzzle', '#puzzle-results', '#puzzle-leaderboard', '#puzzle-review']) expect(m.content).toContain(t);
    expect(s.channels.size + s.roles.size).toBe(1);
    expect(await s.press('mod', m, 'Create', 'someone')).toEqual(['Only the person who typed the command can answer.']);
    await s.press('mod', m, 'Cancel');
    expect(m.content).toMatch(/nothing was made/);
    expect(s.channels.size + s.roles.size).toBe(1);
  });

  it('says which permissions are missing instead of offering Create', async () => {
    const m = await world({ can: [] }).setup();
    expect(m.content).toContain('First give me: **Manage Channels, Manage Roles**');
    expect(m.components).toBeUndefined();
  });

  it('makes roles without permissions, and a review channel only officials see', async () => {
    const s = await ready();
    expect(s.roles.map((r) => r.permissions).slice(1)).toEqual([[], []]);
    const official = s.roles.find((r) => r.name === 'Puzzle Official')!.id;
    const review = chan(s, 'puzzle-review').permissionOverwrites!;
    expect(review).toContainEqual({ id: 'everyone', deny: [P.ViewChannel] });
    expect(review).toContainEqual({ id: official, allow: [P.ViewChannel] });
    expect(chan(s, 'daily-random-puzzle').permissionOverwrites).toContainEqual({ id: 'everyone', deny: [P.SendMessages] });
    expect(chan(s, 'puzzle-results').permissionOverwrites!.some((x) => x.id === 'everyone')).toBe(false);
    const category = chan(s, 'Placement puzzles');
    expect(category.type).toBe(ChannelType.GuildCategory);
    expect(chan(s, 'puzzle-review').parent).toBe(category.id);
    expect(s.w.username).toBe('Overgeared Hero Simulator Bot');
    // Again: nothing left to make.
    expect((await s.setup()).content).toMatch(/Everything is there already/);
  });

  it('uses a role the server already has', async () => {
    const s = world();
    const m = await s.setup({ officials: 'staff' });
    expect(m.content).toContain('<@&staff> may see the review channel');
    await s.press('mod', m, 'Create');
    expect(s.roles.some((r) => r.name === 'Puzzle Official')).toBe(false);
    expect(chan(s, 'puzzle-review').permissionOverwrites).toContainEqual({ id: 'staff', allow: [P.ViewChannel] });
  });

  it('goes on where it stopped when Discord refuses one', async () => {
    const s = world();
    s.w.failAt = 'puzzle-review';
    const m = await s.setup();
    await s.press('mod', m, 'Create');
    expect(m.content).toMatch(/type `\/puzzles setup` again/);
    expect(s.w.problems[0]).toMatch(/Missing Permissions/);
    const before = s.channels.size;
    s.w.failAt = null;
    const again = await s.setup();
    expect(again.content).not.toContain('#daily-random-puzzle');
    await s.press('mod', again, 'Create');
    expect(s.channels.size).toBe(before + 1);
  });
});

describe('the owner\'s names: daily random puzzle and daily arena puzzle (2026-12-30)', () => {
  const league = { seed: '', league: 'master', leagueName: 'Master', target: 'Spark: Burn' };
  /** A server that was set up before. */
  const old = async () => {
    const s = await ready();
    chan(s, 'daily-random-puzzle').name = 'daily-puzzle';
    s.channels.delete(chan(s, 'daily-arena-puzzle').id);
    s.live.delete(s.store.get('puzzle:id:arena')!);
    s.store.set('puzzle:id:arena', '');
    return s;
  };

  it('renames the channel there is and makes the new one, after showing both', async () => {
    const s = await old();
    const id = chan(s, 'daily-puzzle').id;
    const m = await s.setup();
    expect(m.content).toContain('- Channel **#daily-puzzle** becomes **#daily-random-puzzle**');
    expect(m.content).toContain('- Channel **#daily-arena-puzzle**: everyone reads, only I post');
    expect(m.content).not.toContain('#puzzle-results');
    expect(s.edits).toEqual([]);
    await s.press('mod', m, 'Create');
    expect(s.edits).toEqual([{ id, name: 'daily-random-puzzle' }]);
    expect(chan(s, 'daily-arena-puzzle').permissionOverwrites).toContainEqual({ id: 'everyone', deny: [P.SendMessages] });
    expect((await s.setup()).content).toMatch(/Everything is there already/);
  });

  it('leaves a channel the owner gave another name', async () => {
    const s = await old();
    chan(s, 'daily-puzzle').name = 'my-puzzles';
    await s.press('mod', await s.setup(), 'Create');
    expect(s.edits).toEqual([]);
  });

  it('keeps both puzzles going in the old channel until setup has run again', async () => {
    const s = await old();
    s.w.leagues = [league];
    s.w.now += 86_400_000;
    await s.puzzles.tick();
    expect(s.sent['daily-random-puzzle']!.slice(-2).map((m) => m.content.split('\n')[0])).toEqual(['# 🧩 Daily random puzzle, 2026-12-30', '# ⚔️ Daily arena puzzle, 2026-12-30']);
  });
});

describe('/submit', () => {
  it('waits for setup', async () => {
    expect((await world().submit('ana', 'x')).text).toMatch(/aren't set up/);
  });

  it('answers only the player, and never shows the code to others', async () => {
    const s = await ready();
    s.w.scores = { mine: 90.5 };
    const r = await s.submit('ana', 'mine');
    expect(r.hidden).toBe(true);
    expect(r.text).toContain('You scored **90.5**');
    expect(s.sent['puzzle-results']!.map((m) => m.content)).toEqual(['## 🧩 Puzzle of December 29\n<@ana> scored **90.5** in the random puzzle (1st so far).']);
    expect(s.sent['puzzle-results']![0]!.allowedMentions).toEqual({ parse: [] });
    expect(s.sent['puzzle-review']).toEqual([]);
  });

  it('scores everyone by the same secret fights, and searches the best arrangement once', async () => {
    const s = await ready();
    await s.submit('ana', 'a');
    await s.submit('ben', 'b');
    const [one, two] = s.w.jobs.filter((j) => j.code);
    expect([one!.seedBase, two!.seedBase]).toEqual([777, 777]);
    expect([one!.optimized, two!.optimized]).toEqual([`OGP1.${TODAY}.abc.best`, 'OGP1.best']);
    expect(JSON.stringify([...Object.values(s.sent)])).not.toContain('777');
  });

  it('sets the days apart in the results: a heading over the first result of each day (owner, 2026-12-30)', async () => {
    const s = await ready();
    await s.submit('ana', 'a');
    await s.submit('ben', 'b');
    s.w.now += 86_400_000;
    await s.submit('ana', 'a', { seed: 'daily-2026-12-30' });
    const heads = s.sent['puzzle-results']!.map((m) => /^## .*/.exec(m.content)?.[0]);
    expect(heads).toEqual(['## 🧩 Puzzle of December 29', undefined, '## 🧩 Puzzle of December 30']);
    // Scored after the next day's first result: it says which day it's for.
    expect(underDay('x', '2026-12-29', '2026-12-30')).toBe('x\n-# Puzzle of December 29');
  });

  it("keeps each player's best on the leaderboard, for today and the month", async () => {
    const s = await ready();
    s.w.scores = { a: 90, b: 80, c: 95 };
    await s.submit('ana', 'a');
    expect((await s.submit('ana', 'b')).text).toContain('Your best today stays 90.');
    await s.submit('ben', 'c');
    expect(s.sent['puzzle-results']).toHaveLength(2);
    const board = () => s.sent['puzzle-leaderboard']!;
    expect(board()).toHaveLength(1);
    expect(board()[0]!.content).toMatch(/Today, 2026-12-29\*\*\n🥇 \*\*Name ben\*\*: 95\n🥈 \*\*Name ana\*\*: 90/);
    s.w.now += 86_400_000;
    s.w.scores = { d: 100 };
    await s.submit('ana', 'd', { seed: 'daily-2026-12-30' });
    expect(board()[0]!.content).toMatch(/This month.*\n🥇 \*\*Name ana\*\*: 190\n🥈 \*\*Name ben\*\*: 95/);
  });

  it("doesn't count old and random puzzles, and explains a code it can't use", async () => {
    const s = await ready();
    expect((await s.submit('ana', 'a', { seed: 'daily-2026-12-28' })).text).toMatch(/day is over/);
    expect((await s.submit('ana', 'a', { seed: 'r-abc' })).text).toMatch(/Only today's puzzle counts/);
    expect((await s.submit('ana', 'old')).text).toMatch(/Reload the page/);
    expect((await s.submit('ana', 'a', { seed: 'not a code' })).text).toMatch(/can't read that code/);
    expect(s.store.puzzleBests('2026-01-01', '2026-12-31')).toEqual([]);
  });
});

describe('review by officials', () => {
  it("sends only trainers' entries that beat Optimize or say the simulator is wrong, each arrangement once", async () => {
    const s = await ready();
    s.w.scores = { win: 110, close: 101, low: 40 };
    const review = () => s.sent['puzzle-review']!;
    await s.submit('ana', 'win');
    await s.submit('ana', 'close', { trainer: true });
    await s.submit('ana', 'low', { wrong: 'x' });
    expect(review()).toHaveLength(0);
    expect((await s.submit('ana', 'win', { trainer: true })).text).toMatch(/officials will look/);
    await s.submit('ben', 'win', { trainer: true });
    await s.submit('ana', 'low', { trainer: true, wrong: 'Torch *burns* twice' });
    expect(review()).toHaveLength(2);
    expect(review()[0]!.content).toMatch(/by <@ana>: \*\*110\*\*.*\n\*\*Venom\*\*: Beat \*\*Rebecca: Spike\*\*/);
    expect(review()[0]!.components![0]!.components.at(-1)!.url).toBe(`${cfg.site}#puzzle=OGP1.${TODAY}.abc.win`);
    expect(review()[1]!.content).toContain('Torch \\*burns\\* twice');
  });

  it('approve, undo and reject; approved codes come out without names', async () => {
    const s = await ready();
    s.w.scores = { win: 110 };
    await s.submit('ana', 'win', { trainer: true });
    const m = s.sent['puzzle-review']![0]!;
    const at = chan(s, 'puzzle-review').id;
    await s.press('elsewhere', m, 'Approve');
    expect(s.store.approvedPuzzles()).toEqual([]);
    await s.press(at, m, 'Approve', 'judge');
    expect(m.content).toContain('✅ Approved by <@judge>');
    expect((await s.puzzles.entries()).files![0]!.attachment.toString()).toBe(`OGP1.${TODAY}.abc.win\n`);
    await s.press(at, m, 'Undo', 'judge');
    expect(m.content).not.toContain('Approved');
    await s.press(at, m, 'Reject', 'judge');
    expect(m.content).toContain('❌ Rejected');
    expect((await s.puzzles.entries()).content).toMatch(/No entry/);
  });
});

describe('the daily puzzle', () => {
  it("is posted once a day, with yesterday's best and a link", async () => {
    const s = await ready();
    const posts = s.sent['daily-random-puzzle']!;
    expect(posts).toHaveLength(1);
    expect(posts[0]!.content).toMatch(/Daily random puzzle, 2026-12-29\n\*\*Venom\*\*: Beat \*\*Rebecca: Spike\*\*/);
    expect(posts[0]!.components![0]!.components[0]!.url).toBe(`${cfg.site}#puzzle=daily`);
    await s.submit('ana', 'a');
    await s.puzzles.tick();
    expect(posts).toHaveLength(1);
    s.w.now += 86_400_000;
    await s.puzzles.tick();
    expect(posts).toHaveLength(2);
    expect(posts[1]!.content).toMatch(/Yesterday's best\*\*\n🥇 \*\*Name ana\*\*: 50/);
  });

  it("works out Optimize's arrangement right after posting, once, and the first entry uses it", async () => {
    const s = await ready();
    const day = `OGP1.daily-2026-12-29.abc`;
    expect(s.w.jobs.filter((j) => j.search).map((j) => j.seed)).toEqual(['daily-2026-12-29']);
    await s.puzzles.tick();
    expect(s.w.jobs.filter((j) => j.search)).toHaveLength(1);
    await s.submit('ana', 'a');
    expect(s.w.jobs.at(-1)).toMatchObject({ code: `${day}.a`, optimized: `${day}.best` });
  });

  it('stops when somebody deletes a puzzle channel, and says how to get it back', async () => {
    const s = await ready();
    s.live.delete(chan(s, 'daily-random-puzzle').id);
    s.channels.delete(chan(s, 'daily-random-puzzle').id);
    s.w.now += 86_400_000;
    await s.puzzles.tick();
    await s.puzzles.tick();
    expect(s.w.problems).toEqual([expect.stringMatching(/channel was deleted, so the puzzles are off/)]);
    expect((await s.setup()).content).toMatch(/- Channel \*\*#daily-random-puzzle\*\*/);
  });
});

describe('arena puzzles', () => {
  const arenaReady = async () => {
    const s = world();
    s.w.leagues = [{ seed: '', league: 'master', leagueName: 'Master', target: 'Spark: Burn' }, { seed: '', league: 'diamond', leagueName: 'Diamond', target: 'Kai: Frost' }];
    await s.press('mod', await s.setup(), 'Create');
    const send = (user: string, end: string, x: { league?: string; day?: string; trainer?: boolean; wrong?: string } = {}) => s.submit(user, '', { ...x, code: `OGA1.arena-${x.league ?? 'master'}-${x.day ?? '2026-12-29'}.abc.${end}` });
    return { ...s, send };
  };
  const board = (s: Awaited<ReturnType<typeof arenaReady>>) => s.sent['puzzle-leaderboard']!.find((m) => m.content.includes('Daily arena puzzle leaderboard'))!.content;

  it('posts every league once a day, each with its own link', async () => {
    const s = await arenaReady();
    const posts = () => s.sent['daily-arena-puzzle']!;
    expect(posts()).toHaveLength(1);
    expect(posts()[0]!.content).toMatch(/\*\*Master\*\*: beat \*\*Spark: Burn\*\*\n\*\*Diamond\*\*: beat \*\*Kai: Frost\*\*/);
    expect(posts()[0]!.components![0]!.components.map((c) => c.url)).toEqual(['master', 'diamond'].map((l) => `${cfg.site}#puzzle=arena-${l}-2026-12-29`));
    // Not behind the placement puzzle's search, which takes minutes.
    expect(s.w.order).toEqual(['puzzle', 'arena', 'search']);
    await s.send('ana', 'a');
    await s.puzzles.tick();
    expect(posts()).toHaveLength(1);
    s.w.now += 86_400_000;
    await s.puzzles.tick();
    expect(posts()[1]!.content).toMatch(/Yesterday's best\*\*\nMaster: 🥇 \*\*Name ana\*\*: 50/);
  });

  it('has a board per league, apart from the placement puzzles', async () => {
    const s = await arenaReady();
    s.w.scores = { a: 70, b: 85, c: 40, p: 99 };
    expect((await s.send('ana', 'a')).text).toMatch(/You scored \*\*70\*\* in Master: 90% of the fights against Spark: Burn, 50% on average/);
    await s.send('ben', 'b', { league: 'diamond' });
    expect((await s.send('ana', 'c')).text).toContain('Your best in Master today stays 70.');
    await s.submit('ana', 'p');
    expect(board(s)).toMatch(/Master, 2026-12-29\*\*\n🥇 \*\*Name ana\*\*: 70\n\n\*\*Diamond, 2026-12-29\*\*\n🥇 \*\*Name ben\*\*: 85/);
    expect(s.sent['puzzle-leaderboard']!.find((m) => m.content.includes('Daily random puzzle leaderboard'))!.content).toMatch(/Today, 2026-12-29\*\*\n🥇 \*\*Name ana\*\*: 99\n\n/);
    expect(s.sent['puzzle-results']!.map((m) => m.content)).toContain('## 🧩 Puzzle of December 29\n<@ana> scored **70** in the Master arena puzzle (1st so far).');
  });

  it('makes the day\'s top builds opponents: one pull request, kept up to date until it\'s merged', async () => {
    const s = await arenaReady();
    s.w.scores = { a: 80, b: 95, b2: 76, c: 74, d: 75, e: 77 };
    for (const [who, end] of [['ana', 'a'], ['ben', 'b'], ['ben', 'b2'], ['cat', 'c'], ['dan', 'd'], ['eve', 'e']] as const) await s.send(who, end);
    s.w.now += 86_400_000;
    await s.puzzles.tick();
    await s.puzzles.tick();
    // The three best players with 75 or more, each with their best build, from tomorrow on.
    expect(s.w.joins).toEqual([{ today: '2026-12-30', from: '2026-12-31', players: [['b', 'ben'], ['a', 'ana'], ['e', 'eve']].map(([end, who]) => ({ code: `OGA1.arena-master-2026-12-29.abc.${end}`, by: `Name ${who}` })) }]);
    expect(s.w.pulls).toHaveLength(1);
    expect(s.w.pulls[0]).toMatchObject({ number: 1, state: 'open', file: '2026-12-31 Name ben,Name ana,Name eve' });
    expect(s.w.pulls[0]!.body).toMatch(/\*\*Master\*\*: Rose: Burn, by Name ben \(rating 800\)/);
    expect(s.w.told[0]).toBe('🏟️ 3 top arena builds by players wait to join the leagues.');
    // Not merged: the next day's come on top, in the same one.
    await s.send('dan', 'd', { day: '2026-12-30' });
    s.w.now += 86_400_000;
    await s.puzzles.tick();
    expect(s.w.pulls).toHaveLength(1);
    expect(s.w.pulls[0]!.file).toBe('2027-01-01 Name ben,Name ana,Name eve,Name dan');
    // Merged: they aren't added again.
    s.w.pulls[0]!.state = 'closed';
    s.w.now += 86_400_000;
    await s.puzzles.tick();
    expect(s.w.pulls).toHaveLength(1);
    expect(s.w.joins).toHaveLength(2);
    expect(s.w.problems).toEqual([]);
  });

  it('makes a new pull request with the waiting builds when GitHub no longer has the old one', async () => {
    const s = await arenaReady();
    s.w.scores = { a: 80, d: 80 };
    await s.send('ana', 'a');
    s.w.now += 86_400_000;
    await s.puzzles.tick();
    await s.send('dan', 'd', { day: '2026-12-30' });
    const gh = s.w.gh as { pull: (n: number) => Promise<unknown> };
    gh.pull = (n) => new GitHub({ token: 't', repo: 'a/b', base: 'main', fetch: async () => new Response('{}', { status: 404 }) }).pull(n);
    s.w.now += 86_400_000;
    await s.puzzles.tick();
    expect(s.w.problems).toEqual([]);
    expect(s.w.pulls).toHaveLength(2);
    expect(s.w.pulls[1]!.file).toBe('2027-01-01 Name ana,Name dan');
  });

  it('waits until the server has main\'s newest data', async () => {
    const s = await arenaReady();
    s.w.scores = { a: 80, d: 80 };
    await s.send('ana', 'a');
    s.w.main = 'newer';
    s.w.now += 86_400_000;
    await s.puzzles.tick();
    await s.puzzles.tick();
    expect([s.w.joins.length, s.w.pulls.length]).toEqual([1, 0]);
    s.w.main = 'old';
    s.w.now += 11 * 60_000;
    await s.puzzles.tick();
    expect(s.w.pulls[0]!.file).toBe('2026-12-31 Name ana');
  });

  it('replaces the pull request when the league changed on main meanwhile', async () => {
    const s = await arenaReady();
    s.w.scores = { a: 80, d: 80 };
    await s.send('ana', 'a');
    s.w.now += 86_400_000;
    await s.puzzles.tick();
    await s.send('dan', 'd', { day: '2026-12-30' });
    s.w.main = 'newer';
    s.w.data = 'newer';
    s.w.now += 86_400_000;
    await s.puzzles.tick();
    expect(s.w.pulls.map((p) => p.state)).toEqual(['closed', 'open']);
    expect(s.w.pulls[1]!.file).toBe('2027-01-01 Name ana,Name dan');
  });

  it('gives the credit to whoever found a build first', async () => {
    const s = await arenaReady();
    s.w.same = { copy: { league: 'Spark: Burn' } };
    s.w.scores = { 'x-1': 60, 'x-2': 90 };
    expect((await s.send('ana', 'copy')).text).toMatch(/in the league already.*doesn't count/);
    await s.send('ana', 'x-1');
    expect((await s.send('ben', 'x-2')).text).toMatch(/<@ana> sent in nearly the same build first today, so it doesn't count/);
    // Their own build made better still counts.
    expect((await s.send('ana', 'x-2')).text).toContain("That's your best in Master today, and number 1 so far.");
    expect(board(s)).not.toContain('Name ben');
  });

  it("explains a build that breaks its league's rules, and doesn't count old or practice puzzles", async () => {
    const s = await arenaReady();
    expect((await s.send('ana', 'illegal')).text).toMatch(/breaks a rule of its league/);
    expect((await s.send('ana', 'a', { day: '2026-12-28' })).text).toMatch(/day is over/);
    expect((await s.send('ana', 'a', { day: 'rabc' })).text).toMatch(/Only today's puzzles count/);
    expect(board(s)).not.toContain('Name ana');
  });

  it('gives the best 3 of each puzzle the trainer role after every day, also for days before, and shows their good entries to the officials', async () => {
    const s = await arenaReady();
    s.w.left = true;
    s.w.scores = { a: 90, b: 95, c: 60, d: 72, e: 100, f: 99, p: 103, q: 80 };
    for (const [who, end, league] of [['ana', 'a', 'master'], ['ben', 'b', 'diamond'], ['cat', 'c', 'master'], ['dan', 'd', 'diamond'], ['gone', 'e', 'master']] as const) await s.send(who, end, { league });
    await s.submit('pam', 'p');
    await s.submit('ana', 'q');
    await s.puzzles.tick();
    // The day isn't over.
    expect(s.w.given).toEqual({});
    const role = s.store.get('puzzle:id:trainer')!;
    // The bot was off when the day ended: caught up on, and ben's build of the new day comes along with the role.
    s.w.now += 86_400_000;
    await s.send('ben', 'f', { day: '2026-12-30' });
    s.w.noRoles = true;
    await s.puzzles.tick();
    await s.puzzles.tick();
    expect(s.w.problems).toEqual(['giving the best players the trainer role: Missing Permissions']);
    s.w.noRoles = false;
    s.w.now += 7 * 3_600_000;
    await s.puzzles.tick();
    // Gone left the server, and nobody moves up. Only pam and ana played the random puzzle.
    expect(s.w.given).toEqual({ ana: [role], ben: [role], pam: [role] });
    const review = s.sent['puzzle-review']!;
    expect(review.map((m) => m.content.split('\n')[0]!.replace(/^.*by /, '')).sort()).toEqual(['<@ana>: **90** in Master', '<@ben>: **95** in Diamond', '<@ben>: **99** in Master', '<@pam>: **103** (Optimize is 100)']);
    expect(review.flatMap((m) => m.components!.flatMap((r) => r.components.flatMap((c) => c.url ?? [])))).toContain(`${cfg.site}#puzzle=OGL1.master.f`);
    // The next day adds nobody twice.
    s.w.now += 86_400_000;
    await s.puzzles.tick();
    await s.puzzles.tick();
    expect([s.w.given.ben, review.length]).toEqual([[role], 4]);
  });

  it("sends a trainer's strong build to the officials; approved ones come out with the player's name", async () => {
    const s = await arenaReady();
    s.w.scores = { a: 90, b: 90, c: 10 };
    await s.send('ana', 'b');
    await s.send('ana', 'a', { trainer: true });
    await s.send('ana', 'c', { trainer: true });
    const review = s.sent['puzzle-review']!;
    expect(review).toHaveLength(1);
    expect(review[0]!.content).toMatch(/\*\*90\*\* in Master\n\*\*Rose\*\*: Beat \*\*Spark: Burn\*\*/);
    await s.press(chan(s, 'puzzle-review').id, review[0]!, 'Approve', 'judge');
    expect(s.store.approvedPuzzles()).toEqual([]);
    expect((await s.puzzles.entries()).files!.map((f) => [f.name, f.attachment.toString()])).toEqual([['arena-entries.txt', 'OGA1.arena-master-2026-12-29.abc.a Name ana\n']]);
  });
});

describe('scoring', () => {
  it('puts a real top arena build in its league', { timeout: 180_000 }, () => {
    const { data } = loadGameDataFromDir('data');
    const p = arenaPuzzle(data, 'arena-platinum-2026-12-30')!;
    const code = encodeArena(p, { ...p.target.entry, placements: p.target.entry.placements.filter((q) => data.gear.has(q.item)) });
    const r = runJob(data, { gameDataDir: 'data', arenaJoin: { today: '2026-12-31', from: '2027-01-01', players: [{ code, by: 'Ana: #1' }] }, seedBase: 0, fights: 0 });
    expect(r).toMatchObject({ ok: true, joined: { builds: [{ by: 'Ana: #1', league: 'Platinum' }] } });
    expect(r.ok && r.joined!.after).toMatch(/^from: "?2027-01-01"?$/m);
  });

  it('scores a real arena build, and knows one it has seen', { timeout: 120_000 }, () => {
    const { data } = loadGameDataFromDir('data');
    const p = arenaPuzzle(data, 'arena-platinum-2026-12-30')!;
    const entry = { ...p.target.entry, placements: p.target.entry.placements.filter((q) => data.gear.has(q.item)) };
    const code = encodeArena(p, entry);
    const r = runJob(data, { gameDataDir: '', code, seedBase: 5, fights: 0, seen: [encodeArena(p, p.target.entry), code] });
    expect(r).toMatchObject({ ok: true, code, puzzle: { goal: 'arena', opponent: p.target.name }, arena: { league: 'platinum', leagueName: 'Platinum', same: { seen: 1 } } });
    expect(runJob(data, { gameDataDir: '', arenaDay: '2026-12-30', seedBase: 0, fights: 0 })).toMatchObject({ ok: true, leagues: ['master', 'diamond', 'platinum', 'random'].map((league) => ({ league })) });
  });


  it('scores a real code against a known best arrangement', { timeout: 120_000 }, () => {
    const { data } = loadGameDataFromDir('data');
    // The seed decides the goal: a damage puzzle is quicker.
    const seed = Array.from({ length: 40 }, (_, i) => `r-t${i}`).find((s) => makePuzzle(data, s).goal === 'damage')!;
    const q = makePuzzle(data, seed);
    const code = encodePuzzle(data, q, q.layout.placements);
    expect(runJob(data, { gameDataDir: '', code, seedBase: 5, fights: 3, optimized: code })).toMatchObject({ ok: true, score: 100, code, optimized: code, puzzle: { seed, goal: 'damage', opponent: null } });
    expect(runJob(data, { gameDataDir: '', code: code.replace(/\.[a-z0-9]+\.([a-z0-9]+)$/, '.zzz.$1'), seedBase: 5, fights: 3 })).toEqual({ ok: false, why: 'changed' });
  });
});

describe('questions from the server itself (deploy/ask.sh)', () => {
  it('writes the answer and its files, and forgets the last ones', async () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'ask-')), 'requests');
    let round = 0;
    const r = new Requests(dir, { suggestions: async (say) => say({ content: 'done', files: [{ name: `../part${++round}.zip`, data: Buffer.from('zip') }] }), entries: async () => Promise.reject(new Error('no luck')) });
    await r.tick();
    expect(readdirSync(dir)).toEqual([]);
    for (const n of ['suggestions', 'suggestions', 'entries']) {
      writeFileSync(join(dir, `${n}.ask`), '');
      await r.tick();
      expect(existsSync(join(dir, `${n}.ask`))).toBe(false);
    }
    expect(readdirSync(join(dir, 'suggestions')).sort()).toEqual(['answer.txt', 'part2.zip']);
    expect(readFileSync(join(dir, 'entries', 'answer.txt'), 'utf8')).toBe('Failed: no luck\n');
  });
});
