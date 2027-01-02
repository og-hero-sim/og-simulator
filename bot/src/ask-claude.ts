/**
 * The ask-claude channel (owner, 2027-01-02: "Make sure every message in the channel is answered, and reply instantly that youre
 * thinking, the give the actual response when its ready"). The bot only says at once that Claude is thinking, and wakes Claude.
 * The answer comes from a Claude session with tools/ask-claude/channel.ts, which replies to the message and takes the
 * "thinking" note away. Who may write there is set by the channel's role in Discord.
 */
import type { BotConfig } from './config';

type AskConfig = BotConfig['ask_claude'];
/** The parts of a Discord message this needs (a stand-in in the tests). */
export interface Asked {
  id: string;
  channelId: string;
  system: boolean;
  author: { id: string; bot: boolean };
  createdTimestamp: number;
  content: string;
  reference?: { messageId?: string } | null;
  reply(m: { content: string; allowedMentions: { parse: []; repliedUser: boolean } }): Promise<unknown>;
}

interface AskDeps {
  cfg: AskConfig;
  /** Where to knock to wake Claude. null: not set up, so Claude only comes by on its schedule. */
  wake: (() => Promise<void>) | null;
  /** The newest messages of the channel. */
  latest: () => Promise<Asked[]>;
  problem: (e: unknown) => Promise<unknown>;
  now?: () => number;
}

/**
 * Starts the scheduled task Claude answers from. The players' words are never in the request: Claude reads them from Discord,
 * marked as what players wrote.
 */
export const wakeBy = (url: string, token: string, fetchFn: typeof fetch = fetch) => async (): Promise<void> => {
  const res = await fetchFn(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'anthropic-version': '2026-10-21', 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'There are new messages in the ask-claude channel.' }),
  });
  if (!res.ok) throw new Error(`Waking Claude failed (${res.status}).`);
};

export class AskClaude {
  private lastWake = -Infinity;
  private timer: NodeJS.Timeout | null = null;

  constructor(private d: AskDeps) {}

  private now = () => (this.d.now ?? Date.now)();

  /** A message arrived: true when it's in the channel. */
  async onMessage(m: Asked): Promise<boolean> {
    if (m.channelId !== this.d.cfg.channel_id) return false;
    if (m.author.bot || m.system) return true;
    this.wakeSoon();
    await this.think(m);
    return true;
  }

  private think = (m: Asked) => m.reply({ content: `${this.d.cfg.mark} ${this.d.wake ? this.d.cfg.thinking : this.d.cfg.thinking_slow}`, allowedMentions: { parse: [], repliedUser: false } });

  /** Messages sent while the bot was off: those without any answer yet get their note now. */
  async catchUp(): Promise<void> {
    const all = await this.d.latest();
    const answered = new Set(all.filter((m) => m.author.bot).map((m) => m.reference?.messageId));
    const missed = all.filter((m) => !m.author.bot && !m.system && !answered.has(m.id) && this.now() - m.createdTimestamp < this.d.cfg.catch_up_hours * 3_600_000);
    if (!missed.length) return;
    this.wakeSoon();
    for (const m of missed.sort((a, b) => a.createdTimestamp - b.createdTimestamp)) await this.think(m);
  }

  /** Wakes Claude now, or as soon as it's allowed again: one visit answers everything that's waiting. */
  private wakeSoon(): void {
    if (!this.d.wake || this.timer) return;
    const wait = this.lastWake + this.d.cfg.wake_every_s * 1000 - this.now();
    if (wait <= 0) return void this.wakeNow();
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.wakeNow();
    }, wait);
  }

  private async wakeNow(): Promise<void> {
    this.lastWake = this.now();
    try {
      await this.d.wake!();
    } catch (e) {
      await this.d.problem(e);
    }
  }
}
