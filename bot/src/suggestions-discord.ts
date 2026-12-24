/**
 * `!suggestions`: the Discord side (reading the forum, sending the file to #mod-channel). What goes in the file is in
 * suggestions.ts. Only reads the forum: it never reacts, replies or deletes there.
 */
import type { Client, ForumChannel, Message, MessageSnapshot, ThreadChannel } from 'discord.js';
import { type Forum, type ForumFile, type ForumMessage, type ForumPost, type SuggestionsConfig, buildExport, exportMessage } from './suggestions';

/** The suggestions forum, as the bot needs it. */
export interface SuggestionForum {
  /** Every post (open and archived) with all its messages. */
  read(): Promise<Forum>;
}

/** #mod-channel: send a message, with files. */
export interface ModChannel {
  send(msg: { content: string; files?: { name: string; data: Buffer }[] }): Promise<unknown>;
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

/** `!suggestions`: copies the forum into ZIP files and sends them. */
export async function exportSuggestions(d: SuggestionDeps): Promise<void> {
  if (!d.forum) return void (await d.mod.send({ content: "The suggestions forum isn't set up yet (SUGGESTIONS_FORUM_ID in /etc/og-bot/env)." }));
  await d.mod.send({ content: '⏳ Copying every post and picture from the suggestions forum. This can take a few minutes.' });
  const forum = await d.forum.read();
  if (!forum.posts.length && !forum.failed.length) return void (await d.mod.send({ content: 'The suggestions forum has no posts.' }));
  const r = await buildExport(forum, { ownerIds: d.cfg.reviewer_ids, botId: d.botId, maxFileMb: d.cfg.max_file_mb, now: d.now?.() ?? Date.now(), fetchBytes: d.fetchBytes });
  // One file per message: Discord's size limit can count for the whole message.
  for (const [i, f] of r.files.entries()) {
    await d.mod.send({ content: i === 0 ? exportMessage(r, d.cfg.reviewer_ids.length > 0) : `Part ${i + 1} of ${r.files.length}`, files: [f] });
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
async function allMessages(t: ThreadChannel): Promise<ForumMessage[]> {
  const found = new Map<string, Message>();
  let before: string | undefined;
  for (;;) {
    const page = await t.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    for (const m of page.values()) found.set(m.id, m);
    if (page.size < 100) break;
    before = page.last()!.id;
  }
  // "X changed the post's title" and the like are not messages anyone wrote.
  const written = [...found.values()].filter((m) => !m.system).sort((a, b) => a.createdTimestamp - b.createdTimestamp);
  const out: ForumMessage[] = [];
  for (const m of written) out.push(await toMessage(m, found));
  return out;
}

/** The real forum, through discord.js. Needs View Channel and Read Message History. */
export function discordForum(client: Client, forumId: string): SuggestionForum {
  return {
    async read() {
      const ch = (await client.channels.fetch(forumId)) as ForumChannel | null;
      if (!ch || !('threads' in ch)) throw new Error('SUGGESTIONS_FORUM_ID is not a forum the bot can see.');
      const threads = new Map<string, ThreadChannel>();
      for (const t of (await ch.threads.fetchActive()).threads.values()) if (t.parentId === ch.id) threads.set(t.id, t);
      let before: ThreadChannel | undefined;
      for (;;) {
        const r = await ch.threads.fetchArchived({ limit: 100, ...(before ? { before } : {}) });
        for (const t of r.threads.values()) threads.set(t.id, t);
        if (!r.hasMore || !r.threads.size) break;
        before = r.threads.last()!;
      }
      const tagName = new Map(ch.availableTags.map((t) => [t.id, t.name]));
      const posts: ForumPost[] = [];
      const failed: string[] = [];
      for (const t of threads.values()) {
        try {
          posts.push({
            id: t.id,
            title: t.name,
            url: `https://discord.com/channels/${t.guildId}/${t.id}`,
            createdAt: t.createdTimestamp ?? 0,
            tags: t.appliedTags.map((id) => tagName.get(id) ?? '?'),
            messages: await allMessages(t),
          });
        } catch (e) {
          failed.push(`Could not read the post "${t.name}": ${String((e as Error)?.message ?? e).slice(0, 120)}`);
        }
      }
      return { posts, failed };
    },
  };
}
