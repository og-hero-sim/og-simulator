/**
 * `/suggestions`: the Discord side (reading the forum, sending the file to #mod-channel). What goes in the file is in
 * suggestions.ts. Also marks finished posts with the bot's 👍 and deletes them on `/clear-suggestions` (suggestions-done.ts).
 */
import type { Client, ForumChannel, Message, MessageSnapshot, ThreadChannel } from 'discord.js';
import type { LivePost } from './leaderboard';
import { suggestedBy } from './suggested-by';
import { type FinishedPost, isDoneReply } from './suggestions-done';
import { type Forum, type ForumFile, type ForumMessage, type ForumPost, type SuggestionsConfig, buildExport, exportMessage } from './suggestions';
import { errorText } from './words';

/** The suggestions forum, as the bot needs it. */
export interface SuggestionForum {
  id: string;
  /** Every post (open and archived) with all its messages. */
  read(): Promise<Forum>;
  /** Is this channel a post in the forum? */
  has(channel: { parentId?: string | null }): boolean;
  /** Puts the bot's 👍 on the post a "Done!" reply is in. */
  markFinished(reply: Message): Promise<void>;
  /** Marks every post with a "Done!" reply that isn't marked yet (older ones, and any sent while the bot was off). */
  catchUp(): Promise<{ marked: number; failed: string[] }>;
  /** Posts with the bot's 👍, oldest first. */
  finished(): Promise<FinishedPost[]>;
  /** Every post with its author, and whether it has the bot's 👍 or one from these people (the leaderboard). */
  approvals(thumbsFrom: readonly string[]): Promise<LivePost[]>;
  /** Deletes a post, unless the bot's 👍 is gone from it. */
  remove(id: string): Promise<'deleted' | 'not finished'>;
}

/** Remembers which "Done!" replies were handled, so a 👍 the owner takes off again stays off. */
interface DoneMemory {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

/** #mod-channel: send a message, with files. */
export interface ModChannel {
  /** `ping`: the only user ids this message may notify. */
  send(msg: { content: string; files?: { name: string; data: Buffer }[]; ping?: string[] }): Promise<unknown>;
}

export interface SuggestionDeps {
  cfg: SuggestionsConfig;
  forum: SuggestionForum | null;
  mod: ModChannel;
  /** The bot's own user id (its old reactions mark posts handled before). */
  botId: string;
  fetchBytes: (url: string) => Promise<Uint8Array>;
  now?: () => number;
}

/** `/suggestions`: copies the forum into ZIP files and sends them. The last one pings the owner (2026-12-27): it's done. */
export async function exportSuggestions(d: SuggestionDeps): Promise<void> {
  if (!d.forum) return void (await d.mod.send({ content: "The suggestions forum isn't set up yet (SUGGESTIONS_FORUM_ID in /etc/og-bot/env)." }));
  await d.mod.send({ content: '⏳ Copying every post and picture from the suggestions forum. This can take a few minutes.' });
  const { failed } = await d.forum.catchUp();
  const forum = await d.forum.read();
  forum.failed.push(...failed);
  if (!forum.posts.length && !forum.failed.length) return void (await d.mod.send({ content: 'The suggestions forum has no posts.' }));
  const r = await buildExport(forum, { ownerIds: d.cfg.reviewer_ids, botId: d.botId, maxFileMb: d.cfg.max_file_mb, doneEmoji: d.cfg.done_emoji, now: d.now?.() ?? Date.now(), fetchBytes: d.fetchBytes });
  // One file per message: Discord's size limit can count for the whole message.
  for (const [i, f] of r.files.entries()) {
    const text = i === 0 ? exportMessage(r, d.cfg.reviewer_ids.length > 0) : `Part ${i + 1} of ${r.files.length}`;
    const ping = i === r.files.length - 1 ? d.cfg.reviewer_ids : [];
    await d.mod.send({ content: [...ping.map((id) => `<@${id}>`), text].join(' ').slice(0, 2000), files: [f], ...(ping.length ? { ping } : {}) });
  }
}

// ------------------------------------------------------------------ discord.js

/** Attachments, plus pictures shown from a pasted link. */
function filesOf(m: Message | MessageSnapshot): ForumFile[] {
  const out: ForumFile[] = [...m.attachments.values()].map((a) => ({ name: a.name, url: a.url, contentType: a.contentType }));
  for (const e of m.embeds) {
    const pic = e.image ?? (e.data.type === 'image' ? e.thumbnail : null);
    if (pic) out.push({ name: 'linked picture', url: pic.proxyURL ?? pic.url, contentType: 'image/png' });
  }
  return out;
}

async function toMessage(m: Message, all: ReadonlyMap<string, Message>): Promise<ForumMessage> {
  const nameOf = (x: Message) => x.member?.displayName ?? x.author.displayName ?? x.author.username;
  const target = m.reference?.messageId ? all.get(m.reference.messageId) : undefined;
  const forwarded = [...m.messageSnapshots.values()];
  const reactions: ForumMessage['reactions'] = [];
  for (const r of m.reactions.cache.values()) {
    const userIds = [...(await r.users.fetch()).keys()];
    reactions.push({ emoji: r.emoji.name ?? '?', count: Math.max(r.count ?? 0, userIds.length), userIds });
  }
  return {
    authorId: m.author.id,
    author: nameOf(m),
    username: m.author.username,
    bot: m.author.bot,
    createdAt: m.createdTimestamp,
    text: [m.cleanContent, ...forwarded.map((f) => `(forwarded message) ${f.content ?? ''}`)].filter((t) => t.trim()).join('\n'),
    replyTo: target ? { author: nameOf(target), text: target.cleanContent } : null,
    files: [m, ...forwarded].flatMap(filesOf),
    reactions,
  };
}

/** Every message of a post, oldest first (Discord gives 100 at a time, newest first). */
export async function fetchAll(t: ThreadChannel): Promise<Message[]> {
  const found = new Map<string, Message>();
  let before: string | undefined;
  for (;;) {
    const page = await t.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    for (const m of page.values()) found.set(m.id, m);
    if (page.size < 100) break;
    before = page.last()!.id;
  }
  // "X changed the post's title" and the like are not messages anyone wrote.
  return [...found.values()].filter((m) => !m.system).sort((a, b) => a.createdTimestamp - b.createdTimestamp);
}

async function allMessages(t: ThreadChannel): Promise<ForumMessage[]> {
  const written = await fetchAll(t);
  const found = new Map(written.map((m) => [m.id, m]));
  const out: ForumMessage[] = [];
  for (const m of written) out.push(await toMessage(m, found));
  return out;
}

/** Every post of a forum, open and archived. */
export async function allThreads(ch: ForumChannel): Promise<Map<string, ThreadChannel>> {
  const threads = new Map<string, ThreadChannel>();
  for (const t of (await ch.threads.fetchActive()).threads.values()) if (t.parentId === ch.id) threads.set(t.id, t);
  let before: ThreadChannel | undefined;
  for (;;) {
    const r = await ch.threads.fetchArchived({ limit: 100, ...(before ? { before } : {}) });
    for (const t of r.threads.values()) threads.set(t.id, t);
    if (!r.hasMore || !r.threads.size) break;
    before = r.threads.last()!;
  }
  return threads;
}

/** Reacts to a message in a post. Discord refuses reactions in an archived post: it's opened for a moment. */
export async function reactIn(t: ThreadChannel, m: Message, emoji: string): Promise<void> {
  const archived = t.archived === true;
  if (archived) await t.setArchived(false);
  try {
    await m.react(emoji);
  } finally {
    if (archived) await t.setArchived(true);
  }
}

const why = (e: unknown) => errorText(e).slice(0, 120);
const postUrl = (t: ThreadChannel) => `https://discord.com/channels/${t.guildId}/${t.id}`;

/**
 * The real forum, through discord.js. Needs View Channel and Read Message History, Add Reactions to mark finished
 * posts, and Manage Threads to delete them (and to mark one Discord has archived).
 */
export function discordForum(client: Client, forumId: string, doneEmoji: string, memory: DoneMemory): SuggestionForum {
  const posts = async () => {
    const ch = (await client.channels.fetch(forumId)) as ForumChannel | null;
    if (!ch || !('threads' in ch)) throw new Error('SUGGESTIONS_FORUM_ID is not a forum the bot can see.');
    return { ch, threads: await allThreads(ch) };
  };
  /** The post's first message, straight from Discord; null when its author deleted it. */
  const firstMessage = async (t: ThreadChannel): Promise<Message | null> => {
    try {
      return await t.messages.fetch({ message: t.id, force: true });
    } catch (e) {
      if ((e as { code?: number }).code === 10008) return null; // Unknown Message
      throw e;
    }
  };
  const isMarked = (m: Message | null) => !!m && m.reactions.cache.some((r) => r.emoji.name === doneEmoji && r.me);

  const mark = async (t: ThreadChannel, replyId: string) => {
    const key = `suggestion-done:${t.id}`;
    if (memory.get(key) === replyId) return false;
    const first = await firstMessage(t);
    // Remembered all the same, so this is reported once and not at every start.
    if (!first) memory.set(key, replyId);
    if (!first) throw new Error("its first message is gone, so there's nothing to react to");
    const fresh = !isMarked(first);
    if (fresh) await reactIn(t, first, doneEmoji);
    memory.set(key, replyId);
    return fresh;
  };

  return {
    id: forumId,

    has: (channel) => channel.parentId === forumId,

    async markFinished(reply) {
      await mark(reply.channel as ThreadChannel, reply.id);
    },

    async catchUp() {
      let marked = 0;
      const failed: string[] = [];
      for (const t of (await posts()).threads.values()) {
        try {
          const done = (await fetchAll(t)).filter(isDoneReply).at(-1);
          if (done && (await mark(t, done.id))) marked++;
        } catch (e) {
          failed.push(`Could not check or mark the post "${t.name}": ${why(e)}`);
        }
      }
      return { marked, failed };
    },

    async finished() {
      const out: FinishedPost[] = [];
      const threads = [...(await posts()).threads.values()].sort((a, b) => (a.createdTimestamp ?? 0) - (b.createdTimestamp ?? 0));
      for (const t of threads) if (isMarked(await firstMessage(t))) out.push({ id: t.id, title: t.name, url: postUrl(t) });
      return out;
    },

    async approvals(thumbsFrom) {
      const out: LivePost[] = [];
      for (const t of (await posts()).threads.values()) {
        let approved: boolean | null = null;
        // A post the bot made in #ask-claude counts for the player it's from; the first name saved stays, so never save the bot's.
        const ours = t.ownerId === client.user?.id;
        let authorId = ours ? null : t.ownerId;
        try {
          const first = await firstMessage(t);
          const thumb = first?.reactions.cache.find((r) => r.emoji.name === doneEmoji);
          if (ours && first) authorId = suggestedBy(first.content);
          // Without its first message there's nothing to look at: what was known before stays.
          if (first) approved = isMarked(first) || (!!thumb && thumbsFrom.length > 0 && [...(await thumb.users.fetch()).keys()].some((id) => thumbsFrom.includes(id)));
        } catch {
          /* couldn't be read this time: keep what was known */
        }
        out.push({ id: t.id, title: t.name, authorId, approved });
      }
      return out;
    },

    async remove(id) {
      const t = (await client.channels.fetch(id)) as ThreadChannel | null;
      if (!t || t.parentId !== forumId) throw new Error('not a post in the suggestions forum');
      if (!isMarked(await firstMessage(t))) return 'not finished';
      await t.delete();
      return 'deleted';
    },

    async read() {
      const { ch, threads: all } = await posts();
      const tagName = new Map(ch.availableTags.map((t) => [t.id, t.name]));
      const out: ForumPost[] = [];
      const failed: string[] = [];
      for (const t of all.values()) {
        try {
          out.push({
            id: t.id,
            title: t.name,
            url: postUrl(t),
            createdAt: t.createdTimestamp ?? 0,
            tags: t.appliedTags.map((id) => tagName.get(id) ?? '?'),
            messages: await allMessages(t),
          });
        } catch (e) {
          failed.push(`Could not read the post "${t.name}": ${why(e)}`);
        }
      }
      return { posts: out, failed };
    },
  };
}
