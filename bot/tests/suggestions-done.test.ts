/** Finished suggestions: the bot's own 👍, and `!clear-suggestions` (owner, 2026-12-24). */
import { Collection, PermissionFlagsBits } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { replyMessage } from '../../tools/discord-suggestion-replies';
import { loadConfig } from '../src/config';
import { Bot } from '../src/discord';
import { HELP } from '../src/mod';
import { Store } from '../src/store';
import { CLEAR, MAX_LISTED, clearView, isDoneReply, newClearList, setTicks } from '../src/suggestions-done';
import { discordForum } from '../src/suggestions-discord';

const cfg = loadConfig();
/** What the workflow really posts when a pull request with this suggestion is merged. */
const DONE = replyMessage({ threadId: '1', link: '', text: 'You can now change it.' }, { number: 3, title: '', body: null, merged_at: '2026-12-24T23:08:00Z' }, 'https://x.test/')!;

/** A forum post on a pretend Discord. Reactions only work while it isn't archived, as on the real one. */
function fakePost(id: string, o: { done?: string; botThumb?: boolean; ownerThumb?: boolean; archived?: boolean } = {}) {
  const reactions = new Collection<string, { emoji: { name: string }; me: boolean; count: number; users: { fetch: () => Promise<Collection<string, unknown>> } }>();
  const thumb = (me: boolean) => reactions.set('👍', { emoji: { name: '👍' }, me: me || (reactions.get('👍')?.me ?? false), count: 1, users: { fetch: async () => new Collection([[me ? 'bot' : 'owner', {}]]) } });
  if (o.ownerThumb) thumb(false);
  if (o.botThumb) thumb(true);
  const base = { author: { id: '5', username: 'tocorn', displayName: 'Tocorn', bot: false }, member: null, system: false, webhookId: null as string | null, reference: null, messageSnapshots: new Collection(), attachments: new Collection(), embeds: [] };
  const t = {
    id, name: `Idea ${id}`, guildId: 'g', parentId: 'forum', createdTimestamp: Number(id), appliedTags: [], archived: o.archived ?? false, deleted: false, reacted: 0, reactions, messageList: [] as object[],
    setArchived: async (v: boolean) => void (t.archived = v),
    delete: async () => void (t.deleted = true),
    messages: { fetch: async (q: { message?: string }) => (q.message ? first : new Collection([...t.messageList].reverse().map((m) => [(m as { id: string }).id, m]))) },
    say: (mid: string, content: string, webhookId: string | null) => {
      const m = { ...base, id: mid, channelId: id, channel: t, content, cleanContent: content, webhookId, author: { ...base.author, bot: !!webhookId }, createdTimestamp: Number(mid), reactions: { cache: new Collection() } };
      t.messageList.push(m);
      return m;
    },
  };
  const first = {
    ...base, id, content: 'please', cleanContent: 'please', createdTimestamp: Number(id), reactions: { cache: reactions },
    react: async () => {
      if (t.archived) throw new Error('Thread is archived');
      t.reacted++;
      thumb(true);
    },
  };
  t.messageList.push(first);
  if (o.done) t.say(o.done, DONE, 'hook');
  return t;
}

function setup(posts: ReturnType<typeof fakePost>[], store = new Store(), missing: bigint[] = []) {
  const col = (l: typeof posts) => new Collection(l.filter((p) => !p.deleted).map((p) => [p.id, p]));
  const forumChannel = {
    id: 'forum', availableTags: [], guild: { fetchAuditLogs: async () => ({ entries: new Collection() }) }, permissionsFor: () => ({ has: (b: bigint) => !missing.includes(b) }),
    threads: { fetchActive: async () => ({ threads: col(posts.filter((p) => !p.archived)) }), fetchArchived: async () => ({ threads: col(posts.filter((p) => p.archived)), hasMore: false }) },
  };
  type Sent = { id: string; content: string; components?: { components: { options?: { value: string; default: boolean }[]; label?: string }[] }[]; files?: { attachment: Buffer }[]; edit: (x: { content: string }) => Promise<void> };
  const sent: Sent[] = [];
  const mod = { id: 'mod', send: async (m: { content: string }) => {
    const s = { ...m, id: `s${sent.length}`, edit: async (x: { content: string }) => void Object.assign(s, x) } as Sent;
    sent.push(s);
    return s;
  } };
  const client = { user: { id: 'bot' }, channels: { fetch: async (id: string) => (id === 'forum' ? forumChannel : id === 'mod' ? mod : (posts.find((p) => p.id === id && !p.deleted) ?? null)) } };
  const forum = discordForum(client as never, 'forum', '👍', store);
  const bot = new Bot({ cfg, store, client, modChannelId: 'mod', listingChannelId: 'list', log: () => {}, suggestionsForum: forum, fetchBytes: async () => new Uint8Array([1]) } as never);
  const type = (content: string, channelId = 'mod') => bot.onMessage({ author: { id: 'owner', bot: false, username: 'owner' }, webhookId: null, channelId, channel: mod, content, attachments: new Map() } as never);
  /** Presses a button or closes a menu under a message the bot sent. */
  const press = async (message: Sent, customId: string, values?: string[], user = 'owner') => {
    const said: string[] = [];
    await bot.onClear({ customId, channelId: 'mod', message, user: { id: user }, isStringSelectMenu: () => !!values, values, update: async (x: object) => void Object.assign(message, x), reply: async (x: { content: string }) => void said.push(x.content) } as never);
    return said;
  };
  return { bot, forum, store, sent, type, press };
}

describe('marking finished suggestions', () => {
  it('knows the "Done!" reply the workflow posts, and only from a webhook', () => {
    expect(isDoneReply({ webhookId: 'hook', content: DONE })).toBe(true);
    expect(isDoneReply({ webhookId: null, content: DONE })).toBe(false);
    expect(isDoneReply({ webhookId: 'hook', content: 'Not done yet' })).toBe(false);
  });

  it('reacts 👍 to the post as soon as the reply comes in', async () => {
    const p = fakePost('1');
    const { bot } = setup([p]);
    await bot.onMessage(p.say('9', 'I think this is done', null) as never);
    expect(p.reacted).toBe(0);
    await bot.onMessage(p.say('10', DONE, 'hook') as never);
    expect(p.reacted).toBe(1);
    expect(p.reactions.get('👍')!.me).toBe(true);
  });

  it('ignores the same words in another channel', async () => {
    const p = fakePost('1');
    p.parentId = 'elsewhere';
    const { bot } = setup([p]);
    await bot.onMessage(p.say('10', DONE, 'hook') as never);
    expect(p.reacted).toBe(0);
  });

  it('catches up on older replies at the start, archived posts included, and says how many', async () => {
    const posts = [fakePost('1', { done: '10' }), fakePost('2', { done: '20', archived: true, ownerThumb: true }), fakePost('3'), fakePost('4', { ownerThumb: true })];
    const { bot, sent } = setup(posts);
    await bot.catchUpSuggestions();
    expect(posts.map((p) => p.reacted)).toEqual([1, 1, 0, 0]);
    expect(posts[1]!.archived).toBe(true); // put back as it was
    expect(sent.map((s) => s.content)).toEqual(['👍 Marked 2 finished suggestions in the forum.']);
    await bot.catchUpSuggestions();
    expect(posts.map((p) => p.reacted)).toEqual([1, 1, 0, 0]);
    expect(sent).toHaveLength(1);
  });

  it('leaves a 👍 off when the owner took it away, until the suggestion ships again', async () => {
    const p = fakePost('1', { done: '10' });
    const { forum } = setup([p]);
    await forum.catchUp();
    p.reactions.clear();
    expect(await forum.catchUp()).toEqual({ marked: 0, failed: [] });
    p.say('11', DONE, 'hook');
    expect((await forum.catchUp()).marked).toBe(1);
  });

  it('says at the start which forum permission is missing', async () => {
    const { bot, sent } = setup([], new Store(), [PermissionFlagsBits.AddReactions]);
    await bot.announceStart();
    expect(sent[0]!.content).toMatch(/can't mark or clear finished suggestions .*<#forum>: \*\*Add Reactions\*\*/);
  });

  it('!suggestions marks what shipped first, then leaves it out of the file', async () => {
    const { sent, type } = setup([fakePost('1', { done: '10' }), fakePost('2')]);
    await type('!suggestions');
    expect(sent.at(-1)!.content).toMatch(/1 post, 1 message .*I left out 1 finished post\./);
    const file = sent.at(-1)!.files![0]!.attachment.toString('utf8');
    expect(file).toContain('Idea 2');
    expect(file).not.toContain('Idea 1');
  });
});

describe('!clear-suggestions', () => {
  const posts = () => [fakePost('1', { botThumb: true }), fakePost('2', { botThumb: true, archived: true }), fakePost('3', { ownerThumb: true }), fakePost('4', { done: '40' }), fakePost('5')];

  it("lists only posts with the bot's 👍, all ticked, and deletes nothing yet", async () => {
    const all = posts();
    const { sent, type } = setup(all);
    await type('!clear-suggestions');
    const list = sent.at(-1)!;
    expect(list.content).toMatch(/3 of 3 ticked to delete/);
    expect(list.components![0]!.components[0]!.options!.map((o) => [o.value, o.default])).toEqual([['1', true], ['2', true], ['4', true]]);
    expect(list.components!.at(-1)!.components.map((b) => b.label)).toEqual(['Delete 3 posts', 'Cancel']);
    expect(all.some((p) => p.deleted)).toBe(false);
    expect(HELP).toContain('`!clear-suggestions`');
  });

  it('deletes the ticked ones only', async () => {
    const all = posts();
    const { sent, type, press } = setup(all);
    await type('!clear-suggestions');
    const list = sent.at(-1)!;
    await press(list, CLEAR.menu(0), ['1', '4']);
    expect(list.content).toMatch(/2 of 3 ticked[\s\S]*Keeping: Idea 2/);
    expect(all.some((p) => p.deleted)).toBe(false);
    await press(list, CLEAR.delete);
    expect(all.filter((p) => p.deleted).map((p) => p.id)).toEqual(['1', '4']);
    expect(list.content).toBe('🗑️ Deleted 2 posts.');
    // The same list can't be used twice.
    await press(list, CLEAR.delete);
    expect(list.content).toMatch(/out of date and nothing was deleted/);
  });

  it('keeps a post whose 👍 was taken off after the list was shown', async () => {
    const all = posts();
    const { sent, type, press } = setup(all);
    await type('!clear-suggestions');
    all[0]!.reactions.clear();
    await press(sent.at(-1)!, CLEAR.delete);
    expect(all.map((p) => p.deleted)).toEqual([false, true, false, true, false]);
    expect(sent.at(-1)!.content).toMatch(/Deleted 2 posts\.\nNot deleted \(1\):\n- Idea 1: kept/);
  });

  it('Cancel, another person, or a restart deletes nothing', async () => {
    const all = posts();
    const store = new Store();
    const { sent, type, press } = setup(all, store);
    await type('!clear-suggestions');
    expect(await press(sent.at(-1)!, CLEAR.delete, undefined, 'someone')).toEqual([expect.stringMatching(/Only the person who typed/)]);
    await setup(all, store).press(sent.at(-1)!, CLEAR.delete);
    await type('!clear-suggestions');
    await press(sent.at(-1)!, CLEAR.cancel);
    expect(sent.at(-1)!.content).toBe('Cancelled, nothing was deleted.');
    expect(all.some((p) => p.deleted)).toBe(false);
  });

  it('works only in #mod-channel, and says so when nothing is finished', async () => {
    const { sent, type } = setup([fakePost('3', { ownerThumb: true })]);
    await type('!clear-suggestions', 'elsewhere');
    expect(sent).toEqual([]);
    await type('!clear-suggestions');
    expect(sent.at(-1)!.content).toMatch(/No finished suggestions/);
  });

  it("fits Discord's limits with more posts than one message can list", () => {
    const l = newClearList('owner', Array.from({ length: MAX_LISTED + 7 }, (_, i) => ({ id: String(i), title: 'x'.repeat(150), url: '' })));
    setTicks(l, 1, []);
    const v = clearView(l);
    expect(v.components).toHaveLength(5);
    for (const row of v.components.slice(0, 4)) expect((row.components[0] as { options: { label: string }[] }).options.every((o) => o.label.length <= 100)).toBe(true);
    expect(v.content.length).toBeLessThanOrEqual(2000);
    expect(v.content).toMatch(/75 of 100 ticked[\s\S]*7 posts more didn't fit/);
  });
});
