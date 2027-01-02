/** The ask-claude channel (owner, 2027-01-02): a "thinking" note under every message at once, and Claude woken to answer. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AskClaude, type Asked, wakeBy } from '../src/ask-claude';
import { loadConfig } from '../src/config';

const cfg = loadConfig().ask_claude;

function channel(o: { woken?: boolean; wake?: () => Promise<void>; old?: Asked[] } = {}) {
  const notes: { to: string; content: string }[] = [];
  const problems: string[] = [];
  const wake = vi.fn(o.wake ?? (async () => {}));
  const msg = (id: string, more: Partial<Asked> = {}): Asked => ({
    id, channelId: cfg.channel_id, system: false, author: { id: '55', bot: false }, createdTimestamp: Date.now(), content: 'Is Broom good?',
    reply: async (m) => void notes.push({ to: id, content: m.content }), ...more,
  });
  const ask = new AskClaude({ cfg, wake: o.woken === false ? null : wake, latest: async () => o.old ?? [], problem: async (e) => void problems.push((e as Error).message) });
  return { ask, msg, notes, problems, wake };
}

describe('the ask-claude channel', () => {
  beforeEach(() => void vi.useFakeTimers({ now: Date.UTC(2027, 0, 2) }));
  afterEach(() => void vi.useRealTimers());

  it('says at once that Claude is thinking, under every message, and wakes Claude', async () => {
    const { ask, msg, notes, wake } = channel();
    expect(await ask.onMessage(msg('1'))).toBe(true);
    expect(notes).toEqual([{ to: '1', content: `${cfg.mark} ${cfg.thinking}` }]);
    expect(wake).toHaveBeenCalledTimes(1);
  });

  it('wakes Claude once more for everything that came soon after', async () => {
    const { ask, msg, notes, wake } = channel();
    for (const id of ['1', '2', '3']) await ask.onMessage(msg(id));
    expect(notes.map((n) => n.to)).toEqual(['1', '2', '3']);
    expect(wake).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(cfg.wake_every_s * 1000);
    expect(wake).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(wake).toHaveBeenCalledTimes(2);
  });

  it('leaves other channels and bots alone', async () => {
    const { ask, msg, notes, wake } = channel();
    expect(await ask.onMessage(msg('1', { channelId: '12345' }))).toBe(false);
    expect(await ask.onMessage(msg('2', { author: { id: '1', bot: true } }))).toBe(true);
    expect(notes).toEqual([]);
    expect(wake).not.toHaveBeenCalled();
  });

  it('still gives the note when Claude can only come by later, or waking fails', async () => {
    const slow = channel({ woken: false });
    await slow.ask.onMessage(slow.msg('1'));
    expect(slow.notes[0]!.content).toContain(cfg.thinking_slow);
    const broken = channel({ wake: async () => { throw new Error('no'); } });
    await broken.ask.onMessage(broken.msg('1'));
    await vi.advanceTimersByTimeAsync(0);
    expect(broken.notes).toHaveLength(1);
    expect(broken.problems).toEqual(['no']);
  });

  it('after a restart, finds the messages nobody answered', async () => {
    const old: Asked[] = [];
    const { ask, msg, notes, wake } = channel({ old });
    const us = { id: '1', bot: true };
    old.push(msg('5'), msg('4'), msg('3', { author: us, reference: { messageId: '2' } }), msg('2'), msg('1', { createdTimestamp: Date.now() - 48 * 3_600_000 }));
    await ask.catchUp();
    expect(notes.map((n) => n.to).sort()).toEqual(['4', '5']);
    expect(wake).toHaveBeenCalledTimes(1);
  });

  it("never sends the players' words along when it wakes Claude", async () => {
    const calls: [string, RequestInit][] = [];
    const wake = wakeBy('https://api.anthropic.com/x/fire', 'sk-ant-test', (async (u: string, i: RequestInit) => { calls.push([u, i]); return new Response('{}', { status: calls.length > 1 ? 429 : 200 }); }) as typeof fetch);
    await wake();
    expect(calls[0]![0]).toBe('https://api.anthropic.com/x/fire');
    expect(calls[0]![1].headers).toMatchObject({ Authorization: 'Bearer sk-ant-test' });
    expect(calls[0]![1].body).toBe(JSON.stringify({ text: 'There are new messages in the ask-claude channel.' }));
    await expect(wake()).rejects.toThrow('429');
  });
});
