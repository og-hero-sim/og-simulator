/**
 * data/chapter_monsters.yaml: chapter monsters collected by the Discord bot from player screenshots, one entry per
 * chapter-wave monster, added by a bot pull request after a moderator approved them. `code` is the full monster
 * code (Developer → Monster builder opens it); the other fields are a readable copy for review. Not fought in
 * battles yet: wiring them into the Chapter battle mode is separate work.
 */
import { z } from 'zod';
import { Abbrev, Id } from './common';

export const ChapterMonsterItemSchema = z
  .object({
    name: z.string().min(1),
    rarity: z.string().optional(),
    /** The game item it matches, when it is one the simulator has. */
    based_on: Id.optional(),
    damage: Abbrev.optional(),
    cooldown: z.number().optional(),
    accuracy: z.number().optional(),
    crit_chance: z.number().optional(),
    hits: z.number().optional(),
    tags: z.array(z.string()).default([]),
    effect_text: z.string().optional(),
    /** Why the bot found the text unclear, and a moderator's explanation of what it really does. */
    unclear: z.string().optional(),
    explanation: z.string().optional(),
  })
  .strict();

export const ChapterMonsterSchema = z
  .object({
    id: Id,
    chapter: z.number().int().positive(),
    wave: z.number().int().positive(),
    name: z.string().min(1),
    grade: z.enum(['normal', 'elite', 'boss']).optional(),
    hp: Abbrev.optional(),
    /** Combat power shown after the win; `power_estimated` when it came from the weapon catalogue (gauntlets). */
    power: Abbrev.optional(),
    power_estimated: z.boolean().optional(),
    block: Abbrev.optional(),
    gauntlet: z.boolean().optional(),
    /** Bag contents, readable: item name and the cells it covers (A1 = top left of the 6×5 bag). */
    bag: z.array(z.object({ item: z.string().min(1), cells: z.array(z.string().regex(/^[A-F][1-5]$/)) }).strict()).default([]),
    /** Items the simulator doesn't have (enemy versions differ from the player's). */
    custom_items: z.array(ChapterMonsterItemSchema).default([]),
    /** The monster code (starts with M). */
    code: z.string().regex(/^M\S{6,}$/),
    source: z.literal('discord_submission'),
    /** Bot submission number, for finding the screenshots on the server. */
    submission: z.number().int().positive(),
    verified: z.boolean(),
    notes: z.string().optional(),
  })
  .strict();
export type ChapterMonster = z.infer<typeof ChapterMonsterSchema>;

export const ChapterMonstersFileSchema = z.array(ChapterMonsterSchema).nullable();
