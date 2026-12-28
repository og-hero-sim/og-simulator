import type { Bot } from '../src/discord';
import type { Reading, WireReading } from '../src/extract';

export const EMPTY_READING: Reading = { chapter: null, wave: null, wave_total: null, chapter_name: null, monsters: [], items: [], problems: [] };

/** A stand-in for the Anthropic client: returns `reading` and records the requests. */
export function fakeClaude(reading: Reading | null | Reading[], stop: string = 'end_turn') {
  const calls: unknown[] = [];
  const next = (): Reading | null => (Array.isArray(reading) ? reading[Math.min(calls.length - 1, reading.length - 1)]! : reading);
  const client = {
    beta: {
      messages: {
        parse: async (params: unknown) => {
          calls.push(params);
          const r = next();
          return { stop_reason: stop, parsed_output: r ? toWire(r) : null, usage: { input_tokens: 6000, output_tokens: 1500, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } };
        },
      },
    },
  };
  return { client: client as never, calls };
}

/** What Claude actually sends back: "" / 0 / -1 instead of null (see WireSchema). */
export function toWire(r: Reading): WireReading {
  const s = (x: string | null) => x ?? '';
  const n = (x: number | null) => x ?? -1;
  return {
    chapter: r.chapter ?? 0,
    wave: r.wave ?? 0,
    wave_total: r.wave_total ?? 0,
    chapter_name: s(r.chapter_name),
    monsters: r.monsters.map((m) => ({ ...m, hp: s(m.hp), power: s(m.power), traits: m.traits.map((t) => ({ name: s(t.name), tooltip: s(t.tooltip) })) })),
    items: r.items.map((i) => ({ ...i, rarity: s(i.rarity), damage: s(i.damage), cooldown: n(i.cooldown), accuracy: n(i.accuracy), crit_chance: n(i.crit_chance), hits: n(i.hits), block: s(i.block), uses_per_battle: n(i.uses_per_battle), effect_text: s(i.effect_text), unclear: s(i.unclear) })),
    problems: r.problems,
  };
}

/** Runs a slash command: `slash(bot, mod, 'credit post', { post: '1', player: '2' })`. The answer goes to the channel's `send`. */
export async function slash(bot: Bot, channel: { id: string; send: (m: never) => Promise<unknown> }, command: string, opts: Record<string, string> = {}, o: { user?: string; expired?: boolean } = {}) {
  const [name, sub] = command.split(' ');
  const boxes = Object.entries(opts).map(([k, value]) => ({ name: k, value }));
  const seen = { deferred: false, private: [] as string[], modal: null as unknown };
  await bot.onCommand({
    commandName: name,
    options: { getSubcommand: () => sub ?? null, data: sub ? [{ name: sub, options: boxes }] : boxes },
    user: { id: o.user ?? 'owner', username: 'boss' },
    channelId: channel.id,
    channel,
    deferReply: async () => void (seen.deferred = true),
    editReply: async (m: never) => {
      if (!seen.deferred) throw new Error('Not deferred');
      if (o.expired) throw new Error('Invalid Webhook Token');
      return channel.send(m);
    },
    reply: async (m: { content: string }) => void seen.private.push(m.content),
    showModal: async (m: unknown) => void (seen.modal = m),
  } as never);
  return seen;
}
