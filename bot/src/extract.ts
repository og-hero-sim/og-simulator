/**
 * The Claude step: send the crops, get back a structured reading of the monster(s) and items. Uses the Claude API
 * (billed per token from the bot's own API key), never anyone's chat subscription.
 */
import type Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import * as z from 'zod/v4';
import type { BotConfig } from './config';
import type { Shot } from './images';

/*
 * What Claude fills in. Claude's structured output allows at most 16 optional (nullable / union) fields in one
 * schema, so this has none: an empty string means "not shown" for text, and 0 (chapter, wave) or -1 (other numbers)
 * means "not shown" for numbers. fromWire turns those back into nulls (the Reading type below).
 */
const NONE_NUM = 'Use -1 if it is not shown.';
const NONE_STR = 'Use "" if it is not shown.';
export const WireSchema = z.object({
  chapter: z.number().int().describe('Chapter number from a header. Use 0 if no header was sent.'),
  wave: z.number().int().describe('Current wave (the left number of "1/12"). Use 0 if not shown.'),
  wave_total: z.number().int().describe('Total waves (the right number of "1/12"). Use 0 if not shown.'),
  chapter_name: z.string().describe(NONE_STR),
  monsters: z.array(
    z.object({
      name: z.string().describe('Exactly as written on the name banner, or "" if no banner was readable.'),
      hp: z.string().describe(`HP as shown on the heart badge, e.g. "45.84M" or "125". ${NONE_STR}`),
      power: z.string().describe(`Combat power as shown under the name on an after-battle screen, e.g. "5.14M". ${NONE_STR}`),
      screenshots: z.array(z.number().int()).describe('Numbers of the screenshots that show this monster.'),
      traits: z
        .array(z.object({ name: z.string(), tooltip: z.string() }))
        .describe('One entry per trait icon, left to right. name: from the list if the tooltip matches one, else "". tooltip: its text if open, else "".'),
      bag: z
        .array(z.object({ item: z.string().describe('Item name, or "?" if unknown. Junk items are not listed.'), cells: z.array(z.string()).describe('Bag cells it covers, A1 = top-left, F5 = bottom-right.') }))
        .describe('Every item in the 6×5 bag.'),
    }),
  ),
  items: z.array(
    z.object({
      name: z.string(),
      screenshot: z.number().int(),
      rarity: z.string().describe(NONE_STR),
      damage: z.string().describe(`Damage number as shown, e.g. "85.4K". ${NONE_STR}`),
      cooldown: z.number().describe(`Seconds. ${NONE_NUM}`),
      accuracy: z.number().describe(`Percent. ${NONE_NUM}`),
      crit_chance: z.number().describe(`Percent. ${NONE_NUM}`),
      hits: z.number().describe(NONE_NUM),
      block: z.string().describe(`Block number as shown, if the card gives Block. ${NONE_STR}`),
      uses_per_battle: z.number().describe(NONE_NUM),
      tags: z.array(z.string()).describe('Tag words on the card, lower case.'),
      effect_text: z.string().describe(`The card text, word for word. ${NONE_STR}`),
      unclear: z
        .string()
        .describe('If the text is confusing, ambiguous, looks mistranslated or garbled, or an icon stands in for a word, say why in one short sentence. Otherwise "". An icon in front of a word (When Hit, Weapon, Freeze …) is the game\'s normal style: never a reason.'),
    }),
  ),
  problems: z.array(z.string()).describe('Anything unreadable, cut off, missing or contradictory, in short plain sentences for the player.'),
});
export type WireReading = z.infer<typeof WireSchema>;

/** The reading the rest of the bot uses: "not shown" is null. */
export interface Reading {
  chapter: number | null;
  wave: number | null;
  wave_total: number | null;
  chapter_name: string | null;
  monsters: {
    name: string;
    hp: string | null;
    power: string | null;
    screenshots: number[];
    traits: { name: string | null; tooltip: string | null }[];
    bag: { item: string; cells: string[] }[];
  }[];
  items: {
    name: string;
    screenshot: number;
    rarity: string | null;
    damage: string | null;
    cooldown: number | null;
    accuracy: number | null;
    crit_chance: number | null;
    hits: number | null;
    block: string | null;
    uses_per_battle: number | null;
    tags: string[];
    effect_text: string | null;
    unclear: string | null;
  }[];
  problems: string[];
}

const str = (s: string) => (s.trim() ? s : null);
const pos = (n: number) => (n > 0 ? n : null);
const num = (n: number) => (n >= 0 ? n : null);

export function fromWire(w: WireReading): Reading {
  return {
    chapter: pos(w.chapter),
    wave: pos(w.wave),
    wave_total: pos(w.wave_total),
    chapter_name: str(w.chapter_name),
    monsters: w.monsters.map((m) => ({ ...m, hp: str(m.hp), power: str(m.power), traits: m.traits.map((t) => ({ name: str(t.name), tooltip: str(t.tooltip) })) })),
    items: w.items.map((i) => ({
      ...i,
      rarity: str(i.rarity),
      damage: str(i.damage),
      cooldown: num(i.cooldown),
      accuracy: num(i.accuracy),
      crit_chance: num(i.crit_chance),
      hits: num(i.hits),
      block: str(i.block),
      uses_per_battle: num(i.uses_per_battle),
      effect_text: str(i.effect_text),
      unclear: str(i.unclear),
    })),
    problems: w.problems,
  };
}


export interface ReadContext {
  gauntlet: boolean;
  junk: number | null;
  traitNames: readonly string[];
  /** What the player said was wrong with an earlier reading. */
  notes?: readonly string[];
}

export const SYSTEM_PROMPT = `You read screenshots from the mobile game Overgeared Hero for a fan-made battle simulator.
The pictures are crops the bot cut from players' phone screenshots, each labelled with its screenshot number and what it shows:
- chapter and wave header: chapter number and name, and the wave as "current/total".
- enemy screen: the enemy's trait icons (top left, left to right), its HP on the heart badge (top right) and its 6 wide × 5 tall bag. A tooltip may cover the name banner; read its text as the description of the trait icon it points at.
- monster name banner: the monster's name and HP badge.
- item card: one item of the enemy's bag. Read every number and line exactly as shown. Several cards can be the same item (players tap every copy).
- the bag while that item is tapped: comes with every item card; the outlined item is the one the card describes.
- names and combat power: after a battle; the player is on the left, the enemy on the right. Use only the enemy's (right) power.
Rules:
- Copy names and text exactly, including odd spelling. Never correct or translate. If item text is confusing or looks mistranslated, say why in "unclear" (a person checks it). Icons in front of words (trigger words, stats, statuses) are the game's normal style: leave those out of "unclear" and copy the text without them.
- Numbers: copy what is shown ("45.84M", "85.4K"). Never guess a number you can't read: leave it as not shown ("" or -1) and add a problem.
- Bag cells: columns A-F left to right, rows 1-5 top to bottom. List every cell an item covers. Leave junk items (items with no card) out of the bag list entirely: the player gives their count and the bot places them.
- An item card's label may say where the tapped item is (the game outlines it in white in the bag; the bot measured it). Trust those cells: that card's item covers them, so same-looking items are told apart by these positions, not guessed.
- A gauntlet submission can show up to 4 different monsters; list each once, in the order of the screenshots.
- Problems are shown to the player who sent the screenshots, in plain everyday words: say what is missing and which screenshot to send. Never say "card": say "a screenshot of <item> (tap it in the enemy bag)".`;

/** The request the bot sends (pure, so it can be tested without the network). */
export function buildRequest(cfg: BotConfig, shots: readonly Shot[], ctx: ReadContext) {
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  for (const s of shots) {
    for (const c of s.crops) {
      content.push({ type: 'text', text: c.label });
      content.push({ type: 'image', source: { type: 'base64', media_type: 'image/png', data: c.png.toString('base64') } });
    }
  }
  const cards = shots.filter((s) => s.kind === 'card').map((s) => s.n);
  const notes = [
    ...(cards.length ? [`Item cards were sent (screenshot${cards.length > 1 ? 's' : ''} ${cards.join(', ')}): give one "items" entry per card, also when two cards show the same item, and name the bag items from them.`] : []),
    ctx.gauntlet ? 'This is a gauntlet (1-minute stage): 4 monsters per line (a row of 4 waves on the wave map), the 4th is a boss.' : 'This is one monster.',
    ...(ctx.notes?.length ? [`The player says an earlier reading was wrong: ${ctx.notes.map((n) => JSON.stringify(n)).join(' ')}`] : []),
  ];
  content.push({ type: 'text', text: notes.join('\n') });
  return {
    model: cfg.claude.model,
    max_tokens: cfg.claude.max_tokens,
    // The instructions and trait list are the same for every submission, so they're cached (5 minutes);
    // only the screenshots and notes after them are new each time.
    system: [{ type: 'text' as const, text: `${SYSTEM_PROMPT}\n\nKnown trait names: ${ctx.traitNames.join(', ')}.`, cache_control: { type: 'ephemeral' as const } }],
    messages: [{ role: 'user' as const, content }],
    output_config: { format: betaZodOutputFormat(WireSchema) },
    ...(cfg.claude.fallbacks ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
  };
}

/** Token counts from one call. `input` is the uncached part only. */
export interface Usage {
  /** The model that answered (differs from the config when the fallback stepped in). */
  model: string;
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
}

export interface ReadResult {
  reading: Reading | null;
  /** Why there's no reading (declined, cut off), in words for the log. */
  error?: string;
  usage: Usage;
}

/** Calls Claude. `client` is an Anthropic client (or a stand-in in tests). */
export async function readShots(client: Pick<Anthropic, 'beta'>, cfg: BotConfig, shots: readonly Shot[], ctx: ReadContext): Promise<ReadResult> {
  const msg = await client.beta.messages.parse(buildRequest(cfg, shots, ctx));
  const usage: Usage = {
    model: (msg as { model?: string }).model ?? cfg.claude.model,
    input: msg.usage.input_tokens,
    cacheRead: msg.usage.cache_read_input_tokens ?? 0,
    cacheWrite: msg.usage.cache_creation_input_tokens ?? 0,
    output: msg.usage.output_tokens,
  };
  if (msg.stop_reason === 'refusal') return { reading: null, error: 'Claude declined to read these pictures.', usage };
  if (msg.stop_reason === 'max_tokens') return { reading: null, error: 'The reading was cut off (max_tokens).', usage };
  return { reading: msg.parsed_output ? fromWire(msg.parsed_output) : null, error: msg.parsed_output ? undefined : 'No reading came back.', usage };
}

/** Dollars for one call: cache reads and writes have their own prices. */
export const costUsd = (cfg: BotConfig, u: Pick<Usage, 'input' | 'cacheRead' | 'cacheWrite' | 'output'>) =>
  (u.input * cfg.claude.price_in + u.cacheRead * cfg.claude.price_cache_read + u.cacheWrite * cfg.claude.price_cache_write + u.output * cfg.claude.price_out) / 1e6;
