/** data/arena_leagues.yaml and data/arena_builds.yaml — the arena puzzles: what everyone's account is like in a league, and the builds played there. */
import { z } from 'zod';
import { Id, Rarity } from './common';
import { BasicStatsSchema } from './profile';

const stars = z.number().int().min(0);
const range = z.tuple([stars, stars]);
const byRarity = <T extends z.ZodTypeAny>(v: T) => z.object({ rare: v, epic: v, legendary: v }).strict();

/** Coins by the stars of the build's merge pet (Mimic); `without` it, and from 0★ up. More stars than listed count as the last. */
const byMimic = z.object({ without: z.number().int().positive(), by_stars: z.array(z.number().int().positive()).min(1) }).strict();

export const ArenaLeagueSchema = z
  .object({
    id: z.string().regex(/^[a-z]+$/),
    name: z.string().min(1),
    /** Its colour is this rarity's. */
    color: Rarity,
    hero_stars: byRarity(stars),
    pet_stars: stars,
    /** Every weapon's artifact. */
    artifact_stars: stars,
    auras: z.record(Id, stars),
    /** How many Mythic gear pieces the ladder builds have that are drawn for it, fewest and most. Nobody may wear more than the most; the rest is Legendary. */
    mythic_gear: range,
    /** How many of the Dragon's Blessings, and the best rarity they come in. */
    blessings: z.object({ count: stars, rarity: Rarity }).strict(),
    skin_stars: stars,
  })
  .strict();
export type ArenaLeague = z.infer<typeof ArenaLeagueSchema>;

export const ArenaLeaguesFileSchema = z
  .object({
    rules: z
      .object({
        target_weight: z.number().min(0).max(100),
        target_fights: z.number().int().positive().multipleOf(2),
        other_fights: z.number().int().positive().multipleOf(2),
        /** Everyone's HP, ATK and Initial Block, before the HP blessings a build picks. */
        stats: BasicStatsSchema,
        /** What gear and its levels do to those stats, for builds with an account of their own (account.ts). */
        gear_stats: z.object({ other_pct: z.number().min(0), gear_pct: z.number().min(0), hp_levels: z.tuple([z.number().positive(), z.number().positive()]), atk_levels: z.tuple([z.number().positive(), z.number().positive()]) }).strict(),
        /** Where in its rarity's range everyone's blessing is: 0 the lowest, 100 the highest. */
        blessing_roll_pct: z.number().min(0).max(100),
        same_build_pct: z.number().min(0).max(100),
        /** A suggested most a build should cost, in coins, by class and Mimic stars. Never a limit for players. */
        class_coins: z.object({ warrior: byMimic, ranger: byMimic, wizard: byMimic }).strict(),
        /** The most a build can cost at all, by Mimic stars. */
        coins_most: byMimic,
        /** The realistic score: trips that end with at least this % of the build's value. Below `ask_below_pct` of them, adding it asks first. */
        close_enough_pct: z.number().min(1).max(100),
        ask_below_pct: z.number().min(0).max(100),
        best_target_pct: z.number().min(0).max(100),
        /** The day's puzzles out of the build ladder (draw.ts). */
        draw: z
          .object({
            /** The first day that can have one. */
            from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            /** With fewer builds in a weight class, the league's own builds play. */
            least: z.number().int().min(2),
            /** The top this % of a class can be drawn, at least and at most this many builds. */
            top_pct: z.number().min(1).max(100),
            top_least: z.number().int().min(2),
            top_most: z.number().int().min(2),
            /** The target is one of the best this many. */
            targets: z.number().int().positive(),
            /** How many others are drawn. */
            opponents: z.number().int().positive(),
          })
          .strict(),
        builds_max: z.number().int().positive(),
        builds_simulator: z.number().int().min(0),
        builds_per_hero: z.number().int().positive(),
        /** Pets every build of the simulator brings; players' builds bring what they like. */
        simulator_pets: z.array(Id).default([]),
      })
      .strict(),
    leagues: z.array(ArenaLeagueSchema).min(1),
    random: z
      .object({
        name: z.string().min(1),
        color: Rarity,
        hero_stars: byRarity(range),
        pet_stars: z.object({ rare: range, epic: range, legendary: range, mythic: range }).strict(),
        artifact_stars: range,
        aura_stars: z.record(Id, range),
        skin_stars: range,
        blessings: stars,
        /** Each blessing gets one of these, evenly. */
        blessing_rarity: z.array(Rarity).min(1),
        /** How often a gear piece has each rarity. */
        gear_rarity: z.object({ epic: z.number().min(0), legendary: z.number().min(0), mythic: z.number().min(0) }).strict(),
      })
      .strict(),
  })
  .strict();
export type ArenaLeagues = z.infer<typeof ArenaLeaguesFileSchema>;

export const ArenaBuildSchema = z
  .object({
    league: z.string().min(1),
    /** What it deals most of its damage with. */
    name: z.string().min(1),
    hero: Id,
    gear: z.object({ weapon: Id.nullable(), shield: Id.nullable(), rings: z.array(Id).max(2), gloves: z.array(Id).max(2) }).strict(),
    mythic: z.array(Id).default([]),
    pets: z.array(Id).max(3).default([]),
    links: z.array(Id).max(2).default([]),
    blessings: z.array(Id).optional(),
    skins: z.array(Id).max(2).optional(),
    /** "item x y rotation" for everything in the bag, gear included. */
    bag: z.array(z.string().regex(/^[a-z0-9_]+ \d+ \d+ (0|90|180|270)$/)).min(1),
    /** The enhanced slots, "x y" (Venom's Poison Coating, Cecilia's Instant Casting). */
    slots: z.array(z.string().regex(/^\d+ \d+$/)).optional(),
    /** Whose build it is (left out: the simulator found it, `npm run arena-builds`). */
    by: z.string().min(1).optional(),
    /** Its place before the file's `from` day (left out: it wasn't there). */
    was: z.number().int().min(0).optional(),
    /** `wins` before that day. */
    was_wins: z.array(z.number().min(0).max(100)).optional(),
    /** It left: only here for the days before `from`. */
    gone: z.literal(true).optional(),
    /** The share of its value a good player gets, % (arena/realism.ts): only for information. Left out: 100. */
    realism: z.number().min(0).max(100).optional(),
    /** The best starting equipment on the way to it (arena/realism.ts). */
    start: z.array(Id).optional(),
    /** % won against the league's builds, in the file's order (its own place: 50). */
    wins: z.array(z.number().min(0).max(100)).optional(),
  })
  .strict();
export type ArenaBuild = z.infer<typeof ArenaBuildSchema>;
export const ArenaBuildsFileSchema = z
  .object({
    /** The builds count from this day on; the days before keep the ones they had (`was`), so a day's puzzle doesn't change. */
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    builds: z.array(ArenaBuildSchema),
  })
  .strict();
