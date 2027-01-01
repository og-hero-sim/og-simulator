/** Replying in the Discord suggestions forum when a PR ships a suggestion (tools/discord-suggestion-replies.ts, 2026-12-14). */
import { describe, expect, it, vi } from 'vitest';
import {
  extractSuggestionReplies,
  fitToLimit,
  plannedReplies,
  postReplies,
  replyMessage,
  threadIdFromLink,
  threadWebhookUrl,
} from '../../tools/discord-suggestion-replies';

const FENCE = '```';
const G = '111111111111111111';
const T1 = '222222222222222222';
const T2 = '333333333333333333';

const body = [
  '## What',
  '- stuff https://discord.com/channels/1/2 (not a suggestion section)',
  '',
  '## Suggestions',
  '<!-- comment https://discord.com/channels/9/99999 -->',
  `- https://discord.com/channels/${G}/${T1} — Hero box now shows stars beside the name.`,
  `- <https://discord.com/channels/${G}/${T2}/444444444444444444>`,
  `- https://discord.com/channels/${G}/${T1} duplicate line`,
  '',
  '## Patch notes',
  `${FENCE}text`,
  '• Cleaner Hero box',
  FENCE,
].join('\n');

const pr = { number: 72, title: 'Hero box', body, merged_at: '2026-12-14T07:43:21Z' };

describe('threadIdFromLink', () => {
  it('takes the forum post id from post links and message links', () => {
    expect(threadIdFromLink(`https://discord.com/channels/${G}/${T1}`)).toBe(T1);
    expect(threadIdFromLink(`https://canary.discord.com/channels/${G}/${T1}/555555555555555555`)).toBe(T1);
    expect(threadIdFromLink(`https://discordapp.com/channels/${G}/${T2}`)).toBe(T2);
    expect(threadIdFromLink('https://example.com/channels/1/2')).toBeNull();
  });
});

describe('extractSuggestionReplies', () => {
  it('reads only the Suggestions section, keeps each post once, and splits off the reply text', () => {
    expect(extractSuggestionReplies(body)).toEqual([
      { threadId: T1, link: `https://discord.com/channels/${G}/${T1}`, text: 'Hero box now shows stars beside the name.' },
      { threadId: T2, link: `https://discord.com/channels/${G}/${T2}/444444444444444444`, text: null },
    ]);
  });

  it('gives several posts the same reply when their ids follow the first link', () => {
    const b = `## Suggestions\n- https://discord.com/channels/${G}/${T1} ${T2} ${T1}: Built in an earlier update.`;
    const text = 'Built in an earlier update.';
    expect(extractSuggestionReplies(b)).toEqual([
      { threadId: T1, link: `https://discord.com/channels/${G}/${T1}`, text },
      { threadId: T2, link: `https://discord.com/channels/${G}/${T2}`, text },
    ]);
    // A number in the text itself is not a post.
    expect(extractSuggestionReplies(`## Suggestions\n- https://discord.com/channels/${G}/${T1} 20 new items`)[0]!.text).toBe('20 new items');
  });

  it('returns nothing without the section', () => {
    expect(extractSuggestionReplies('## Patch notes\n- x')).toEqual([]);
    expect(extractSuggestionReplies(null)).toEqual([]);
  });

  it('accepts "Discord suggestions" as the heading and ":" as the separator', () => {
    const b = `### Discord suggestions\n* https://discord.com/channels/${G}/${T1}: Faster pets\n### Tests`;
    expect(extractSuggestionReplies(b)).toEqual([{ threadId: T1, link: `https://discord.com/channels/${G}/${T1}`, text: 'Faster pets' }]);
  });
});

describe('replyMessage / plannedReplies', () => {
  it('uses the line text, or the patch notes when the line has none, with the UTC date and site link', () => {
    const replies = plannedReplies(pr, 'https://og-hero-sim.github.io/og-simulator/');
    expect(replies).toHaveLength(2);
    expect(replies[0]!.content).toBe(
      '✅ **Done!** This suggestion is in the simulator (update of 14 Dec 2026). Thanks!\n' +
        'Hero box now shows stars beside the name.\n-# Try it: <https://og-hero-sim.github.io/og-simulator/>',
    );
    expect(replies[1]!.threadId).toBe(T2);
    expect(replies[1]!.content).toContain('• Cleaner Hero box');
  });

  it('skips a line with no text when the PR has no patch notes either', () => {
    const b = `## Suggestions\n- https://discord.com/channels/${G}/${T2}`;
    expect(replyMessage({ threadId: T2, link: '', text: null }, { ...pr, body: b }, null)).toBeNull();
    expect(plannedReplies({ ...pr, body: b })).toEqual([]);
  });

  it('keeps every reply within the Discord limit', () => {
    const long = Array.from({ length: 100 }, (_, i) => `line ${i} ${'x'.repeat(40)}`).join('\n');
    const msg = replyMessage({ threadId: T1, link: '', text: long }, pr, null)!;
    expect(msg.length).toBeLessThanOrEqual(2000);
    expect(msg.endsWith('…')).toBe(true);
    expect(fitToLimit('short')).toBe('short');
  });
});

describe('postReplies', () => {
  it('posts into each forum post through the webhook, never pinging anyone', async () => {
    const fetchFn = vi.fn(async () => new Response('{}', { status: 200 }));
    const replies = plannedReplies(pr);
    const res = await postReplies('https://discord.com/api/webhooks/1/abc', replies, fetchFn as unknown as typeof fetch);
    expect(res.failed).toEqual([]);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://discord.com/api/webhooks/1/abc?thread_id=${T1}&wait=true`);
    expect(JSON.parse(init.body as string).allowed_mentions).toEqual({ parse: [] });
  });

  it('keeps going after a failed post and reports it', async () => {
    let n = 0;
    const fetchFn = vi.fn(async () => (n++ === 0 ? new Response('Unknown Channel', { status: 404 }) : new Response('{}')));
    const res = await postReplies('https://discord.com/api/webhooks/1/abc', plannedReplies(pr), fetchFn as unknown as typeof fetch);
    expect(res.posted.map((r) => r.threadId)).toEqual([T2]);
    expect(res.failed[0]!.error).toMatch(/404/);
  });

  it('keeps an existing query string on the webhook URL', () => {
    expect(threadWebhookUrl('https://discord.com/api/webhooks/1/abc?x=1', T1)).toBe(
      `https://discord.com/api/webhooks/1/abc?x=1&thread_id=${T1}&wait=true`,
    );
  });
});

describe('no pull requests in Discord (owner, 2027-01-01)', () => {
  it('leaves out links and numbers of pull requests', () => {
    const body = '## Patch notes\n- New pets (PR #70), see https://github.com/og-hero-sim/og-simulator/pull/70';
    const said = plannedReplies({ number: 70, title: 'x', body: `## Suggestions\n- https://discord.com/channels/11111/22222\n${body}` }).map((r) => r.content).join('\n');
    expect(said).toContain('New pets (an update)');
    expect(said).not.toMatch(/github|70/);
  });

  it('also "PR: 70" and every number of a list', () => {
    const body = '## Patch notes\n- New pets (PR: 70)\n- New items (PRs 70 and 71)\n- New heroes (PRs #70, #71 and #72)\n- PR 70, 3 new traits\n- PR #70 and 5 new modes';
    const said = plannedReplies({ number: 70, title: 'x', body: `## Suggestions\n- https://discord.com/channels/11111/22222\n${body}` }).map((r) => r.content).join('\n');
    for (const what of ['pets', 'items', 'heroes']) expect(said).toContain(`New ${what} (an update)`);
    for (const line of ['an update, 3 new traits', 'an update and 5 new modes']) expect(said).toContain(line);
    expect(said).not.toMatch(/7[012]/);
  });
});
