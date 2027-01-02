/** Waking Claude (owner, 2027-01-02: "I want it to work instantly when a suggestion is posted"): for both places, not too often, without the players' words. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config';
import { Bot } from '../src/discord';
import { Store } from '../src/store';
import { creditLine } from '../src/suggested-by';
import { Waker, wakeBy, type WakePlace } from '../src/wake';

const cfg = loadConfig();
const everyS = cfg.claude_wake.every_s;

describe('waking Claude', () => {
  beforeEach(() => void vi.useFakeTimers({ now: Date.UTC(2027, 0, 2) }));
  afterEach(() => void vi.useRealTimers());

  it('at once, then once more for everything that came soon after, from both places', async () => {
    const wake = vi.fn(async (_: WakePlace[]) => {});
    const waker = new Waker({ wake, everyS, problem: async () => {} });
    waker.soon('suggestions');
    expect(wake.mock.calls).toEqual([[['suggestions']]]);
    waker.soon('suggestions');
    waker.soon('ask-claude');
    waker.soon('suggestions');
    await vi.advanceTimersByTimeAsync(everyS * 1000 - 1);
    expect(wake).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(wake.mock.calls[1]).toEqual([['suggestions', 'ask-claude']]);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(wake).toHaveBeenCalledTimes(2);
  });

  it('stays under the 30 an hour that are allowed', async () => {
    const wake = vi.fn(async () => {});
    const waker = new Waker({ wake, everyS, problem: async () => {} });
    for (let s = 0; s < 3600; s += 10) {
      waker.soon(s % 20 ? 'suggestions' : 'ask-claude');
      await vi.advanceTimersByTimeAsync(10_000);
    }
    expect(wake.mock.calls.length).toBeLessThanOrEqual(30);
  });

  it('says so when it fails, and tries again for the next message', async () => {
    const problems: string[] = [];
    const wake = vi.fn(async () => { throw new Error('no'); });
    const waker = new Waker({ wake, everyS, problem: async (e) => void problems.push((e as Error).message) });
    waker.soon('suggestions');
    await vi.advanceTimersByTimeAsync(everyS * 1000);
    waker.soon('suggestions');
    await vi.advanceTimersByTimeAsync(0);
    expect(problems).toEqual(['no', 'no']);
  });

  it("sends the place, never the players' words", async () => {
    const calls: [string, RequestInit][] = [];
    const wake = wakeBy('https://api.anthropic.com/x/fire', 'sk-ant-test', (async (u: string, i: RequestInit) => { calls.push([u, i]); return new Response('{}', { status: calls.length > 1 ? 429 : 200 }); }) as typeof fetch);
    await wake(['ask-claude', 'suggestions']);
    expect(calls[0]![0]).toBe('https://api.anthropic.com/x/fire');
    expect(calls[0]![1].headers).toMatchObject({ Authorization: 'Bearer sk-ant-test' });
    expect(calls[0]![1].body).toBe(JSON.stringify({ text: 'There is something new in: ask-claude, suggestions.' }));
    await expect(wake(['suggestions'])).rejects.toThrow('429');
  });
});

describe('the suggestions forum', () => {
  const say = async (m: object) => {
    const soon = vi.fn();
    const suggestionsForum = { id: 'forum', has: (c: { parentId?: string | null }) => c.parentId === 'forum' };
    const bot = new Bot({ cfg, store: new Store(), client: { user: { id: 'bot' } }, modChannelId: 'mod', listingChannelId: 'list', log: () => {}, suggestionsForum, waker: { soon } } as never);
    await bot.onMessage({ id: '1', channelId: 'p', channel: { id: 'p', parentId: 'forum' }, author: { id: '55', bot: false }, system: false, webhookId: null, content: 'Add a button', attachments: new Map(), ...m } as never);
    return soon.mock.calls;
  };
  it('a new post or reply wakes Claude', async () => {
    expect(await say({})).toEqual([['suggestions']]);
  });
  it('so does a post the bot made for a player, but only one of its own', async () => {
    const content = `${creditLine('Tocorn', '55')} in #ask-claude`;
    expect(await say({ author: { id: 'bot', bot: true }, content })).toEqual([['suggestions']]);
    expect(await say({ author: { id: 'other', bot: true }, content })).toEqual([]);
  });
  it('the bot itself, renamed posts and other channels do not', async () => {
    expect(await say({ author: { id: 'bot', bot: true } })).toEqual([]);
    expect(await say({ system: true })).toEqual([]);
    expect(await say({ channelId: 'x', channel: { id: 'x', parentId: 'other' } })).toEqual([]);
  });
});
