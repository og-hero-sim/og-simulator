/**
 * data/config.yaml — tunable rules. Everything marked [UNVERIFIED] in SPEC lives here.
 */
import { z } from 'zod';
import { Rarity } from './common';

const rarityList = z.array(z.enum(['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'])).min(1);
const pos = z.number().positive();
const nonneg = z.number().nonnegative();
const int = z.number().int().nonnegative();

export const ConfigSchema = z
  .object({
    rarities: z
      .object({ item: rarityList, gear: rarityList, blessing: rarityList, pet: rarityList, hero: rarityList })
      .strict(),
    bag: z
      .object({
        width: z.literal(8),
        full_height: int,
        /** The smaller bags by class ("x26" …): rows top to bottom, `#` = a cell, `.` = none; narrower rows are centred. */
        sizes: z.record(z.enum(['warrior', 'ranger', 'wizard']), z.record(z.string().min(1), z.array(z.string().regex(/^[#.]+$/)).min(1))).default({}),
      })
      .strict(),
    gear: z
      .object({
        slots: z.object({ weapon: int, shield: int, ring: int, glove: int }).strict(),
        /** Highest tier per rarity (Epic +0..+2 → 2). Rarities not listed have no tiers. */
        max_tier: z.record(z.string(), int),
        /** Extra Mythic copies one + of a Mythic weapon takes. */
        mythic_copies_per_plus: z.number().int().positive().default(1),
        /** [UNVERIFIED] Gear bonus stat multiplier per rarity. */
        /** Confirmed weapon bonus stat values by "<rarity>+<tier>" (e.g. "mythic+0": 50). Anything else needs the in-game value. */
        bonus_stat_known: z.record(z.string().regex(/^[a-z]+\+\d+$/), z.number().nonnegative()).default({}),
        /** Lowest rarity an S-rank piece comes in (user: S gear starts at epic). */
        s_rank_min_rarity: z.string().default('epic'),
        /** Weapon artifacts (gear `artifact`): main stat % at 0★, + per star, and the highest star. */
        artifact: z
          .object({ main_stat_base_pct: z.number().nonnegative(), main_stat_per_star_pct: z.number().nonnegative(), max_stars: int })
          .strict()
          .default({ main_stat_base_pct: 25, main_stat_per_star_pct: 3, max_stars: 10 }),
      })
      .strict(),
    heroes: z
      .object({
        max_stars: int,
        supply_ability_base: z.object({ rare: int, epic: int, legendary: int }).strict(),
        supply_ability_per_star: int,
        /** Expected star levels of a hero's supply unlocks, per hero rarity. */
        supply_unlock_stars: z.object({ rare: z.array(int), epic: z.array(int), legendary: z.array(int) }).strict(),
        skill_link_stars: z.array(int),
      })
      .strict(),
    /** Supply Ability cost per item rarity. */
    supply_cost: z.object({ common: int, uncommon: int, rare: int, epic: int, legendary: int }).strict(),
    /** The shop's odds and prices, for the coins a reroll brings (economy.ts). */
    shop: z
      .object({
        slots: int,
        reroll_cost: int,
        reroll_cost_up_every: int,
        /** % per slot; `merged` = items with a recipe, their rarity drawn evenly, always on sale. */
        odds: z.object({ common: nonneg, uncommon: nonneg, rare: nonneg, epic: nonneg, merged: nonneg }).strict(),
        sale_price_pct: nonneg,
        other_sale_pct: nonneg,
        sell_pct: nonneg,
        /** Items that don't sell for sell_pct of their value. */
        sells_for: z.record(z.string(), nonneg),
        /** Coins for a piece of gear, whatever it is. */
        gear_sells_for: nonneg,
        /** Items a merge doesn't use up, except in these recipes. */
        kept_in_merges: z.record(z.string(), z.object({ used_up_by: z.array(z.string()) }).strict()),
        /** Items a recipe needs that aren't in its components. */
        needs_also: z.record(z.string(), z.array(z.string())),
        /** The pet that merges everything, and the coins it pays per merge at each star level. */
        merge_coins: z
          .object({
            pet: z.string(),
            by_stars: z.array(nonneg).min(1),
            /** How often it can be used again, % by stars. */
            reuse_pct_by_stars: z.array(nonneg).min(1),
            /** Coins a real player makes with it over what the simulated trips find, by stars. */
            extra_by_stars: z.array(nonneg).min(1),
            /** How many merges a player saves up for it while it might not come back. */
            save_up: int,
          })
          .strict(),
        /** Rarities of merged items the shop shows, evenly. */
        merged_rarities: z.array(Rarity).min(1),
        /** The pet that opens a shop of merged items: how many it shows, how many of them are free and its free rerolls, by stars. */
        merged_shop: z.object({ pet: z.string(), items_by_stars: z.array(int).min(1), free_by_stars: z.array(int).min(1), rerolls_by_stars: z.array(int).min(1) }).strict(),
        /** Coins an arena bag starts with. */
        start_coins: int,
        /** Items for later merges there's room for. */
        space: int,
        /** Rerolls nobody goes past. */
        max_rerolls: int,
      })
      .strict()
      .optional(),
    blessings: z
      .object({
        max_per_hero: int,
        /** My account's Dragon's Blessing level: used for heroes added in the editor and heroes without one. */
        default_level: int.default(1),
        /** [UNVERIFIED] Tag blessings ([Sword] DMG …) are already in Stat Details. If false they're added per item. */
        tag_bonuses_in_stat_details: z.boolean(),
        /** Dragon's Blessing level → slots. */
        slots_by_level: z.record(z.string().regex(/^\d+$/), int),
        /** The percentage the game shows above a blessing, lowest and highest per rarity: how far the roll is along the rarity's range. */
        roll_percent: z.record(Rarity, z.tuple([z.number(), z.number()])),
      })
      .strict(),
    pets: z
      .object({
        max_equipped: int,
        activation_points: int,
        max_stars: int,
        /**
         * Pet spawns that last for the run (`stays_as`): a build gets a warning with more than `max`, or more than the
         * round number (user, 2026-12-24). `round`: what counts as the round ([UNVERIFIED]); none = only `max`.
         */
        lasting_spawns: z.object({ max: int, round: z.enum(['wave', 'chapter', 'none']) }).strict().default({ max: 8, round: 'wave' }),
      })
      .strict(),
    /** Relics: their stat % at 0★, + per star, and the highest star. */
    relics: z
      .object({ stat_base_pct: z.number().nonnegative(), stat_per_star_pct: z.number().nonnegative(), max_stars: int })
      .strict()
      .default({ stat_base_pct: 1, stat_per_star_pct: 1, max_stars: 10 }),
    /**
     * Double-up builds: two heroes at once (event modes; user, 2026-12-12). Items of both classes, both heroes'
     * blessings, skills and skill links count. The rules below are the user's (2026-12-12), kept here as settings.
     */
    dual_hero: z
      .object({
        /** Supply Ability for starting equipment: the bigger of the two heroes', both added up, or only the main hero's. */
        supply_ability: z.enum(['average', 'max', 'sum', 'main']).default('average'),
        /** Starting equipment unlocked for either hero's class, or only the main hero's class. */
        supply_classes: z.enum(['both', 'main']).default('both'),
        /** Pet activation points for the run (one hero has pets.activation_points). */
        pet_activation_points: int.default(5),
        /** Skins each hero wears (a skin goes on a hero it fits; its skill works for the whole build). One hero: up to 2. */
        skins_per_hero: int.default(1),
        /** The two heroes may be of the same class. */
        same_class: z.boolean().default(false),
        /** The one skill link each hero gets, by the order picked: the star level its slot opens at (main 4★, second 8★). */
        link_slot_stars: z.object({ main: int, partner: int }).strict().default({ main: 4, partner: 8 }),
        /** Hero-exclusive items can be in the shop for either hero, or only the main hero. */
        exclusive_items_in_shop: z.enum(['either', 'main']).default('either'),
      })
      .strict()
      .default({}),
    stats: z
      .object({
        /** Stat Details already include gear / blessing / star / pet / aura passives (confirmed). */
        passives_included_in_stat_details: z.boolean(),
      })
      .strict(),
    observations: z
      .object({
        /** How the game turns numbers into displayed text. */
        display_rounding: z.enum(['round', 'truncate']),
      })
      .strict(),
    timing: z
      .object({
        /** [UNVERIFIED] */
        tick_seconds: pos,
        /** null = no minimum (user, 2026-11-06); an item still acts at most once a tick. */
        min_cooldown_seconds: pos.nullable(),
        /**
         * The hit queue (user, 2026-11-06, measured on Primal Flame only): seconds between the steps of one sequence
         * (multi-hit, "Activates Burn N times", crit repeats) and between activations of a weapon that come at once
         * (0 = all in the same tick). Rounded to whole ticks, at least one.
         */
        hit_queue_seconds: nonneg,
        /** [UNVERIFIED] A tool spell activated again by hats: seconds after its last activation (0 = the same tick). */
        recast_seconds: nonneg,
        /** [UNVERIFIED] A spell set off by another spell's On Activation (Heavy Rain): seconds later (0 = the same tick). */
        spell_chain_seconds: nonneg,
        status_timer_seconds: pos,
        /** Max times a trigger fires per tick; triggers not listed are unlimited. */
        trigger_rate_limits: z.record(z.string(), int),
        /** [UNVERIFIED] Within a tick, whose items act first. */
        side_order: z.enum(['player_first', 'enemy_first', 'random']),
      })
      .strict(),
    combat: z
      .object({
        hit_chance_floor_pct: nonneg,
        hit_chance_cap_pct: nonneg,
        /** Highest Crit Rate that counts (null = no cap: over 100% still crits once per hit, but what scales with Crit Rate keeps growing). */
        crit_rate_cap_pct: nonneg.nullable(),
        default_crit_damage_pct: nonneg,
        /** Highest status Crit Rate (Burn Crit Rate …) that counts (null = no cap). */
        status_crit_rate_cap_pct: nonneg.nullable().default(null),
        status_crit_dmg_per_rate_from: z.enum(['total', 'bonus']).default('total'),
        status_crit_dmg_per_rate_cap_pct: nonneg.nullable().default(null),
        damage_taken_floor_pct: nonneg,
        /** [UNVERIFIED] An enemy hit that's a % of my max HP ignores my DMG Reduction. */
        max_hp_hits_ignore_reduction: z.boolean().default(true),
        /** [UNVERIFIED] separate: (1 + type%) × (1 + all%); additive: (1 + type% + all%). */
        all_dmg_mode: z.enum(['separate', 'additive']),
        /** additive: DMG Reduction comes off the attacker's DMG % bonuses; final: it multiplies the finished blow (the rule before 2027-01-02). */
        dmg_reduction_mode: z.enum(['additive', 'final']),
        /** [UNVERIFIED] additive: an enemy's Attack DMG Vulnerability adds to my DMG % bonuses; final: it multiplies the damage it takes. */
        attack_vulnerability_mode: z.enum(['additive', 'final']),
        /** A chain of spells that set each other off can come back to a spell that already went off in it. */
        spell_chain_returns: z.boolean(),
        /** What a "Refunds x% of Cooldown" gives past a full cooldown counts for the next one (false: it's lost). */
        refund_carries_over: z.boolean(),
        /** [UNVERIFIED] "On Weapon Hit: x% chance to Attack": one roll per attack of the weapon, or one for each of its hits. */
        chance_to_attack_rolls: z.enum(['per_attack', 'per_hit']),
        /** [UNVERIFIED] */
        additional_damage_gets_final_multiplier: z.boolean(),
        /** [UNVERIFIED] "Lose HP" from my own items never takes me below this much HP. */
        self_hp_loss_floor: nonneg,
        /** [UNVERIFIED] When there isn't that much HP to lose: skip = the effect doesn't happen, nor what it buys; floor = HP goes down to the floor and the rest happens all the same. */
        self_hp_loss_short: z.enum(['skip', 'floor']),
        /** [UNVERIFIED] Both sides die in the same tick (not the Spike case): who wins. */
        mutual_kill_winner: z.enum(['player', 'enemy', 'random']),
        /** immediate: a fighter at 0 HP stops acting at once (first killing blow wins); end_of_tick: both finish the tick. */
        death_timing: z.enum(['immediate', 'end_of_tick']).default('immediate'),
        /** Safety cap on activations chained inside one tick (spell → spell → …). */
        max_chain_depth: int,
        /**
         * "Activate again" (Wizard's / Mage's Hats: On Spell Activation, x% chance to activate it again), user
         * 2026-10-20: every hat rolls on its own; a tool spell's repeats come timing.recast_seconds apart, a weapon spell queues.
         */
        recast: z
          .object({
            /** Confirmed (user, 2026-10-20): a recast is a spell activation too, so the hats roll on it again (true); false = only the spell's own activation rolls them. */
            chain: z.boolean(),
            /** User, 2026-10-20: a spell that reads statuses (Instant Freeze's Freeze, Charm's buffs) acts once per tick; its extra activations that tick are wasted (watchers such as Witch's Mirror still see them). */
            status_reading_once_per_tick: z.boolean(),
            /** On-activation actions that count as reading statuses (besides a condition on a status). */
            status_reading_actions: z.array(z.string()),
            /** NOT a game rule: most recasts of one item in one tick, so hat spam can't hang the app (reported when hit). */
            max_per_tick: int,
          })
          .strict(),
        /** [UNVERIFIED] Stun Resistance: chance × (1 − resist %) (multiply) or chance − resist % (subtract). */
        stun_resistance_mode: z.enum(['multiply', 'subtract']),
        /** [UNVERIFIED] Stunned again while stunned: keep the longer duration (longest) or add them (add). */
        stun_reapply: z.enum(['longest', 'add']),
        /** [UNVERIFIED] Stun also pauses gear weapon skill timers. */
        stun_pauses_gear_skills: z.boolean(),
        seal_gear_skill: z.enum(['keeps', 'pauses', 'stops']).default('pauses'),
        /** Confirmed (user, 2026-12-12). A sealed item's "When HP ≤ x%" trigger waits for the Seal to end instead of being used up (Black Feather). */
        hp_below_waits_for_unseal: z.boolean().default(true),
        /** [UNVERIFIED] "Remove 5 random debuffs": 5 stacks or 5 whole statuses. */
        removal_unit: z.enum(['stacks', 'statuses']),
        /** "More stacks than N times the opponent's HP %" (Parting Rose): an opponent who is Invincible, or still has Celestial Shield's Invincible to come, counts as being at 100% HP. */
        invincible_counts_as_full_hp: z.boolean(),
        /** Waterdrop Cushion: missing 2.3% uses 3 stacks (ceil) or 2.3 (exact). */
        refill_rounding: z.enum(['ceil', 'exact']).default('exact'),
        /** Confirmed (user, 2026-12-24). A heal takes delayed HP loss (Bleed) off by its whole amount, also the part that is wasted. */
        heal_clears_delayed: z.enum(['healed', 'full_amount']).default('full_amount'),
        /** [UNVERIFIED] Gear skill hits count as weapon hits (accuracy, Burn, Spike, on-hit effects). */
        skill_hits_are_weapon_hits: z.boolean(),
        /** [UNVERIFIED] Attack DMG Increase applies to gear skill damage. */
        skill_damage_gets_attack_dmg: z.boolean(),
      })
      .strict(),
    berserk: z
      .object({
        start_seconds: nonneg,
        interval_seconds: pos,
        first_stack: z.object({ dmg_pct: z.number(), haste_pct: z.number(), accuracy_pct: z.number() }).strict(),
        per_stack: z.object({ dmg_pct: z.number(), haste_pct: z.number(), accuracy_pct: z.number() }).strict(),
        sides: z.object({ chapter: z.enum(['enemy', 'both', 'none']), pvp: z.enum(['enemy', 'both', 'none']) }).strict(),
      })
      .strict(),
    /** Fights against a player enemy (PvP): both sides' base HP and Block × this (user, 2026-10-17). */
    pvp: z
      .object({
        hp_block_multiplier: z.number().positive(),
        /** "x% of current Block" as extra weapon DMG is divided by this in PvP: the Block is x20, the damage isn't. */
        block_dmg_pct_divisor: z.number().positive().default(20),
        /**
         * User, 2026-11-24: a PvP fight that times out goes to whoever is ahead in the first check that differs:
         * hp_pct (remaining HP / max HP), then block_ratio (Block / max HP). All equal → combat.mutual_kill_winner.
         */
        timeout_checks: z.array(z.enum(['hp_pct', 'block_ratio'])).default(['hp_pct', 'block_ratio']),
      })
      .strict()
      .default({ hp_block_multiplier: 20, block_dmg_pct_divisor: 20, timeout_checks: ['hp_pct', 'block_ratio'] }),
    /** Start-of-battle order by action (lower first; ties go in bag order). `gear_basic_attack` = gear weapons hitting at the start. */
    battle_start_priority: z.record(z.string(), z.number()),
    multi_fight: z
      .object({
        /** [UNVERIFIED] Gauntlet / Boss Rush: item cooldown progress carries over to the next fight. */
        carry_cooldowns: z.boolean(),
        /** [UNVERIFIED] Gauntlet: Berserk counts from each fight's start (Boss Rush always does). */
        berserk_per_fight: z.boolean(),
      })
      .strict(),
    modes: z.record(
      z.string(),
      z
        .object({
          /** Seconds per fight. */
          fight_seconds: pos.optional(),
          /** Seconds across all fights. */
          total_seconds: pos.optional(),
          fights: int,
          /** 1-based fight numbers that are bosses. */
          boss_fights: z.array(int).default([]),
          later: z.boolean().default(false),
          /** The time limit can't be changed (Boss Rush: always 30 s). */
          fixed_time: z.boolean().default(false),
          /** Berserk starts at this many seconds in this mode (default: berserk.start_seconds). */
          berserk_start_seconds: nonneg.optional(),
          /** Always against a player (Arena): HP and Block × pvp.hp_block_multiplier for both, PvP Berserk and Final DMG. */
          pvp: z.boolean().default(false),
          /** Who wins when time runs out: the enemy (stages), or whoever has the higher remaining HP % (Arena). */
          timeout_winner: z.enum(['enemy', 'hp_pct']).default('enemy'),
          /** When time runs out I'm defeated outright, past Invincible and lethal saves (raids). */
          timeout_kills: z.boolean().default(false),
          /** What the result is about: winning, or the damage dealt (raids, the target dummy). */
          score: z.enum(['win', 'damage']).default('win'),
          /** Shop items can be in the bag (raids: only gear and starting equipment); the optimizer goes by it. */
          shop_items: z.boolean().default(true),
          /** Pets can be on (not in raids): their skills work and their items are in the bag. */
          pets: z.boolean().default(true),
        })
        .strict(),
    ),
    /**
     * Chapter mode: `count` chapters of `enemies` waves, laid out in lines of `line_length` waves with a boss at the
     * end of each line. Boss Rush chapters (`boss_rush`: the listed ones, then every
     * `every`-th from `from`) have `boss_enemies`. The `intro` chapters are
     * shorter. Inside each of `cycles`, a chapter has the same enemies as the one `length` chapters before it (with
     * other base stats); cycles never match each other.
     */
    chapters: z
      .object({
        count: int,
        enemies: int,
        line_length: int.default(4),
        boss_rush: z.object({ chapters: z.array(int), every: int, from: int }).strict().default({ chapters: [6], every: 5, from: 10 }),
        boss_enemies: int,
        intro: z.object({ chapters: z.array(int), enemies: int, line_length: int }).strict().default({ chapters: [1], enemies: 6, line_length: 3 }),
        cycles: z.array(z.object({ from: int, to: int, length: int }).strict()).default([]),
      })
      .strict()
      .default({
        count: 225,
        enemies: 12,
        line_length: 4,
        boss_rush: { chapters: [6], every: 5, from: 10 },
        boss_enemies: 5,
        intro: { chapters: [1], enemies: 6, line_length: 3 },
        cycles: [
          { from: 10, to: 150, length: 25 },
          { from: 151, to: 225, length: 25 },
        ],
      }),
    /**
     * Endless Tower (user, 2026-12-12; not simulated yet): `waves` waves; the same monster for `line_length`
     * waves in a row (a line), `lines` lines, then the cycle starts again from line 1. Monster stats grow by
     * `stat_growth_pct` every wave, compounding or flat ([UNVERIFIED]). Two heroes, like Double Up.
     */
    endless_tower: z
      .object({ waves: int, line_length: int, lines: int, stat_growth_pct: z.number().nonnegative(), stat_growth: z.enum(['compound', 'flat']), heroes: int })
      .strict()
      .optional(),
    /** Double Up chapters (user, 2026-12-12; not simulated yet): `lines` lines of `line_length`; `line_monsters` says which monster each line has (1 and 3 the same). Two heroes. */
    double_up: z
      .object({ lines: int, line_length: int, line_monsters: z.array(int), heroes: int })
      .strict()
      .optional(),
  })
  .strict();
export type Config = z.infer<typeof ConfigSchema>;
