/** Loads bot/config.yaml (the bot's rules) and checks it. Secrets never live here: see env.ts. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { z } from 'zod';

const Range = z.tuple([z.number(), z.number()]);
const ToBottom = z.tuple([z.number(), z.union([z.number(), z.literal('bottom')])]);
const Region = z.object({ x: Range, y: ToBottom });
export type Region = z.infer<typeof Region>;

const ChannelText = z.object({ name: z.string().regex(/^[a-z0-9-]{1,100}$/), topic: z.string().max(1024), was: z.string().optional() });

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
    max_file_mb: z.number().positive(),
    done_emoji: z.string().min(1),
    leaderboard: z.object({ show: z.number().int().positive(), count_owner_thumb: z.boolean(), include_owner: z.boolean(), every_min: z.number().positive() }),
  }),
  ask_claude: z.object({
    channel_id: z.string().regex(/^\d{5,25}$/),
    mark: z.string().min(1),
    thinking: z.string().min(1),
    thinking_slow: z.string().min(1),
    catch_up_hours: z.number().positive(),
  }),
  claude_wake: z.object({ every_s: z.number().min(30), pulls: z.object({ 'ask-claude': z.number().int().positive(), suggestions: z.number().int().positive() }) }),
  videos: z.object({
    forum_name: z.string().min(1),
    wait_min: z.number().nonnegative(),
    max_file_mb: z.number().positive(),
    small_file_mb: z.number().positive(),
    min_video_mb: z.number().positive(),
    pictures_mb: z.number().positive(),
    max_side: z.number().int().positive(),
    max_fps: z.number().positive(),
    warn_kbps: z.number().nonnegative(),
    timeout_min: z.number().positive(),
    saved_emoji: z.string().min(1),
  }),
  puzzles: z.object({
    bot_name: z.string().min(2).max(32),
    category: z.string().min(1).max(100),
    channels: z.object({ daily: ChannelText, arena: ChannelText, results: ChannelText, leaderboard: ChannelText, review: ChannelText }),
    trainer_role: z.string().min(1).max(100),
    trainer_top: z.number().int().min(0),
    official_role: z.string().min(1).max(100),
    fights: z.number().int().positive(),
    review_from: z.number().positive(),
    show: z.number().int().positive(),
    timeout_min: z.number().positive(),
    arena: z.object({ fights_pct: z.number().positive().max(100), review_from: z.number().positive(), first_finder_only: z.boolean(), show: z.number().int().positive(), join_per_day: z.number().int().min(0), join_from: z.number().min(0) }),
  }),
  ladder: z
    .object({
      fights_min: z.number().int().positive().multipleOf(2),
      fights: z.number().int().positive().multipleOf(2),
      cpu_pct: z.number().positive().max(100),
      stuck_s: z.number().positive(),
      publish_min: z.number().positive(),
      max_builds: z.number().int().min(2),
      draw_from: z.number().min(0).max(24),
      draw_latest: z.number().min(0).max(24),
      draw_until: z.number().min(0).max(24),
      branch: z.string().regex(/^[a-z0-9-]+$/),
      path: z.string().regex(/^[a-z0-9.-]+$/),
      author: z.object({ name: z.string(), email: z.string() }),
    })
    .refine((l) => l.fights_min <= l.fights, 'fights_min is more than fights'),
});
export type BotConfig = z.infer<typeof ConfigSchema>;

const CONFIG_PATH = fileURLToPath(new URL('../config.yaml', import.meta.url));

function parseConfig(text: string): BotConfig {
  return ConfigSchema.parse(parse(text));
}

export function loadConfig(path = CONFIG_PATH): BotConfig {
  return parseConfig(readFileSync(path, 'utf8'));
}
