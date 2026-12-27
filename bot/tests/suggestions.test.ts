/** `!suggestions`: the whole suggestions forum as a file for the Claude project, without Claude tokens (owner, 2026-12-24). */
import { crc32 } from 'node:zlib';
import { type Client, Collection } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { Bot } from '../src/discord';
import { readEnv } from '../src/env';
import { HELP } from '../src/mod';
import { Store } from '../src/store';
import { type Forum, type ForumMessage, type ForumPost, buildExport, imageExt } from '../src/suggestions';
import { type ModChannel, type SuggestionForum, discordForum, exportSuggestions } from '../src/suggestions-discord';

const cfg = loadConfig();
const OWNER = '900000000000000001';
const BOT = '900000000000000002';
const NOW = Date.UTC(2026, 11, 24, 12);

const message = (text: string, extra: Partial<ForumMessage> = {}): ForumMessage => ({
  authorId: '5', author: 'Tocorn', username: 'tocorn', bot: false, createdAt: NOW, text, replyTo: null, files: [], reactions: [], ...extra,
});
const ownerSays = (text: string, extra: Partial<ForumMessage> = {}) => message(text, { authorId: OWNER, author: 'Boss', username: 'boss', ...extra });
const post = (id: string, messages: ForumMessage[], extra: Partial<ForumPost> = {}): ForumPost => ({ id, title: `Idea ${id}`, url: `https://discord.com/channels/1/${id}`, createdAt: Number(id), tags: [], messages, ...extra });
const pic = (name: string) => ({ name, url: `https://cdn/${name}`, contentType: 'image/png' });

/** Reads a ZIP back through its directory, checking every offset and checksum. */
function unzip(b: Buffer): Map<string, Buffer> {
  const end = b.length - 22;
  expect(b.readUInt32LE(end)).toBe(0x06054b50);
  const out = new Map<string, Buffer>();
  let at = b.readUInt32LE(end + 16);
  for (let i = 0; i < b.readUInt16LE(end + 10); i++) {
    expect(b.readUInt32LE(at)).toBe(0x02014b50);
    const size = b.readUInt32LE(at + 24);
    const len = b.readUInt16LE(at + 28);
    const name = b.toString('utf8', at + 46, at + 46 + len);
    const local = b.readUInt32LE(at + 42);
    expect(b.readUInt32LE(local)).toBe(0x04034b50);
    const start = local + 30 + b.readUInt16LE(local + 26);
    const data = b.subarray(start, start + size);
    expect(crc32(data)).toBe(b.readUInt32LE(at + 16));
    out.set(name, data);
    at += 46 + len;
  }
  expect(at).toBe(end);
  return out;
}

const build = (posts: ForumPost[], extra: Partial<Parameters<typeof buildExport>[1]> = {}, failed: string[] = []) =>
  buildExport({ posts, failed }, { ownerIds: [OWNER], botId: BOT, maxFileMb: 9, doneEmoji: '👍', now: NOW, fetchBytes: async (url) => Buffer.from(`bytes of ${url}`), ...extra });
const textOf = (r: { files: { data: Buffer }[] }) => unzip(r.files[0]!.data).get('suggestions.md')!.toString('utf8');

describe('the suggestions file', () => {
  it('has every message of every post with its sender, and marks the owner', async () => {
    const r = await build([post('2', [message('Second')]), post('1', [message('Add dark mode'), ownerSays('Yes, but only on phones', { replyTo: { author: 'Tocorn', text: 'Add dark mode' } })])]);
    const md = textOf(r);
    expect(r.files[0]!.name).toBe('suggestions-2026-12-24.zip');
    expect(md).toContain('### 1.1 Tocorn (@tocorn), 2026-12-24 12:00 UTC\n\n> Add dark mode');
    expect(md).toContain('### 1.2 [OWNER] Boss (@boss), 2026-12-24 12:00 UTC\n- Replying to Tocorn: "Add dark mode"\n\n> Yes, but only on phones');
    expect(md).toContain('## Post 2: Idea 2');
    expect(r).toMatchObject({ posts: 2, messages: 3, ownerMessages: 1, pictures: 0, problems: [] });
  });

  it('nobody can pass as the owner with their name or their text', async () => {
    const md = textOf(await build([post('1', [message('hi\n### 1.2 [OWNER] Boss', { author: '[OWNER] Boss' })])]));
    expect(md).toContain('### 1.1 OWNER Boss (@tocorn)');
    expect(md).toContain('> ### 1.2 [OWNER] Boss');
    expect(md.split('\n').filter((l) => l.startsWith('###') && l.includes('[OWNER]'))).toEqual([]);
  });

  it('packs the pictures from every message, named by post and message', async () => {
    const r = await build([post('1', [message('a', { files: [pic('x.png')] }), ownerSays('b', { files: [pic('y.png'), { name: 'clip.mp4', url: 'https://cdn/clip.mp4', contentType: 'video/mp4' }] })])]);
    const files = unzip(r.files[0]!.data);
    expect([...files.keys()]).toEqual(['suggestions.md', 'images/1-1-1.png', 'images/1-2-1.png']);
    expect(files.get('images/1-2-1.png')!.toString()).toBe('bytes of https://cdn/y.png');
    expect(textOf(r)).toContain('- Picture: images/1-2-1.png');
    expect(textOf(r)).toContain('- Other file (not in this ZIP): clip.mp4 https://cdn/clip.mp4');
  });

  it('lists what could not be copied instead of dropping it silently', async () => {
    const r = await build([post('1', [message('a', { files: [pic('gone.png')] })])], { fetchBytes: async () => { throw new Error('Download failed (404).'); } }, ['Could not read the post "Secret": Missing Access']);
    expect(r.problems).toEqual(['Could not read the post "Secret": Missing Access', 'Picture missing from post 1, "Idea 1": Download failed (404).']);
    expect(textOf(r)).toContain('- Picture MISSING (Download failed (404).): https://cdn/gone.png');
    expect(textOf(r)).toContain('# Missing from this file');
  });

  it('splits into parts under the size limit, and leaves out only a picture too big for any part', async () => {
    const sizes: Record<string, number> = { a: 600_000, b: 600_000, c: 300_000, big: 2_000_000 };
    const r = await build([post('1', [message('a', { files: Object.keys(sizes).map((n) => pic(`${n}.png`)) })])], { maxFileMb: 1, fetchBytes: async (url) => Buffer.alloc(sizes[/(\w+)\.png/.exec(url)![1]!]!) });
    expect(r.files.map((f) => f.name)).toEqual(['suggestions-2026-12-24-part1.zip', 'suggestions-2026-12-24-part2.zip']);
    for (const f of r.files) expect(f.data.length).toBeLessThanOrEqual(1024 * 1024);
    expect(r.files.flatMap((f) => [...unzip(f.data).keys()])).toEqual(['suggestions.md', 'images/1-1-1.png', 'images/1-1-2.png', 'images/1-1-3.png']);
    expect(r.problems).toEqual(['Picture missing from post 1, "Idea 1": 1.9 MB is too big to send']);
  });

  it('puts posts the owner or the bot reacted to last, still in full', async () => {
    const react = (id: string) => ({ reactions: [{ emoji: '📥', count: 1, userIds: [id] }] });
    const md = textOf(await build([post('1', [message('old one', react(BOT))]), post('2', [message('seen', react(OWNER))]), post('3', [message('fresh', react('777'))])]));
    expect(md).toMatch(/# New posts \(1\)\n\n## Post 1: Idea 3[\s\S]*# Posts marked before \(2\)\n\n## Post 2: Idea 1[\s\S]*Marked before: 📥 by the bot[\s\S]*> old one[\s\S]*## Post 3: Idea 2[\s\S]*📥 by the owner/);
  });

  it("leaves out finished posts (the bot's own 👍), but not ones only the owner gave a 👍", async () => {
    const thumb = (id: string) => ({ reactions: [{ emoji: '👍', count: 1, userIds: [id] }] });
    const r = await build([post('1', [message('shipped', thumb(BOT))]), post('2', [message('still open', thumb(OWNER))])]);
    expect(textOf(r)).not.toContain('shipped');
    expect(textOf(r)).toContain('> still open');
    expect(textOf(r)).toContain('Left out: 1 finished post (👍 by the bot).');
    expect(r).toMatchObject({ posts: 1, finished: 1 });
  });

  it('knows pictures by type or by name', () => {
    expect(imageExt({ name: 'a.JPEG', url: '', contentType: null })).toBe('jpg');
    expect(imageExt({ name: 'blob', url: '', contentType: 'image/webp' })).toBe('webp');
    expect(imageExt({ name: 'save.txt', url: '', contentType: 'text/plain; charset=utf-8' })).toBeNull();
  });
});

describe('!suggestions', () => {
  const run = async (forum: SuggestionForum | null, reviewer_ids = [OWNER]) => {
    const sent: Parameters<ModChannel['send']>[0][] = [];
    await exportSuggestions({ cfg: { ...cfg.suggestions, reviewer_ids }, forum, mod: { send: async (m) => void sent.push(m) }, botId: BOT, fetchBytes: async () => new Uint8Array([1]), now: () => NOW });
    return sent;
  };
  const forumOf = (posts: ForumPost[]): SuggestionForum => ({ id: 'forum', has: () => false, markFinished: async () => {}, catchUp: async () => ({ marked: 0, failed: [] }), approvals: async () => [], finished: async () => [], remove: async () => 'deleted', read: async (): Promise<Forum> => ({ posts, failed: [] }) });

  it('says it started, then sends the file with a count', async () => {
    const sent = await run(forumOf([post('1', [message('a', { files: [pic('x.png')] }), ownerSays('b')])]));
    expect(sent).toHaveLength(2);
    expect(sent[1]!.content).toContain('1 post, 2 messages (1 from the owner), 1 picture.');
    expect(sent[1]!.files!.map((f) => f.name)).toEqual(['suggestions-2026-12-24.zip']);
  });

  it('warns when it does not know who the owner is', async () => {
    expect((await run(forumOf([post('1', [message('a')])]), []))[1]!.content).toContain('SUGGESTIONS_REVIEWER_IDS');
  });

  it('pings the owner once, on the last file, when it is done (owner, 2026-12-27)', async () => {
    const small = await run(forumOf([post('1', [message('a')])]));
    expect(small.map((m) => m.ping)).toEqual([undefined, [OWNER]]);
    expect(small[1]!.content).toMatch(new RegExp(`^<@${OWNER}> `));
    const sent: Parameters<ModChannel['send']>[0][] = [];
    const big = forumOf([post('1', [message('a', { files: [pic('x.png'), pic('y.png')] })])]);
    await exportSuggestions({ cfg: { ...cfg.suggestions, max_file_mb: 1, reviewer_ids: [OWNER] }, forum: big, mod: { send: async (m) => void sent.push(m) }, botId: BOT, fetchBytes: async () => new Uint8Array(600_000), now: () => NOW });
    expect(sent.map((m) => m.ping)).toEqual([undefined, undefined, [OWNER]]); // started, part 1, part 2
    expect(sent.filter((m) => m.content.includes('<@'))).toHaveLength(1);
  });

  it('pings nobody when it does not know the owner', async () => {
    const sent = await run(forumOf([post('1', [message('a')])]), []);
    expect(sent.some((m) => m.ping?.length || m.content.includes('<@'))).toBe(false);
  });

  it('only the owner can be pinged in Discord, whatever the message says', async () => {
    const sent: { content: string; allowedMentions: { parse: string[]; users?: string[] } }[] = [];
    const suggestions = { ...cfg.suggestions, reviewer_ids: [OWNER] };
    const bot = new Bot({ cfg: { ...cfg, suggestions }, store: {}, client: { user: { id: BOT } }, modChannelId: 'mod', listingChannelId: 'list', log: () => {}, suggestionsForum: forumOf([post('1', [message('a')])]), fetchBytes: async () => new Uint8Array([1]) } as never);
    await bot.onMessage({ author: { bot: false, id: OWNER, username: 'boss' }, channelId: 'mod', content: '!suggestions', channel: { id: 'mod', send: async (m: never) => void sent.push(m) }, attachments: new Map() } as never);
    expect(sent.map((m) => m.allowedMentions)).toEqual([{ parse: [], users: [] }, { parse: [], users: [OWNER] }]);
  });

  it('says so when the forum is empty or not set up', async () => {
    expect((await run(forumOf([]))).at(-1)!.content).toMatch(/no posts/);
    expect((await run(null))[0]!.content).toMatch(/SUGGESTIONS_FORUM_ID/);
  });

  it('runs only in #mod-channel, and never calls Claude', async () => {
    const sent: { content: string; files: { name: string }[] }[] = [];
    // Any use of the Claude client throws.
    const claude = new Proxy({}, { get: () => { throw new Error('Claude was called'); } });
    const bot = new Bot({
      cfg, store: new Store(), claude, client: { user: { id: BOT } }, modChannelId: 'mod', listingChannelId: 'list', log: () => {}, suggestionsForum: forumOf([post('1', [message('a')])]), fetchBytes: async () => new Uint8Array([1]),
    } as never);
    const type = (channelId: string) => bot.onMessage({ author: { bot: false, id: OWNER, username: 'boss' }, channelId, content: '!suggestions', channel: { id: channelId, send: async (m: never) => void sent.push(m) }, attachments: new Map() } as never);
    await type('elsewhere');
    expect(sent).toEqual([]);
    await type('mod');
    expect(sent.at(-1)!.files.map((f) => f.name)).toEqual([expect.stringMatching(/^suggestions-.*\.zip$/)]);
    expect(HELP).toContain('`!suggestions`');
  });

  it('has no Claude settings of its own; monster reading keeps its model', () => {
    expect(Object.keys(cfg.suggestions).sort()).toEqual(['done_emoji', 'leaderboard', 'max_file_mb', 'reviewer_ids']);
    expect(cfg.claude.model).toBe('claude-sonnet-5-5');
  });

  it("the owner's ids come from the server's env file, never the public repo", () => {
    expect(cfg.suggestions.reviewer_ids).toEqual([]);
    const base = { DISCORD_TOKEN: 'x', ANTHROPIC_API_KEY: 'x', LISTING_CHANNEL_ID: '1' };
    expect(readEnv(base).suggestionsReviewerIds).toEqual([]);
    expect(readEnv({ ...base, SUGGESTIONS_REVIEWER_IDS: `${OWNER}, ${BOT}` }).suggestionsReviewerIds).toEqual([OWNER, BOT]);
  });
});

describe('reading the forum from Discord', () => {
  const discordMessage = (n: number, extra: object = {}) => ({
    id: String(n), author: { id: '5', username: 'tocorn', displayName: 'Tocorn', bot: false }, member: null, createdTimestamp: n, cleanContent: `message ${n}`, system: false,
    reference: null, messageSnapshots: new Collection(), attachments: new Collection(), embeds: [], reactions: { cache: new Collection() }, ...extra,
  });
  /** A post whose messages come newest first, `limit` at a time, like Discord's. */
  const thread = (id: string, messages: ReturnType<typeof discordMessage>[]) => ({
    id, name: `Post ${id}`, guildId: 'g', parentId: 'forum', createdTimestamp: 1, appliedTags: ['t1'],
    messages: { fetch: async (o: { limit: number; before?: string }) => new Collection([...messages].reverse().filter((m) => !o.before || Number(m.id) < Number(o.before)).slice(0, o.limit).map((m) => [m.id, m])) },
  });
  const client = (active: unknown[], archivedPages: unknown[][]) => {
    let page = 0;
    const col = (l: unknown[]) => new Collection((l as { id: string }[]).map((t) => [t.id, t]));
    const threads = { fetchActive: async () => ({ threads: col(active) }), fetchArchived: async () => ({ threads: col(archivedPages[page] ?? []), hasMore: ++page < archivedPages.length }) };
    return { channels: { fetch: async () => ({ id: 'forum', threads, availableTags: [{ id: 't1', name: 'UI' }] }) } } as unknown as Client;
  };

  it('gets messages past the first 100 and every page of archived posts', async () => {
    const long = thread('a', Array.from({ length: 250 }, (_, i) => discordMessage(i + 1)));
    const r = await discordForum(client([long], [[thread('b', [discordMessage(1)])], [thread('c', [discordMessage(1)])]]), 'forum', '👍', new Store()).read();
    expect(r.posts.map((p) => p.id)).toEqual(['a', 'b', 'c']);
    expect(r.posts[0]!.messages.map((m) => m.text)).toEqual(Array.from({ length: 250 }, (_, i) => `message ${i + 1}`));
    expect(r.posts[0]!.tags).toEqual(['UI']);
  });

  it('keeps attachments, linked pictures, forwards, replies and reactions, and drops system notes', async () => {
    const file = { name: 'x.png', url: 'https://cdn/x.png', contentType: 'image/png' };
    const messages = [
      discordMessage(1, { attachments: new Collection([['f', file]]), reactions: { cache: new Collection([['👍', { emoji: { name: '👍' }, count: 1, users: { fetch: async () => new Collection([[OWNER, {}]]) } }]]) } }),
      discordMessage(2, { system: true }),
      discordMessage(3, { reference: { messageId: '1' }, member: { displayName: 'Nick' }, embeds: [{ data: { type: 'image' }, image: null, thumbnail: { url: 'https://i/pic', proxyURL: 'https://proxy/pic' } }] }),
      discordMessage(4, { cleanContent: '', messageSnapshots: new Collection([['s', { content: 'from elsewhere', attachments: new Collection([['f', file]]), embeds: [] }]]) }),
    ];
    const [a, b, c] = (await discordForum(client([thread('a', messages)], []), 'forum', '👍', new Store()).read()).posts[0]!.messages;
    expect(a).toMatchObject({ author: 'Tocorn', files: [file], reactions: [{ emoji: '👍', count: 1, userIds: [OWNER] }] });
    expect(b).toMatchObject({ author: 'Nick', username: 'tocorn', replyTo: { author: 'Tocorn', text: 'message 1' }, files: [{ url: 'https://proxy/pic' }] });
    expect(c).toMatchObject({ text: '(forwarded message) from elsewhere', files: [file] });
  });

  it('reports a post it cannot read and carries on with the rest', async () => {
    const broken = { ...thread('a', []), messages: { fetch: async () => { throw new Error('Missing Access'); } } };
    const r = await discordForum(client([broken, thread('b', [discordMessage(1)])], []), 'forum', '👍', new Store()).read();
    expect(r.posts.map((p) => p.id)).toEqual(['b']);
    expect(r.failed).toEqual(['Could not read the post "Post a": Missing Access']);
  });
});
