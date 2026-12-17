/**
 * `!suggestions`: the Discord side (reading the forum, reacting, deleting, the review messages in #mod-channel).
 * What is shown and what the buttons mean is in suggestions.ts. Everything Discord does here goes through the small
 * `SuggestionForum` and `ModChannel` interfaces so tests can stand in for Discord.
 */
import type { Client, ForumChannel, Message, ThreadChannel } from 'discord.js';
import type { Store } from './store';
import { monthOf } from './store';
import {
  type ForumPost,
  type SuggestionRun,
  type SuggestionsConfig,
  SUGGESTION_KEY,
  handoffMarkdown,
  handoffMessage,
  newRun,
  parseSuggestionButton,
  pendingPosts,
  postView,
  reviewCost,
  reviewWithClaude,
  summaryView,
} from './suggestions';

/** The suggestions forum, as the bot needs it. */
export interface SuggestionForum {
  /** Every post (open and archived) with its first message. */
  posts(): Promise<ForumPost[]>;
  react(postId: string, emoji: string): Promise<void>;
  remove(postId: string): Promise<void>;
}

/** #mod-channel: send a message, change one, attach a file. */
export interface ModChannel {
  send(msg: { content: string; components?: unknown[]; files?: { name: string; data: Buffer }[] }): Promise<{ id: string }>;
  edit(messageId: string, msg: { content: string; components?: unknown[] }): Promise<void>;
}

export interface SuggestionDeps {
  cfg: SuggestionsConfig;
  store: Store;
  forum: SuggestionForum | null;
  mod: ModChannel;
  /** The bot's own user id (its reactions mark handled posts). */
  botId: string;
  claude: { beta: { messages: { create: (p: never) => Promise<unknown> } } };
  fetchBytes: (url: string) => Promise<Uint8Array>;
  now?: () => number;
}

const save = (store: Store, run: SuggestionRun) => store.set(SUGGESTION_KEY(run.id), JSON.stringify(run));
export const loadRun = (store: Store, id: string): SuggestionRun | null => {
  const raw = store.get(SUGGESTION_KEY(id));
  return raw ? (JSON.parse(raw) as SuggestionRun) : null;
};

/** `!suggestions`: reads the forum and posts one message per pending post, then the summary. Returns a short answer. */
export async function startReview(d: SuggestionDeps, askerId: string, asker: string): Promise<string | null> {
  if (!d.forum) return 'The suggestions forum isn\'t set up yet (SUGGESTIONS_FORUM_ID in /etc/og-bot/env).';
  const now = d.now?.() ?? Date.now();
  const open = d.store.get('suggestions:open');
  if (open) {
    const old = loadRun(d.store, open);
    if (old?.state === 'open') return 'A review is still open above. Press **Make handoff** or **Cancel** on it first.';
  }
  const all = await d.forum.posts();
  const pending = pendingPosts(all, [askerId, d.botId, ...d.cfg.reviewer_ids]);
  if (!pending.length) return `No new suggestions: all ${all.length} posts have a reaction from you or the bot.`;
  const run = newRun(now.toString(36), asker, pending, d.cfg.max_per_run, now);
  save(d.store, run);
  d.store.set('suggestions:open', run.id);
  for (let k = 0; k < run.posts.length; k++) run.messageIds.push((await d.mod.send(postView(run, k))).id);
  run.summaryId = (await d.mod.send(summaryView(run))).id;
  save(d.store, run);
  return null;
}

type Img = { data: string; media_type: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp' };

/** The posts' pictures for Claude, at most `max` in all; a picture that won't download is left out. */
async function pictures(d: SuggestionDeps, posts: readonly ForumPost[], max: number): Promise<Map<string, Img[]>> {
  const out = new Map<string, Img[]>();
  let n = 0;
  for (const p of posts) {
    for (const url of p.images) {
      if (n >= max) return out;
      const ext = /\.(png|jpe?g|gif|webp)(\?|$)/i.exec(url)?.[1]?.toLowerCase();
      if (!ext) continue;
      try {
        const bytes = await d.fetchBytes(url);
        if (bytes.length > 5 * 1024 * 1024) continue;
        const media_type = (ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : `image/${ext}`) as Img['media_type'];
        out.set(p.id, [...(out.get(p.id) ?? []), { data: Buffer.from(bytes).toString('base64'), media_type }]);
        n++;
      } catch {
        /* expired or deleted picture: the link stays in the handoff */
      }
    }
  }
  return out;
}

/**
 * A button under a review message. Returns the new view for the pressed message (null = not ours / nothing to show)
 * and, for Make handoff, runs the deletes, reactions, the Opus review and posts the handoff file.
 */
export async function onReviewButton(d: SuggestionDeps, customId: string): Promise<{ view: { content: string; components: unknown[] } | null; note?: string }> {
  const b = parseSuggestionButton(customId);
  if (!b) return { view: null };
  const run = loadRun(d.store, b.run);
  if (!run) return { view: null, note: 'This review is gone.' };
  if (run.state !== 'open') return { view: null, note: 'This review is finished. Type `!suggestions` for a new one.' };

  if ('choice' in b) {
    if (!run.posts[b.post]) return { view: null };
    run.posts[b.post]!.choice = b.choice;
    save(d.store, run);
    if (run.summaryId) await d.mod.edit(run.summaryId, summaryView(run)).catch(() => {});
    return { view: postView(run, b.post) };
  }

  if (b.action === 'cancel') {
    run.state = 'cancelled';
    save(d.store, run);
    d.store.set('suggestions:open', '');
    await refreshPosts(d, run);
    return { view: summaryView(run, 'Cancelled: nothing was deleted, reacted to or handed off.') };
  }

  // Make handoff.
  run.state = 'finished';
  save(d.store, run);
  d.store.set('suggestions:open', '');
  const failed: string[] = [];
  let reacted = 0;
  let deleted = 0;
  for (const p of run.posts) {
    try {
      if (p.choice === 'delete') {
        await d.forum!.remove(p.id);
        deleted++;
      } else if (p.choice === 'add') {
        await d.forum!.react(p.id, d.cfg.handled_emoji);
        reacted++;
      }
    } catch (e) {
      failed.push(`${p.choice === 'delete' ? 'Could not delete' : 'Could not react on'} "${p.title}": ${String((e as Error)?.message ?? e).slice(0, 120)}`);
    }
  }
  await refreshPosts(d, run);

  const added = run.posts.filter((p) => p.choice === 'add');
  const files: { name: string; data: Buffer }[] = [];
  if (added.length) {
    const review = await reviewWithClaude(d.claude, d.cfg, added, await pictures(d, added, d.cfg.max_images));
    if (review.usage.input || review.usage.output) {
      const now = d.now?.() ?? Date.now();
      const usd = reviewCost(d.cfg, review.usage);
      // Counted in !usage, but "last reading answered by" stays about monster readings.
      const last = d.store.get('claude:last_model');
      d.store.addUsage(monthOf(now), review.usage, usd);
      if (last) d.store.set('claude:last_model', last);
    }
    if (review.error) failed.push(`${review.error} The handoff has the posts without Claude's notes.`);
    const day = new Date(d.now?.() ?? Date.now()).toISOString().slice(0, 10);
    files.push({ name: `suggestions-handoff-${day}.md`, data: Buffer.from(handoffMarkdown(run, d.now?.() ?? Date.now(), review.text), 'utf8') });
  }
  await d.mod.send({ content: handoffMessage(run, { reacted, deleted, failed }, d.cfg.handled_emoji), files });
  return { view: summaryView(run, '✅ Done.') };
}

/** Greys out the buttons under every post of a closed review. */
async function refreshPosts(d: SuggestionDeps, run: SuggestionRun) {
  for (const [k, id] of run.messageIds.entries()) await d.mod.edit(id, postView(run, k)).catch(() => {});
}

// ------------------------------------------------------------------ discord.js

const IMAGE = /\.(png|jpe?g|gif|webp)(\?|$)/i;

/** The real forum, through discord.js. Needs View Channel, Read Message History, Add Reactions and Manage Threads. */
export function discordForum(client: Client, forumId: string): SuggestionForum {
  const forum = async () => {
    const ch = (await client.channels.fetch(forumId)) as ForumChannel | null;
    if (!ch || !('threads' in ch)) throw new Error('SUGGESTIONS_FORUM_ID is not a forum the bot can see.');
    return ch;
  };
  const thread = async (id: string) => (await client.channels.fetch(id)) as ThreadChannel;
  return {
    async posts() {
      const ch = await forum();
      const threads = new Map<string, ThreadChannel>();
      for (const t of (await ch.threads.fetchActive()).threads.values()) if (t.parentId === ch.id) threads.set(t.id, t);
      let before: string | undefined;
      for (let page = 0; page < 5; page++) {
        const r = await ch.threads.fetchArchived({ limit: 100, ...(before ? { before } : {}) });
        for (const t of r.threads.values()) threads.set(t.id, t);
        if (!r.hasMore || !r.threads.size) break;
        before = r.threads.last()!.id;
      }
      const tagName = new Map(ch.availableTags.map((t) => [t.id, t.name]));
      const out: ForumPost[] = [];
      for (const t of threads.values()) {
        const first: Message | null = await t.fetchStarterMessage().catch(() => null);
        if (!first) continue;
        const reactedBy: string[] = [];
        for (const r of first.reactions.cache.values()) for (const u of (await r.users.fetch()).values()) reactedBy.push(u.id);
        out.push({
          id: t.id,
          title: t.name,
          url: `https://discord.com/channels/${t.guildId}/${t.id}`,
          author: first.member?.displayName ?? first.author.displayName ?? first.author.username,
          createdAt: t.createdTimestamp ?? first.createdTimestamp,
          text: first.content,
          images: [...first.attachments.values()].filter((a) => (a.contentType ?? '').startsWith('image/') || IMAGE.test(a.name)).map((a) => a.url),
          tags: t.appliedTags.map((id) => tagName.get(id) ?? '?'),
          reactedBy,
        });
      }
      return out;
    },
    async react(postId, emoji) {
      const first = await (await thread(postId)).fetchStarterMessage();
      await first?.react(emoji);
    },
    async remove(postId) {
      await (await thread(postId)).delete('Deleted from the !suggestions review');
    },
  };
}
