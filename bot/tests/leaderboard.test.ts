/** The suggestion leaderboard: who had how many suggestions approved (owner, 2026-12-24). */
import { AuditLogEvent, Collection } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { Bot } from '../src/discord';
import { leaderboardView } from '../src/leaderboard';
import { Store } from '../src/store';
import { creditLine } from '../src/suggested-by';
import { discordForum } from '../src/suggestions-discord';
import { slash } from './helpers';

const OWNER = '900000';
const ANA = '100001';
const BEN = '100002';
const id = (n: number) => `15000000000000${String(n).padStart(4, '0')}`;

interface Post { id: string; author: string; thumbs: string[]; text?: string }
interface Entry { id: string; type: AuditLogEvent; by: string; post: string; name?: string; kind?: number }

/** A pretend server: a forum, an audit log (pages of 100, newest first) and a leaderboard channel. */
function setup(o: { posts?: Post[]; log?: Entry[]; ownerThumb?: boolean; store?: Store } = {}) {
  const posts = o.posts ?? [];
  const log = o.log ?? [];
  const world = { posts, log, denied: false, pages: 0 };
  const store = o.store ?? new Store();
  const names: Record<string, string> = { [ANA]: 'Ana_*', [BEN]: 'Ben', [OWNER]: 'Boss' };
  const guild = {
    fetchAuditLogs: async (q: { type: AuditLogEvent; before?: string }) => {
      if (world.denied) throw Object.assign(new Error('Missing Permissions'), { code: 50013 });
      world.pages++;
      const page = world.log.filter((e) => e.type === q.type && (!q.before || BigInt(e.id) < BigInt(q.before))).sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? 1 : -1)).slice(0, 100);
      return { entries: new Collection(page.map((e) => [e.id, { id: e.id, targetId: e.post, executorId: e.by, changes: [{ key: 'name', old: e.name ?? 'Gone' }, { key: 'type', old: e.kind ?? 11 }] }])) };
    },
    members: { fetch: async (u: string) => (names[u] ? { displayName: names[u] } : Promise.reject(new Error('Unknown Member'))) },
  };
  const thread = (p: Post) => {
    const reactions = new Collection(p.thumbs.length ? [['👍', { emoji: { name: '👍' }, me: p.thumbs.includes('bot'), users: { fetch: async () => new Collection(p.thumbs.map((u) => [u, {}])) } }]] : []);
    return { id: p.id, name: `Idea ${p.id.slice(-1)}`, guildId: 'g', parentId: 'forum', ownerId: p.author, messages: { fetch: async () => ({ content: p.text ?? '', reactions: { cache: reactions } }) } };
  };
  const forumChannel = {
    id: 'forum', guild,
    threads: { fetchActive: async () => ({ threads: new Collection(world.posts.map((p) => [p.id, thread(p)])) }), fetchArchived: async () => ({ threads: new Collection(), hasMore: false }) },
  };
  const channel = (cid: string) => {
    const sent: { id: string; content: string; allowedMentions: unknown; edit: (m: object) => Promise<unknown> }[] = [];
    return { id: cid, sent, send: async (m: { content: string }) => {
      const s = { ...m, id: `${cid}-${sent.length}`, edit: async (x: object) => Object.assign(s, x) } as (typeof sent)[number];
      sent.push(s);
      return s;
    }, messages: { fetch: async (mid: string) => sent.find((s) => s.id === mid) ?? Promise.reject(Object.assign(new Error('Unknown Message'), { code: 10008 })) } };
  };
  const mod = channel('mod');
  const board = channel('777777');
  const client = { user: { id: 'bot' }, users: { fetch: async () => Promise.reject(new Error('Unknown User')) }, channels: { fetch: async (c: string) => ({ forum: forumChannel, mod, 777777: board })[c] ?? null } };
  const cfg = loadConfig();
  cfg.suggestions.reviewer_ids.push(OWNER);
  if (o.ownerThumb !== undefined) cfg.suggestions.leaderboard.count_owner_thumb = o.ownerThumb;
  const bot = new Bot({ cfg, store, client, modChannelId: 'mod', listingChannelId: 'list', log: () => {}, suggestionsForum: discordForum(client as never, 'forum', '👍', store) } as never);
  const type = (command: string, opts: Record<string, string> = {}) => slash(bot, mod, command, opts);
  return { world, store, bot, type, mod, board };
}

const del = (n: number, post: string, by = OWNER, more: Partial<Entry> = {}): Entry => ({ id: String(n), type: AuditLogEvent.ThreadDelete, by, post, ...more });
const made = (n: number, post: string, by: string): Entry => ({ id: String(n), type: AuditLogEvent.ThreadCreate, by, post });

describe('suggestion leaderboard', () => {
  it('counts a post the bot made in #ask-claude for the player it is from, also when it is deleted', async () => {
    const s = setup({ posts: [{ id: id(1), author: 'bot', thumbs: ['bot'], text: `${creditLine('Ben', BEN)} in #ask-claude` }, { id: id(2), author: 'bot', thumbs: ['bot'], text: 'Welcome' }], log: [made(1, id(3), 'bot'), del(2, id(3))] });
    await s.type('leaderboard channel', { channel: '777777' });
    expect(s.board.sent[0]!.content).toContain('🥇 **Ben**: 1');
    expect(s.store.suggestions().map((p) => p.author_id).sort()).toEqual([BEN, null, null].sort());
  });

  it("counts finished posts, the owner's 👍 and posts the owner deleted, and leaves the owner off", async () => {
    const s = setup({
      posts: [{ id: id(1), author: ANA, thumbs: ['bot'] }, { id: id(2), author: ANA, thumbs: [OWNER] }, { id: id(3), author: ANA, thumbs: [BEN] }, { id: id(4), author: OWNER, thumbs: ['bot'] }],
      log: [made(1, id(5), BEN), del(2, id(5))],
    });
    await s.type('leaderboard channel', { channel: '777777' });
    expect(s.board.sent).toHaveLength(1);
    expect(s.board.sent[0]!.content).toMatch(/🥇 \*\*Ana\\_\\\*\*\*: 2\n🥈 \*\*Ben\*\*: 1\n/);
    expect(s.board.sent[0]!.content).not.toContain('Boss');
    expect(s.board.sent[0]!.allowedMentions).toEqual({ parse: [] });
  });

  it("can leave the owner's 👍 out (config)", async () => {
    const s = setup({ ownerThumb: false, posts: [{ id: id(1), author: ANA, thumbs: ['bot'] }, { id: id(2), author: ANA, thumbs: [OWNER] }] });
    await s.type('leaderboard channel', { channel: '777777' });
    expect(s.board.sent[0]!.content).toMatch(/: 1\n/);
  });

  it('keeps the count after posts are deleted, in one message, even when the audit log has forgotten them', async () => {
    const s = setup({ posts: [{ id: id(1), author: ANA, thumbs: ['bot'] }, { id: id(2), author: ANA, thumbs: [] }] });
    await s.type('leaderboard channel', { channel: '777777' });
    s.world.posts = [];
    s.world.log = [del(5, id(1), 'bot'), del(6, id(2))];
    await s.bot.updateLeaderboard();
    expect(s.board.sent).toHaveLength(1);
    expect(s.board.sent[0]!.content).toMatch(/: 2\n/);
    s.world.log = [];
    await s.bot.updateLeaderboard();
    expect(s.board.sent[0]!.content).toMatch(/: 2\n/);
  });

  it("doesn't count posts others deleted, or private threads", async () => {
    const s = setup({ log: [made(1, id(1), ANA), made(2, id(2), ANA), made(3, id(3), ANA), del(4, id(1), ANA), del(5, id(2), 'bot'), del(6, id(3), OWNER, { kind: 12 })] });
    await s.type('leaderboard channel', { channel: '777777' });
    expect(s.board.sent[0]!.content).toContain('Nobody yet');
  });

  it('reads the whole audit log the first time (100 at a time), then only what is new', async () => {
    const log = Array.from({ length: 250 }, (_, i) => [made(i + 1, id(i), ANA), del(i + 1001, id(i))]).flat();
    const s = setup({ log });
    await s.type('leaderboard channel', { channel: '777777' });
    expect(s.board.sent[0]!.content).toMatch(/: 250\n/);
    s.world.pages = 0;
    await s.bot.updateLeaderboard();
    expect(s.world.pages).toBe(1);
  });

  it("lists deleted posts it can't trace instead of guessing, and /credit settles them for good", async () => {
    const s = setup({ log: [del(1, id(1), OWNER, { name: 'Old idea' }), made(2, id(2), BEN), del(3, id(2), OWNER, { name: 'Not an idea' })] });
    await s.type('leaderboard channel', { channel: '777777' });
    expect(s.mod.sent.at(-1)!.content).toMatch(/author I can't find \(1\)[\s\S]*Old idea/);
    await s.type('credit post', { post: id(1), player: ANA });
    await s.type('credit nobody', { post: id(2) });
    await s.type('credit extra', { player: ANA, number: '3' });
    await s.bot.updateLeaderboard();
    expect(s.board.sent[0]!.content).toMatch(/Ana.*: 4\n/);
    expect(s.board.sent[0]!.content).not.toContain('Ben');
    await s.type('credit post', { post: '12', player: ANA });
    expect(s.mod.sent.at(-1)!.content).toMatch(/^I don't know a post `12`/);
  });

  it('says when View Audit Log is missing, still shows the rest, and catches up once it has it', async () => {
    const s = setup({ posts: [{ id: id(1), author: ANA, thumbs: ['bot'] }], log: [made(1, id(2), BEN), del(2, id(2))] });
    s.world.denied = true;
    await s.type('leaderboard channel', { channel: '777777' });
    expect(s.mod.sent.some((m) => m.content.includes('**View Audit Log**'))).toBe(true);
    expect(s.board.sent[0]!.content).toContain('Ana');
    s.world.denied = false;
    await s.bot.updateLeaderboard();
    expect(s.board.sent[0]!.content).toContain('Ben');
  });

  it('/leaderboard all lists every player and every suggestion, past the 25 shown in the channel', async () => {
    const posts = Array.from({ length: 40 }, (_, i) => ({ id: id(i), author: String(200000 + i), thumbs: ['bot'] }));
    const s = setup({ posts: [...posts, { id: id(50), author: ANA, thumbs: ['bot'] }, { id: id(51), author: ANA, thumbs: [] }] });
    await s.type('credit extra', { player: ANA, number: '2' });
    s.mod.sent.length = 0;
    await s.type('leaderboard all');
    const text = s.mod.sent.map((m) => m.content).join('\n');
    for (const p of posts) expect(text).toContain(p.id);
    expect(text).toMatch(/Ana.*: 3\*\*\n- Idea 0 `150000000000000050`\n- 2 added by hand/);
    expect(text).not.toContain(id(51));
    expect(s.mod.sent.every((m) => m.content.length <= 2000)).toBe(true);
  });

  it('puts ties on one line, with a medal only when they all fit on the podium', () => {
    const view = (...counts: number[]) => {
      const list = counts.map((approved, i) => ({ userId: String(i), approved }));
      return leaderboardView(list, new Map(list.map((x) => [x.userId, `P${x.userId}`])), 25, 0);
    };
    // The owner's first real leaderboard: four people tied on 1 all got a third place medal.
    expect(view(29, 4, 1, 1, 1, 1)).toMatch(/🥇 \*\*P0\*\*: 29\n🥈 \*\*P1\*\*: 4\n\*\*P2\*\*, \*\*P3\*\*, \*\*P4\*\*, \*\*P5\*\*: 1 each\n/);
    expect(view(29, 4, 1, 1, 1, 1)).not.toContain('🥉');
    expect(view(5, 5, 3, 2)).toMatch(/🥇 \*\*P0\*\*, \*\*P1\*\*: 5 each\n🥉 \*\*P2\*\*: 3\n\*\*P3\*\*: 2\n/);
  });

  it('fits one Discord message', () => {
    const many = Array.from({ length: 99 }, (_, i) => ({ userId: String(i), approved: 100 - i }));
    expect(leaderboardView(many, new Map(many.map((x) => [x.userId, '_'.repeat(32)])), 99, 0).length).toBeLessThanOrEqual(2000);
  });
});
