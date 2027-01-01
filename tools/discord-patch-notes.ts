/**
 * Posts a merged pull request's patch notes to a Discord channel webhook.
 *
 * Run by .github/workflows/discord-patch-notes.yml when a PR is merged into main.
 * The notes come from the PR description, from a section headed "## Patch notes":
 * the first fenced code block in that section, or the section's plain text if it has none.
 * A PR without that section, or with an empty one, posts nothing.
 *
 * Runs with plain Node (`node --experimental-strip-types`), no npm install needed,
 * so this file must only use type syntax Node can strip (no enums, no namespaces, no imports of .ts files).
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Discord's limit on a webhook message's `content`. */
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
  merge_commit_sha?: string | null;
}

/**
 * The version number of a commit: how many updates main had up to it (each merged pull request is one).
 * The site and the Discord post both use this, so an update has the same number in both places, and the
 * number only goes up. Null without git or without the whole history, where the count would be wrong.
 */
export function versionNumber(commit = 'HEAD', cwd = process.cwd()): number | null {
  const git = (...args: string[]) => execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  try {
    if (git('rev-parse', '--is-shallow-repository') !== 'false') return null;
    return Number(git('rev-list', '--count', '--first-parent', commit)) || null;
  } catch {
    return null;
  }
}

/** The text of the "Patch notes" section of a PR body, or null when there are no notes to post. */
export function extractPatchNotes(body: string | null | undefined): string | null {
  if (!body) return null;
  const text = body.replace(/\r\n/g, '\n').replace(/<!--[\s\S]*?-->/g, '');
  const lines = text.split('\n');

  const start = lines.findIndex((l) => /^\s{0,3}#{1,6}\s*patch\s*notes\b/i.test(l));
  if (start === -1) return null;
  const level = (lines[start]!.match(/#+/) ?? ['#'])[0].length;

  // The section runs until the next heading of the same or a higher level, ignoring '#' lines inside code fences.
  const section: string[] = [];
  let inFence = false;
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^\s{0,3}(```|~~~)/.test(line)) inFence = !inFence;
    if (!inFence) {
      const heading = line.match(/^\s{0,3}(#{1,6})\s/);
      if (heading && heading[1]!.length <= level) break;
    }
    section.push(line);
  }

  // Prefer the first fenced code block (the copy-paste block in the PR template).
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

/** "12 Dec 2026" in UTC, or null for a missing or bad date. */
export function formatDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/**
 * Splits a header plus notes into Discord messages of at most `max` characters,
 * breaking between lines (or inside a line only when one line alone is too long).
 */
export function buildMessages(notes: string, header: string, max = DISCORD_MAX_CONTENT): string[] {
  const messages: string[] = [];
  let current = header;
  const push = () => {
    if (current.trim() !== '') messages.push(current);
    current = '';
  };
  for (const rawLine of notes.split('\n')) {
    let line = rawLine;
    while (line.length > max) {
      push();
      messages.push(line.slice(0, max));
      line = line.slice(max);
    }
    const next = current === '' ? line : `${current}\n${line}`;
    if (next.length > max) {
      push();
      current = line;
    } else {
      current = next;
    }
  }
  push();
  return messages;
}

/** The messages to post for a merged PR, or [] when it has no patch notes. `version` goes in the header. */
export function messagesForPullRequest(pr: PullRequestInfo, version: number | null = null, max = DISCORD_MAX_CONTENT): string[] {
  const notes = extractPatchNotes(pr.body);
  if (notes === null) return [];
  const date = formatDate(pr.merged_at);
  const header = `## 📢 Patch notes${version ? ` · v${version}` : ''}${date ? ` · ${date}` : ''}`;
  return buildMessages(withoutPulls(notes), header, max);
}

/**
 * Who a message may ping: only users written as <@id> (credits for testers). @everyone, @here and
 * roles are never allowed, so notes can't ping a crowd by accident.
 */
export function allowedMentions(content: string): { parse: never[]; users?: string[] } {
  const users = [...new Set([...content.matchAll(/<@!?(\d{5,25})>/g)].map((m) => m[1]!))].slice(0, 100);
  return users.length ? { parse: [], users } : { parse: [] };
}

/** Sends the messages in order. Only users named as <@id> can be pinged (see allowedMentions). */
export async function postToDiscord(webhookUrl: string, messages: string[], fetchFn: typeof fetch = fetch): Promise<void> {
  for (const content of messages) {
    for (let attempt = 1; ; attempt++) {
      const res = await fetchFn(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content, allowed_mentions: allowedMentions(content) }),
      });
      if (res.ok) break;
      if (res.status === 429 && attempt < 5) {
        const data = (await res.json().catch(() => ({}))) as { retry_after?: number };
        await new Promise((r) => setTimeout(r, Math.ceil((data.retry_after ?? 1) * 1000)));
        continue;
      }
      throw new Error(`Discord answered ${res.status} ${res.statusText}: ${await res.text().catch(() => '')}`);
    }
  }
}

/** Reads the PR from $PR_JSON (a PR object) or from the workflow's event payload ($GITHUB_EVENT_PATH). */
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
  const version = pr.merge_commit_sha ? versionNumber(pr.merge_commit_sha) : null;
  if (version === null) console.log('::warning::No version number found for this PR; the notes go without one.');
  const messages = messagesForPullRequest(pr, version);
  if (messages.length === 0) {
    console.log(`PR #${pr.number} has no "## Patch notes" section; nothing posted.`);
    return;
  }
  const dryRun = process.env.DRY_RUN === 'true';
  const webhook = process.env.DISCORD_WEBHOOK_URL;
  if (dryRun || !webhook) {
    if (!webhook && !dryRun) {
      console.log('::warning::The DISCORD_PATCH_WEBHOOK secret is not set, so nothing was posted. Preview below.');
    }
    messages.forEach((m, i) => console.log(`--- message ${i + 1}/${messages.length} (${m.length} chars) ---\n${m}`));
    return;
  }
  await postToDiscord(webhook, messages);
  console.log(`Posted PR #${pr.number}'s patch notes to Discord in ${messages.length} message(s).`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
