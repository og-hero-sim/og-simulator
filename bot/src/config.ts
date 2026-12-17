/** Loads bot/config.yaml (the bot's rules) and checks it. Secrets never live here: see env.ts. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { z } from 'zod';

const Range = z.tuple([z.number(), z.number()]);
const ToBottom = z.tuple([z.number(), z.union([z.number(), z.literal('bottom')])]);
const Region = z.object({ x: Range, y: ToBottom });
export type Region = z.infer<typeof Region>;

export const ConfigSchema = z.object({
  chapters: z.object({
    first: z.number().int().positive(),
    last: z.number().int().positive(),
    normal_waves: z.number().int().positive(),
    tutorial: z.object({ chapters: z.array(z.number().int()), waves: z.number().int().positive() }),
    boss_rush: z.object({ chapters: z.array(z.number().int()), every: z.number().int().positive(), from: z.number().int(), waves: z.number().int().positive() }),
    gauntlet: z.object({ chapters: z.array(z.number().int()), burst: z.number().int().positive() }),
    boss_waves: z.object({ every: z.number().int().positive(), tutorial: z.array(z.number().int()) }),
    cycles: z.array(z.object({ from: z.number().int(), to: z.number().int(), length: z.number().int().positive() })),
  }),
  crops: z.object({
    enemy: Region,
    name: Region,
    card: Region,
    trait_icons: z.object({ first: Range, step: z.number(), size: z.number().positive(), max: z.number().int().positive() }),
    battle_header: Region,
    result_header: Region,
    result_power: Region,
  }),
  classify: z.object({
    card_region: Region,
    card_min_std: z.number(),
    banner_region: Region,
    banner_min_mean: z.number(),
  }),
  claude: z.object({
    model: z.string().min(1),
    max_tokens: z.number().int().positive(),
    fallbacks: z.boolean(),
    price_in: z.number().nonnegative(),
    price_out: z.number().nonnegative(),
    price_cache_read: z.number().nonnegative(),
    price_cache_write: z.number().nonnegative(),
  }),
  enemy_atk_per_power: z.number().positive(),
  discord: z.object({
    listing_title: z.string(),
    step_label: z.string(),
    after_done: z.enum(['delete', 'archive']),
    close_after_min: z.number().nonnegative(),
    cancel_close_sec: z.number().nonnegative(),
    max_open_per_player: z.number().int().positive(),
    idle_close_hours: z.number().positive(),
  }),
  site: z.string().url(),
  export: z.object({
    repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/),
    base: z.string(),
    path: z.string(),
    every_hours: z.number().positive(),
    assignee: z.string().optional(),
  }),
  suggestions: z.object({
    reviewer_ids: z.array(z.string().regex(/^\d{5,25}$/)),
    handled_emoji: z.string().min(1),
    max_per_run: z.number().int().min(1).max(40),
    model: z.string().min(1),
    effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']),
    max_tokens: z.number().int().positive(),
    price_in: z.number().nonnegative(),
    price_out: z.number().nonnegative(),
    max_images: z.number().int().nonnegative(),
  }),
});
export type BotConfig = z.infer<typeof ConfigSchema>;

export const CONFIG_PATH = fileURLToPath(new URL('../config.yaml', import.meta.url));

export function parseConfig(text: string): BotConfig {
  return ConfigSchema.parse(parse(text));
}

export function loadConfig(path = CONFIG_PATH): BotConfig {
  return parseConfig(readFileSync(path, 'utf8'));
}
