/**
 * Replies in the Discord suggestions forum when a merged pull request ships a player's suggestion.
 *
 * Run by .github/workflows/discord-suggestion-replies.yml when a PR is merged into main.
 * The PR description lists the forum posts it acts on, in a section headed "## Suggestions":
 *
 *   ## Suggestions
 *   - https://discord.com/channels/<server>/<post> Hero box now shows the stars beside the name.
 *   - https://discord.com/channels/<server>/<other post>
 *
 * More posts with the same reply can follow the first link by their ids alone (a filled-in pull request link has room
 * for about 8,000 characters):
 *   - https://discord.com/channels/<server>/<post> <other post> <other post>: Built in an earlier update.
 *
 * Each line gets one reply in that forum post: the text after the link, or the PR's patch notes when the line has
 * no text of its own. A PR without that section replies nowhere. Replies never ping anyone.
 *
 * Posting goes through a webhook made on the suggestions forum (secret DISCORD_SUGGESTIONS_WEBHOOK), with
 * `thread_id` set to the forum post, so it can only ever post inside that forum.
 *
 * Runs with plain Node (`node --experimental-strip-types`), no npm install needed,
 * so this file must only use type syntax Node can strip (no enums, no namespaces, no imports of .ts files).
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const DISCORD_MAX_CONTENT = 2000;

/** No pull request shows in Discord (owner, 2027-01-01): links to one go, and "PR 12" becomes "an update". As in bot/src/no-pulls.ts. */
export const withoutPulls = (text: string) =>
  text
    .replace(/<?(?:https?:\/\/)?(?:www\.|api\.)?github\.com\/(?:repos\/)?[\w.-]+\/[\w.-]+\/(?:pulls?|compare)(?:\/[^\s<>)\]]*)?>?/gi, '(link removed)')
    .replace(/\b(?:(?:PRs|pull requests)[\s:]*(?:number\s*|no\.?\s*)?#?\d+(?:\s*(?:,?\s*and|[,&\/])\s*#?\d+\b(?!%|\.\d))*|(?:PR|pull request)[\s:]*(?:number\s*|no\.?\s*)?#?\d+(?:\/#?\d+|\s*(?:,?\s*and|[,&\/])\s*#\d+)*)/gi, 'an update');

export interface PullRequestInfo {
  number: number;
  title: string;
  body: string | null;
  merged_at?: string | null;
}

interface SuggestionReply {
  /** The forum post (a thread) to reply in. */
  threadId: string;
  /** The link as written in the PR, for logs. */
  link: string;
  /** The line's own reply text, or null to use the patch notes. */
  text: string | null;
}

/** The lines of a "## <name>" section (until the next heading of the same or a higher level), or null if absent. */
function sectionLines(body: string | null | undefined, name: RegExp): string[] | null {
  if (!body) return null;
  const lines = body.replace(/\r\n/g, '\n').replace(/<!--[\s\S]*?-->/g, '').split('\n');
  const start = lines.findIndex((l) => {
    const m = l.match(/^\s{0,3}#{1,6}\s*(.*?)\s*#*\s*$/);
    return !!m && name.test(m[1]!);
  });
  if (start === -1) return null;
  const level = (lines[start]!.match(/#+/) ?? ['#'])[0].length;
  const out: string[] = [];
  let inFence = false;
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^\s{0,3}(```|~~~)/.test(line)) inFence = !inFence;
    if (!inFence) {
      const heading = line.match(/^\s{0,3}(#{1,6})\s/);
      if (heading && heading[1]!.length <= level) break;
    }
    out.push(line);
  }
  return out;
}

/** The patch notes of a PR body (first code block of "## Patch notes", or its plain text), or null. */
export function extractPatchNotes(body: string | null | undefined): string | null {
  const section = sectionLines(body, /^patch\s*notes\b/i);
  if (!section) return null;
  const fenceStart = section.findIndex((l) => /^\s{0,3}(```|~~~)/.test(l));
  let notes: string;
  if (fenceStart !== -1) {
    const fence = section[fenceStart]!.trim().slice(0, 3);
    const rest = section.slice(fenceStart + 1);
    const end = rest.findIndex((l) => l.trim().startsWith(fence));
    notes = (end === -1 ? rest : rest.slice(0, end)).join('\n');
  } else {
    notes = section.join('\n');
  }
  notes = notes.replace(/^\n+|\s+$/g, '');
  return notes.trim() === '' ? null : notes;
}

/**
 * The forum post id in a Discord link. Accepts a post link (…/channels/<server>/<post>), a link to a message in
 * the post (…/channels/<server>/<post>/<message>), with or without <angle brackets>, from discord.com,
 * ptb./canary. or the old discordapp.com.
 */
export function threadIdFromLink(link: string): string | null {
  const m = link.match(/https?:\/\/(?:(?:www|ptb|canary)\.)?discord(?:app)?\.com\/channels\/(\d{5,25}|@me)\/(\d{5,25})(?:\/\d{5,25})?/i);
  return m ? m[2]! : null;
}

/** The forum posts listed under "## Suggestions", one reply each (the same post twice counts once). */
export function extractSuggestionReplies(body: string | null | undefined): SuggestionReply[] {
  const section = sectionLines(body, /^(discord\s+)?suggestions?\b/i);
  if (!section) return [];
  const seen = new Set<string>();
  const out: SuggestionReply[] = [];
  let inFence = false;
  for (const raw of section) {
    if (/^\s{0,3}(```|~~~)/.test(raw)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const linkMatch = raw.match(/<?(https?:\/\/[\w.]*discord(?:app)?\.com\/channels\/(?:\d+|@me)(?:\/\d+){1,2})\/?>?/i);
    if (!linkMatch) continue;
    const link = linkMatch[1]!;
    const threadId = threadIdFromLink(link);
    if (!threadId) continue;
    const rest = raw.slice(linkMatch.index! + linkMatch[0].length);
    // Ids of more posts that get the same reply, right after the link.
    const more = rest.match(/^(?:\s+\d{17,20}(?!\d))+/)?.[0] ?? '';
    // The reply text is whatever follows, minus a leading separator (—, –, -, :, |).
    const after = rest.slice(more.length).replace(/^[\s)\]]*([—–:|-]+\s*)?/, '').trim();
    const server = link.match(/^.*?\/channels\/[^/]+/)![0];
    for (const [id, url] of [[threadId, link], ...(more.match(/\d+/g) ?? []).map((m) => [m, `${server}/${m}`])] as [string, string][]) {
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ threadId: id, link: url, text: after === '' ? null : after });
    }
  }
  return out;
}

/** "14 Dec 2026" in UTC (the game runs on UTC), or null for a missing or bad date. */
export function formatDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** Cuts text to Discord's limit at a line break where it can, adding "…". */
export function fitToLimit(text: string, max = DISCORD_MAX_CONTENT): string {
  if (text.length <= max) return text;
  const room = max - 1;
  const cut = text.lastIndexOf('\n', room);
  return `${text.slice(0, cut > room / 2 ? cut : room).trimEnd()}…`;
}

/** The reply posted in one forum post. */
export function replyMessage(reply: SuggestionReply, pr: PullRequestInfo, siteUrl: string | null, max = DISCORD_MAX_CONTENT): string | null {
  const text = reply.text ?? extractPatchNotes(pr.body);
  if (!text) return null;
  const date = formatDate(pr.merged_at);
  const header = `✅ **Done!** This suggestion is in the simulator${date ? ` (update of ${date})` : ''}. Thanks!`;
  const footer = siteUrl ? `\n-# Try it: <${siteUrl}>` : '';
  return fitToLimit(`${header}\n${withoutPulls(text)}${footer}`, max);
}

interface PlannedReply {
  threadId: string;
  link: string;
  content: string;
}

/** Every reply a merged PR should post, in the order listed. */
export function plannedReplies(pr: PullRequestInfo, siteUrl: string | null = null): PlannedReply[] {
  const out: PlannedReply[] = [];
  for (const r of extractSuggestionReplies(pr.body)) {
    const content = replyMessage(r, pr, siteUrl);
    if (content) out.push({ threadId: r.threadId, link: r.link, content });
  }
  return out;
}

/** The webhook URL for one forum post: thread_id picks the post (and reopens it if archived), wait=true reports errors. */
export function threadWebhookUrl(webhookUrl: string, threadId: string): string {
  const url = new URL(webhookUrl);
  url.searchParams.set('thread_id', threadId);
  url.searchParams.set('wait', 'true');
  return url.toString();
}

/**
 * Posts each reply. Nobody is ever pinged (allowed_mentions parse: []), so a reply can't ping the poster,
 * @everyone or a role. A failed post doesn't stop the others; the failures are returned.
 */
export async function postReplies(
  webhookUrl: string,
  replies: PlannedReply[],
  fetchFn: typeof fetch = fetch,
): Promise<{ posted: PlannedReply[]; failed: { reply: PlannedReply; error: string }[] }> {
  const posted: PlannedReply[] = [];
  const failed: { reply: PlannedReply; error: string }[] = [];
  for (const reply of replies) {
    for (let attempt = 1; ; attempt++) {
      const res = await fetchFn(threadWebhookUrl(webhookUrl, reply.threadId), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: reply.content, allowed_mentions: { parse: [] } }),
      });
      if (res.ok) {
        posted.push(reply);
        break;
      }
      if (res.status === 429 && attempt < 5) {
        const data = (await res.json().catch(() => ({}))) as { retry_after?: number };
        await new Promise((r) => setTimeout(r, Math.ceil((data.retry_after ?? 1) * 1000)));
        continue;
      }
      failed.push({ reply, error: `Discord answered ${res.status} ${res.statusText}: ${await res.text().catch(() => '')}` });
      break;
    }
  }
  return { posted, failed };
}

function readPullRequest(): PullRequestInfo {
  const prPath = process.env.PR_JSON;
  if (prPath) return JSON.parse(readFileSync(prPath, 'utf8')) as PullRequestInfo;
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (!eventPath) throw new Error('Set PR_JSON or GITHUB_EVENT_PATH.');
  const event = JSON.parse(readFileSync(eventPath, 'utf8')) as { pull_request?: PullRequestInfo };
  if (!event.pull_request) throw new Error('The event has no pull_request.');
  return event.pull_request;
}

async function main(): Promise<void> {
  const pr = readPullRequest();
  const replies = plannedReplies(pr, process.env.SITE_URL?.trim() || null);
  if (replies.length === 0) {
    console.log(`PR #${pr.number} lists no suggestion posts (or has nothing to say); nothing posted.`);
    return;
  }
  const dryRun = process.env.DRY_RUN === 'true';
  const webhook = process.env.DISCORD_WEBHOOK_URL?.trim();
  if (dryRun || !webhook) {
    if (!webhook && !dryRun) {
      console.log('::warning::The DISCORD_SUGGESTIONS_WEBHOOK secret is not set, so nothing was posted. Preview below.');
    }
    replies.forEach((r, i) => console.log(`--- reply ${i + 1}/${replies.length} in ${r.link} (${r.content.length} chars) ---\n${r.content}`));
    return;
  }
  const { posted, failed } = await postReplies(webhook, replies);
  for (const r of posted) console.log(`Replied in ${r.link}`);
  for (const f of failed) console.log(`::error::Could not reply in ${f.reply.link}: ${f.error}`);
  if (failed.length) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
