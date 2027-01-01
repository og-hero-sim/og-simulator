/** Nothing the bot says in Discord shows a pull request (owner, 2027-01-01: "dont post my pull requests in discord"). */
import { Client } from 'discord.js';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { keepPullsOut, withoutPulls } from '../src/no-pulls';

const LINK = 'https://github.com/og-hero-sim/og-simulator/pull/70';

describe('no pull requests in Discord', () => {
  it('takes out links and numbers, and leaves the rest alone', () => {
    expect(withoutPulls(`4 top arena builds wait: <${LINK}>`)).toBe('4 top arena builds wait: (link removed)');
    for (const t of [LINK, `[this](${LINK}/files)`, 'https://github.com/a/b/compare/main...x?quick_pull=1', 'https://github.com/a/b/pulls', 'https://api.github.com/repos/a/b/pulls/70', 'github.com/a/b/pull/70', 'PR 70', 'PR #70', 'pull request number 70', 'Pull Request 70'])
      expect(withoutPulls(t), t).not.toMatch(/github|70/);
    const fine = 'Sprint 12: 3 PRs, https://og-hero-sim.github.io/og-simulator/#puzzle=OGL1.x and https://github.com/og-hero-sim/og-simulator';
    expect(withoutPulls(fine)).toBe(fine);
  });

  it('cleans what discord.js really sends: text, embeds and buttons', async () => {
    const bodies: string[] = [];
    const client = new Client({
      intents: [],
      rest: { makeRequest: async (_url, init) => (bodies.push(String(init.body)), new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }) as never) },
    });
    client.rest.setToken('x');
    keepPullsOut(client.rest);
    await client.rest.post('/channels/1/messages', { body: { content: `New: ${LINK}`, flags: 64, embeds: [{ title: 'PR #70', url: 'https://example.com' }], components: [{ type: 1, components: [{ type: 2, label: LINK }] }] } });
    await client.rest.patch('/webhooks/1/x/messages/@original', { body: { content: LINK } });
    expect(JSON.parse(bodies[0]!)).toEqual({ content: 'New: (link removed)', flags: 64, embeds: [{ title: 'an update', url: 'https://example.com' }], components: [{ type: 1, components: [{ type: 2, label: '(link removed)' }] }] });
    expect(JSON.parse(bodies[1]!)).toEqual({ content: '(link removed)' });
  });

  it('the running bot has it switched on', () => {
    expect(readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')).toMatch(/^ {2}keepPullsOut\(client\.rest\);$/m);
  });
});
