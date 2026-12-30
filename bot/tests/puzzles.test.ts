/** Placement puzzles on Discord (owner, 2026-12-29): one bot for both, channels made by the bot, no Claude tokens. */
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ChannelType, Collection, PermissionFlagsBits as P } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { encodePuzzle } from '../../src/engine/placement/code';
import { makePuzzle } from '../../src/engine/placement/puzzle';
import { loadConfig } from '../src/config';
import { Bot } from '../src/discord';
import { type Job, type JobResult, runJob } from '../src/puzzle-job';
import { underDay } from '../src/puzzles';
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
  };
  const roles = new Collection<string, Made>([['everyone', { id: 'everyone', name: '@everyone' }]]);
  const channels = new Collection<string, Made>();
  const sent: Record<string, Sent[]> = {};
  const live = new Map<string, object>();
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
    channels: { fetch: async () => channels, create: make(channels) },
    members: { fetchMe: async () => ({ permissions: { has: (b: bigint) => w.can.has(b) } }), fetch: async (id: string) => ({ displayName: `Name ${id}` }) },
  };
  const mod = open('mod', 'mod');
  const client = {
    user: { id: 'bot', get username() { return w.username; }, setUsername: async (x: string) => void (w.username = x) },
    channels: { fetch: async (id: string) => live.get(id) ?? Promise.reject(Object.assign(new Error('Unknown Channel'), { code: 10003 })) },
  };
  const store = new Store(':memory:', () => w.now);
  const run = async (job: Omit<Job, 'gameDataDir'>): Promise<JobResult> => {
    w.jobs.push(job);
    const seed = job.seed ?? job.code!.split('.')[1]!;
    const puzzle = { seed, goal: 'win' as const, hero: 'Venom', opponent: 'Rebecca: Spike' };
    if (!job.code) return { ok: true, puzzle, score: null, code: null, optimized: job.search ? `OGP1.${seed}.abc.best` : null };
    const last = job.code.split('.').at(-1)!;
    if (last === 'old') return { ok: false, why: 'changed' };
    return { ok: true, puzzle, score: w.scores[last] ?? 50, code: job.code, optimized: 'OGP1.best' };
  };
  const puzzles = new Puzzles({ cfg: cfg.puzzles, site: cfg.site, client: client as never, store, run, problem: async (where, e) => void w.problems.push(`${where}: ${(e as Error)?.message ?? e}`), now: () => w.now, secret: () => 777 });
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
  const submit = async (user: string, end: string, x: { wrong?: string; trainer?: boolean; seed?: string } = {}) => {
    const out: string[] = [];
    let hidden = false;
    await bot.onCommand({
      commandName: 'submit', channelId: 'anywhere', user: { id: user, username: user }, member: { roles: x.trainer ? [store.get('puzzle:id:trainer')] : [] },
      options: { getString: (k: string) => (k === 'code' ? `OGP1.${x.seed ?? TODAY}.abc.${end}` : (x.wrong ?? null)) },
      deferReply: async (r: { flags?: number }) => void (hidden = !!r.flags), reply: async (m: { content: string }) => void out.push(m.content), editReply: async (m: { content: string }) => void out.push(m.content),
    } as never);
    return { text: out.at(-1)!, hidden };
  };
  return { w, store, bot, puzzles, sent, roles, channels, live, press, setup, submit };
}

const ready = async () => {
  const s = world();
  await s.press('mod', await s.setup(), 'Create');
  return s;
};
const chan = (s: ReturnType<typeof world>, name: string) => s.channels.find((c) => c.name === name)!;

describe('/puzzles setup', () => {
  it('shows the whole list first and makes nothing before Create', async () => {
    const s = world();
    const m = await s.setup();
    for (const t of ['Overgeared Hero Simulator Bot', 'Puzzle Trainer', 'Puzzle Official', 'Placement puzzles', '#daily-puzzle', '#puzzle-results', '#puzzle-leaderboard', '#puzzle-review']) expect(m.content).toContain(t);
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
    expect(chan(s, 'daily-puzzle').permissionOverwrites).toContainEqual({ id: 'everyone', deny: [P.SendMessages] });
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
    expect(again.content).not.toContain('#daily-puzzle');
    await s.press('mod', again, 'Create');
    expect(s.channels.size).toBe(before + 1);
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
    expect(s.sent['puzzle-results']!.map((m) => m.content)).toEqual(['## 🧩 Puzzle of December 29\n<@ana> scored **90.5** (1st so far).']);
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
    expect(s.puzzles.entries().files![0]!.attachment.toString()).toBe(`OGP1.${TODAY}.abc.win\n`);
    await s.press(at, m, 'Undo', 'judge');
    expect(m.content).not.toContain('Approved');
    await s.press(at, m, 'Reject', 'judge');
    expect(m.content).toContain('❌ Rejected');
    expect(s.puzzles.entries().content).toMatch(/No entry/);
  });
});

describe('the daily puzzle', () => {
  it("is posted once a day, with yesterday's best and a link", async () => {
    const s = await ready();
    const posts = s.sent['daily-puzzle']!;
    expect(posts).toHaveLength(1);
    expect(posts[0]!.content).toMatch(/Daily puzzle, 2026-12-29\n\*\*Venom\*\*: Beat \*\*Rebecca: Spike\*\*/);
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
    s.live.delete(chan(s, 'daily-puzzle').id);
    s.channels.delete(chan(s, 'daily-puzzle').id);
    s.w.now += 86_400_000;
    await s.puzzles.tick();
    await s.puzzles.tick();
    expect(s.w.problems).toEqual([expect.stringMatching(/channel was deleted, so the puzzles are off/)]);
    expect((await s.setup()).content).toMatch(/- Channel \*\*#daily-puzzle\*\*/);
  });
});

describe('scoring', () => {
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
