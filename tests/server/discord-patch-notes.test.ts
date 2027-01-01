/** Posting merged PRs' patch notes to Discord (tools/discord-patch-notes.ts, 2026-12-12). */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  allowedMentions,
  buildMessages,
  extractPatchNotes,
  messagesForPullRequest,
  postToDiscord,
  versionNumber,
} from '../../tools/discord-patch-notes';

const FENCE = '```';

describe('extractPatchNotes', () => {
  it('takes the code block from the Patch notes section', () => {
    const body = [
      '## What',
      '- Engine change',
      '',
      '## Patch notes',
      `${FENCE}text`,
      '**New:** Build codes',
      '- Paste a code to load a build',
      FENCE,
      '',
      '## Tests',
      '- all green',
    ].join('\n');
    expect(extractPatchNotes(body)).toBe('**New:** Build codes\n- Paste a code to load a build');
  });

  it('uses the plain section text when there is no code block, and stops at the next heading', () => {
    const body = '### Patch Notes\n\n- Faster battles\n- New pets\n\n### Tests\n- ok';
    expect(extractPatchNotes(body)).toBe('- Faster battles\n- New pets');
  });

  it('keeps # lines inside the code block', () => {
    const body = `## Patch notes\n${FENCE}\n# Big update\n- one\n${FENCE}`;
    expect(extractPatchNotes(body)).toBe('# Big update\n- one');
  });

  it('returns null with no section, an empty block, or only the template comment', () => {
    expect(extractPatchNotes(null)).toBeNull();
    expect(extractPatchNotes('## What\n- stuff')).toBeNull();
    expect(extractPatchNotes(`## Patch notes\n<!-- write notes here -->\n${FENCE}text\n${FENCE}\n`)).toBeNull();
    expect(extractPatchNotes('## Patch notes\n\n## Tests')).toBeNull();
  });

  it('handles Windows line endings', () => {
    expect(extractPatchNotes('## Patch notes\r\n- a\r\n- b\r\n')).toBe('- a\n- b');
  });
});

describe('buildMessages', () => {
  it('fits short notes in one message under the header', () => {
    expect(buildMessages('- a\n- b', 'HEADER')).toEqual(['HEADER\n- a\n- b']);
  });

  it('splits long notes between lines, every message within the limit', () => {
    const notes = Array.from({ length: 300 }, (_, i) => `- change number ${i}`).join('\n');
    const messages = buildMessages(notes, 'HEADER');
    expect(messages.length).toBeGreaterThan(1);
    for (const m of messages) expect(m.length).toBeLessThanOrEqual(2000);
    expect(messages.join('\n')).toBe(`HEADER\n${notes}`);
  });

  it('cuts a single line longer than the limit', () => {
    const messages = buildMessages('x'.repeat(25), 'H', 10);
    for (const m of messages) expect(m.length).toBeLessThanOrEqual(10);
    expect(messages.join('')).toBe(`H${'x'.repeat(25)}`);
  });
});

describe('messagesForPullRequest', () => {
  it('adds a dated header', () => {
    const msgs = messagesForPullRequest({
      number: 3,
      title: 't',
      body: '## Patch notes\n- New footer',
      merged_at: '2026-12-12T03:00:00Z',
    });
    expect(msgs).toEqual(['## 📢 Patch notes · 12 Dec 2026\n- New footer']);
  });

  it('puts the version number in the header', () => {
    const pr = { number: 3, title: 't', body: '## Patch notes\n- New footer', merged_at: '2026-12-30T03:00:00Z' };
    expect(messagesForPullRequest(pr, 47)).toEqual(['## 📢 Patch notes · v47 · 30 Dec 2026\n- New footer']);
  });

  it('posts nothing for a PR without notes', () => {
    expect(messagesForPullRequest({ number: 4, title: 't', body: 'no notes' })).toEqual([]);
  });
});

describe('postToDiscord', () => {
  it('posts each message in order with mentions disabled', async () => {
    const fetchFn = vi.fn(async () => new Response(null, { status: 204 }));
    await postToDiscord('https://discord.test/hook', ['one', 'two'], fetchFn as unknown as typeof fetch);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    const calls = fetchFn.mock.calls as unknown as [string, RequestInit][];
    const bodies = calls.map(([, init]) => JSON.parse(String(init.body)));
    expect(bodies).toEqual([
      { content: 'one', allowed_mentions: { parse: [] } },
      { content: 'two', allowed_mentions: { parse: [] } },
    ]);
  });

  it('waits and retries when rate limited, and throws on other errors', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ retry_after: 0.01 }), { status: 429 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response('bad', { status: 400, statusText: 'Bad Request' }));
    await postToDiscord('https://discord.test/hook', ['one'], fetchFn as unknown as typeof fetch);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    await expect(postToDiscord('https://discord.test/hook', ['two'], fetchFn as unknown as typeof fetch)).rejects.toThrow(/400/);
  });
});

describe('allowedMentions', () => {
  it('lets the notes ping users written as <@id>, never everyone or roles', () => {
    expect(allowedMentions('thanks <@226667891414663168> and <@!226667891414663168>! @everyone <@&123456789>')).toEqual({ parse: [], users: ['226667891414663168'] });
    expect(allowedMentions('no pings @here')).toEqual({ parse: [] });
  });
});

describe('versionNumber', () => {
  it('goes up by one for each merged pull request, however many commits it has', () => {
    const dir = mkdtempSync(join(tmpdir(), 'og-version-'));
    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    try {
      git('init', '-b', 'main');
      git('commit', '--allow-empty', '-m', 'first');
      const merge = (name: string, commits: number) => {
        git('checkout', '-b', name);
        for (let i = 0; i < commits; i++) git('commit', '--allow-empty', '-m', `${name} ${i}`);
        git('checkout', 'main');
        git('merge', '--no-ff', '-m', `Merge ${name}`, name);
        return git('rev-parse', 'HEAD');
      };
      const a = merge('a', 3);
      const b = merge('b', 1);
      expect([versionNumber(a, dir), versionNumber(b, dir)]).toEqual([2, 3]);
      expect(versionNumber('HEAD', dir)).toBe(3);
      expect(versionNumber('no-such-commit', dir)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('has the whole history to count in both workflows', () => {
    for (const file of ['deploy.yml', 'discord-patch-notes.yml'])
      expect(readFileSync(`.github/workflows/${file}`, 'utf8'), file).toMatch(/actions\/checkout@v4\n\s+with:\n(?:(?!\s+- ).*\n)*?\s+fetch-depth: 0/);
  });
});

describe('no pull requests in Discord (owner, 2027-01-01)', () => {
  it('leaves out links and numbers of pull requests', () => {
    const body = '## Patch notes\n- New pets (PR #70), see https://github.com/og-hero-sim/og-simulator/pull/70';
    const said = messagesForPullRequest({ number: 70, title: 'x', body, merged_at: null }).join('\n');
    expect(said).toContain('New pets (an update)');
    expect(said).not.toMatch(/github|70/);
  });

  it('also "PR: 70" and every number of a list', () => {
    const body = '## Patch notes\n- New pets (PR: 70)\n- New items (PRs 70 and 71)\n- New heroes (PRs #70, #71 and #72)\n- PR 70, 3 new traits\n- PR #70 and 5 new modes';
    const said = messagesForPullRequest({ number: 70, title: 'x', body, merged_at: null }).join('\n');
    for (const what of ['pets', 'items', 'heroes']) expect(said).toContain(`New ${what} (an update)`);
    for (const line of ['an update, 3 new traits', 'an update and 5 new modes']) expect(said).toContain(line);
    expect(said).not.toMatch(/7[012]/);
  });
});
