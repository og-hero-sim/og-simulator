/**
 * `!suggestions` in #mod-channel (owner, 2026-12-14): the bot reads the suggestions forum, lists every post that
 * neither the person who asked nor the bot has reacted to, and lets them pick per post: **Add** to the handoff (the
 * default), **Skip** this run, or **Delete** the post. **Make handoff** then deletes the posts marked Delete, reacts
 * on the added ones (so the next run skips them) and posts a handoff file to paste into the Claude project.
 *
 * This file is the Discord-free part (what is shown, what a button means, the handoff text); discord.ts does the
 * fetching, reacting and deleting.
 */

export type Choice = 'add' | 'skip' | 'delete';

/** One forum post, as read from Discord. */
export interface ForumPost {
  /** The forum post (thread) id. */
  id: string;
  title: string;
  url: string;
  /** The poster's display name (never a mention: nobody gets pinged). */
  author: string;
  createdAt: number;
  /** The first message's text. */
  text: string;
  images: string[];
  tags: string[];
  /** Ids of everyone who reacted to the first message (any emoji). */
  reactedBy: string[];
}

export interface SuggestionRun {
  id: string;
  /** Who typed `!suggestions` (username, for the handoff header). */
  by: string;
  startedAt: number;
  posts: (ForumPost & { choice: Choice })[];
  /** Posts left for the next run because of the per-run cap. */
  more: number;
  /** The message under each post, and the summary message, so buttons can be refreshed. */
  messageIds: string[];
  summaryId: string | null;
  state: 'open' | 'finished' | 'cancelled';
}

export const SUGGESTION_KEY = (runId: string) => `suggestions:run:${runId}`;

/** Posts nobody in `ignoreIds` (the asker, the bot, config reviewer_ids) reacted to, oldest first. */
export function pendingPosts(posts: readonly ForumPost[], ignoreIds: readonly string[]): ForumPost[] {
  const ignore = new Set(ignoreIds);
  return posts.filter((p) => !p.reactedBy.some((id) => ignore.has(id))).sort((a, b) => a.createdAt - b.createdAt);
}

export function newRun(id: string, by: string, pending: readonly ForumPost[], max: number, now = Date.now()): SuggestionRun {
  return {
    id,
    by,
    startedAt: now,
    posts: pending.slice(0, max).map((p) => ({ ...p, choice: 'add' })),
    more: Math.max(0, pending.length - max),
    messageIds: [],
    summaryId: null,
    state: 'open',
  };
}

export type SuggestionButton = { run: string; post: number; choice: Choice } | { run: string; action: 'finish' | 'cancel' };

export const SUG_ID = (run: string, what: string) => `ogb:sug:${run}:${what}`;

export function parseSuggestionButton(customId: string): SuggestionButton | null {
  const m = /^ogb:sug:([a-z0-9]+):(?:(\d+):(add|skip|delete)|(finish|cancel))$/.exec(customId);
  if (!m) return null;
  if (m[4]) return { run: m[1]!, action: m[4] as 'finish' | 'cancel' };
  return { run: m[1]!, post: Number(m[2]), choice: m[3] as Choice };
}

const cut = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);
const quote = (t: string) => t.split('\n').map((l) => `> ${l}`).join('\n');
const MARK: Record<Choice, string> = { add: '📥 Add to handoff', skip: '⏭️ Skip this time', delete: '🗑️ Delete post' };

/** The message for one post: title, poster, link, the start of the text, and the three choice buttons. */
export function postView(run: SuggestionRun, index: number) {
  const p = run.posts[index]!;
  const head = `**${index + 1}/${run.posts.length} · ${cut(p.title, 150)}** by ${cut(p.author, 40)} · <t:${Math.round(p.createdAt / 1000)}:d> · ${p.url}`;
  const tags = p.tags.length ? `\nTags: ${p.tags.join(', ')}` : '';
  const pics = p.images.length ? `\n🖼️ ${p.images.length} picture${p.images.length === 1 ? '' : 's'}` : '';
  const body = p.text.trim() ? `\n${quote(cut(p.text.trim(), 700))}` : '';
  const now = `\n**Now:** ${MARK[p.choice]}`;
  const open = run.state === 'open';
  const style = (c: Choice) => (p.choice === c ? (c === 'delete' ? 4 : c === 'add' ? 3 : 1) : 2);
  const button = (c: Choice, label: string) => ({ type: 2, style: style(c), label, custom_id: SUG_ID(run.id, `${index}:${c}`), disabled: !open });
  return {
    content: cut(`${head}${tags}${pics}${body}${now}`, 2000),
    components: [{ type: 1, components: [button('add', 'Add to handoff'), button('skip', 'Skip this time'), button('delete', 'Delete post')] }],
  };
}

export function counts(run: SuggestionRun): Record<Choice, number> {
  const c: Record<Choice, number> = { add: 0, skip: 0, delete: 0 };
  for (const p of run.posts) c[p.choice]++;
  return c;
}

/** The message under the list: what will happen, and Make handoff / Cancel. */
export function summaryView(run: SuggestionRun, result?: string) {
  const c = counts(run);
  const lines = [
    `**Suggestions review** · ${run.posts.length} pending post${run.posts.length === 1 ? '' : 's'}${run.more ? ` (${run.more} more next run)` : ''}`,
    `📥 Add to handoff: ${c.add} · ⏭️ Skip this time: ${c.skip} · 🗑️ Delete: ${c.delete}`,
  ];
  if (run.state === 'open') {
    lines.push('Every post starts as **Add**. Change the ones you want, then press **Make handoff**.');
    if (c.delete) lines.push(`⚠️ Make handoff deletes ${c.delete} forum post${c.delete === 1 ? '' : 's'} for good.`);
  }
  if (result) lines.push(result);
  const open = run.state === 'open';
  return {
    content: lines.join('\n'),
    components: open
      ? [
          {
            type: 1,
            components: [
              { type: 2, style: 3, label: c.delete ? `Make handoff (delete ${c.delete})` : 'Make handoff', custom_id: SUG_ID(run.id, 'finish') },
              { type: 2, style: 2, label: 'Cancel', custom_id: SUG_ID(run.id, 'cancel') },
            ],
          },
        ]
      : [],
  };
}

/** The handoff file: a request to the Claude project, Claude's review (when there is one), then every added post in full. */
export function handoffMarkdown(run: SuggestionRun, now = Date.now(), review: string | null = null): string {
  const added = run.posts.filter((p) => p.choice === 'add');
  const day = new Date(now).toISOString().slice(0, 10);
  const out = [
    `# Suggestions handoff, ${day}`,
    '',
    `${added.length} suggestion${added.length === 1 ? '' : 's'} from the Discord suggestions forum that ${run.by} kept for the simulator.`,
    'Please look at each one and turn it into work (ask me where one is unclear or clashes with SPEC.md).',
    'When a PR ships one, list its forum link under `## Suggestions` in the PR description with a short player-facing',
    'reply after the link: the bot replies in that post when the PR is merged. Never @mention the poster.',
    '',
  ];
  if (review) out.push(`# Review by Claude (draft, check it)`, '', review.trim(), '', '# The posts', '');
  added.forEach((p, i) => {
    out.push(`## ${i + 1}. ${p.title}`);
    out.push(`- Link: ${p.url}`);
    out.push(`- Posted by ${p.author} on ${new Date(p.createdAt).toISOString().slice(0, 10)}${p.tags.length ? ` · tags: ${p.tags.join(', ')}` : ''}`);
    for (const img of p.images) out.push(`- Picture: ${img}`);
    out.push('', p.text.trim() ? quote(p.text.trim()) : '> (no text)', '');
  });
  return out.join('\n');
}

/** The message posted with the handoff file. */
export function handoffMessage(run: SuggestionRun, done: { reacted: number; deleted: number; failed: string[] }, emoji: string): string {
  const c = counts(run);
  const lines = [
    c.add
      ? `📄 **Handoff ready** with ${c.add} suggestion${c.add === 1 ? '' : 's'}: upload this file to the Claude project (or paste its text) and say "build these".`
      : 'No posts were added, so there is no handoff.',
    `${emoji} added on ${done.reacted} post${done.reacted === 1 ? '' : 's'} (next run skips them) · 🗑️ deleted ${done.deleted} · ⏭️ skipped ${c.skip} (they come back next run)`,
  ];
  if (done.failed.length) lines.push(`⚠️ ${done.failed.join(' · ')}`);
  return lines.join('\n').slice(0, 2000);
}

// ------------------------------------------------------------------ Claude (Opus) review of the kept posts

/** The suggestions section of config.yaml. */
export interface SuggestionsConfig {
  /** Discord user ids whose reaction marks a post as handled (the person who types !suggestions always counts). */
  reviewer_ids: string[];
  /** The bot's reaction on posts that went into a handoff. */
  handled_emoji: string;
  /** Most posts listed per run (the rest come next run). */
  max_per_run: number;
  /** The owner (2026-12-14): Opus, not Sonnet, because judging suggestions takes critical thinking. */
  model: string;
  effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max';
  max_tokens: number;
  /** Dollars per million tokens, for !usage. */
  price_in: number;
  price_out: number;
  /** Most pictures sent to Claude per run. */
  max_images: number;
}

export const SUGGESTION_SYSTEM = [
  'You help the developer of "Overgeared Hero Simulator", a fan-made web simulator for the mobile game Overgeared Hero',
  '(bag/backpack builds, heroes, gear, pets, skins, battles against chapter monsters). Players post suggestions in a',
  'Discord forum. The developer kept the posts below and will hand your notes to a coding assistant.',
  '',
  'Think critically. For each post, write:',
  '- **Ask:** what the player actually wants, in one or two plain sentences (read through bad grammar and slang;',
  '  pictures show what they mean).',
  '- **Why:** the problem behind it, if the post says or clearly implies it.',
  '- **Open questions:** anything unclear, contradictory or that would need the developer to decide. Write "none" if none.',
  '- **Size:** small / medium / large, and a one-line hint of what would change.',
  'Then a short **Overview**: posts that ask for the same thing (merge them), posts that clash with each other, and a',
  'suggested order (quick wins first). Never invent game facts or numbers; say when something needs checking in game.',
  'Use the post numbers and titles given. Markdown, no preamble.',
].join('\n');

export interface OpusReview {
  text: string | null;
  error?: string;
  usage: { model: string; input: number; cacheRead: number; cacheWrite: number; output: number };
}

type Img = { data: string; media_type: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp' };

/** The request: every added post as text, then its pictures (up to max_images in all). */
export function reviewRequest(cfg: SuggestionsConfig, posts: readonly ForumPost[], images: Map<string, Img[]>) {
  const content: unknown[] = [];
  posts.forEach((p, i) => {
    content.push({ type: 'text', text: `### Post ${i + 1}: ${p.title}\nBy ${p.author}${p.tags.length ? ` · tags: ${p.tags.join(', ')}` : ''}\n\n${p.text.trim() || '(no text)'}` });
    for (const img of images.get(p.id) ?? []) content.push({ type: 'image', source: { type: 'base64', ...img } });
  });
  return {
    model: cfg.model,
    max_tokens: cfg.max_tokens,
    thinking: { type: 'adaptive' as const },
    output_config: { effort: cfg.effort },
    system: SUGGESTION_SYSTEM,
    messages: [{ role: 'user' as const, content }],
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default' as const,
  };
}

/** Asks Claude (Opus) to read the kept posts. Never throws: the handoff goes out without the review if it fails. */
export async function reviewWithClaude(
  client: { beta: { messages: { create: (p: never) => Promise<unknown> } } },
  cfg: SuggestionsConfig,
  posts: readonly ForumPost[],
  images: Map<string, Img[]>,
): Promise<OpusReview> {
  const empty = { model: cfg.model, input: 0, cacheRead: 0, cacheWrite: 0, output: 0 };
  if (!posts.length) return { text: null, usage: empty };
  try {
    const msg = (await client.beta.messages.create(reviewRequest(cfg, posts, images) as never)) as {
      model?: string;
      stop_reason: string;
      content: { type: string; text?: string }[];
      usage: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null };
    };
    const usage = {
      model: msg.model ?? cfg.model,
      input: msg.usage.input_tokens,
      cacheRead: msg.usage.cache_read_input_tokens ?? 0,
      cacheWrite: msg.usage.cache_creation_input_tokens ?? 0,
      output: msg.usage.output_tokens,
    };
    if (msg.stop_reason === 'refusal') return { text: null, error: 'Claude declined to review these posts.', usage };
    const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text ?? '').join('\n').trim();
    if (!text) return { text: null, error: 'Claude sent back no review.', usage };
    return { text: msg.stop_reason === 'max_tokens' ? `${text}\n\n_(cut off: max_tokens)_` : text, usage };
  } catch (e) {
    return { text: null, error: `Claude review failed: ${String((e as Error)?.message ?? e).slice(0, 200)}`, usage: empty };
  }
}

export const reviewCost = (cfg: SuggestionsConfig, u: OpusReview['usage']) => ((u.input + u.cacheRead + u.cacheWrite) * cfg.price_in + u.output * cfg.price_out) / 1e6;
