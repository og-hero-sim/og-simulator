/** The ask-claude channel (owner, 2027-01-02): a "thinking" note under every message at once, and Claude woken to answer. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AskClaude, type Asked } from '../src/ask-claude';
import { loadConfig } from '../src/config';

const cfg = loadConfig().ask_claude;

function channel(o: { woken?: boolean; old?: Asked[] } = {}) {
  const notes: { to: string; content: string }[] = [];
  const wake = vi.fn();
  const msg = (id: string, more: Partial<Asked> = {}): Asked => ({
    id, channelId: cfg.channel_id, system: false, author: { id: '55', bot: false }, createdTimestamp: Date.now(), content: 'Is Broom good?',
    reply: async (m) => void notes.push({ to: id, content: m.content }), ...more,
  });
  const ask = new AskClaude({ cfg, wake: o.woken === false ? null : wake, latest: async () => o.old ?? [] });
  return { ask, msg, notes, wake };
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

  it('leaves other channels and bots alone', async () => {
    const { ask, msg, notes, wake } = channel();
    expect(await ask.onMessage(msg('1', { channelId: '12345' }))).toBe(false);
    expect(await ask.onMessage(msg('2', { author: { id: '1', bot: true } }))).toBe(true);
    expect(notes).toEqual([]);
    expect(wake).not.toHaveBeenCalled();
  });

  it('still gives the note when Claude can only come by later', async () => {
    const slow = channel({ woken: false });
    await slow.ask.onMessage(slow.msg('1'));
    expect(slow.notes[0]!.content).toContain(cfg.thinking_slow);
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
});
