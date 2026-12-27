/** Gear: equipped in the main menu, brought into every battle (SPEC §4.5). */
import { z } from 'zod';
import { Id, Rarity, ScaledValue, geometry, geometryCheck, provenance, TurnedImages } from './common';
import { ItemEffects } from './effects';

export const GearSlot = z.enum(['weapon', 'shield', 'ring', 'glove']);
export type GearSlot = z.infer<typeof GearSlot>;

/** A weapon skill (gear; also custom enemy items). Haste and Freeze never change its timing. */
export const GearSkillSchema = z
  .object({
    /** The skill's in-game name (Armageddon, World Split …); artifacts refer to skills by it. */
    name: z.string().optional(),
    text: z.string(),
    /** e.g. "Activates every 8 seconds". */
    trigger_text: z.string().optional(),
    /** Structured skill (entered by hand). Haste and Freeze never change skill timing. */
    damage: ScaledValue.optional(),
    /** Hits per activation (default 1). 0 with extra_hits_per_status: only the status counts (Meteor Hammer: one meteor per Wish). */
    hits: z.number().int().nonnegative().optional(),
    /** Fixed timer: activates every N seconds. */
    interval_s: z.number().positive().optional(),
    /** Skill Gauge: activates whenever the gauge reaches 100% (charge_skill fills it). */
    gauge: z.boolean().optional(),
    /**
     * Cast time: the skill goes off this many seconds after it activates (Primal Flame: 1.2 s after its 8 s timer,
     * user 2026-11-06). The timer keeps its own rhythm (8 s, so hits at 9.2, 17.2 …).
     */
    cast_s: z.number().nonnegative().optional(),
    /** Defaults to the basic attack's accuracy / crit rate. */
    accuracy: z.number().optional(),
    crit_chance: z.number().optional(),
    always_hit: z.boolean().optional(),
    /** Extra hits per stack of a status on me (Meteor Hammer: one more meteor per Wish). */
    extra_hits_per_status: Id.optional(),
    /** Seconds between the skill's hits (default config timing.hit_queue_seconds). */
    hit_spacing_s: z.number().positive().optional(),
  })
  .strict();
export type GearSkill = z.infer<typeof GearSkillSchema>;

/**
 * A change an artifact makes to its weapon (artifacts.ts): a number in one of the weapon's effects (every effect
 * matching `match`), or in its skill (`target: skill`). `add` adds to the number there (missing = 0), `set` replaces it.
 */
export const ArtifactModSchema = z
  .object({
    text: z.string().optional(),
    target: z.enum(['effect', 'skill']),
    /** target effect: fields the weapon's effects must have (trigger, action, status …). */
    match: z.record(z.union([z.string(), z.number(), z.boolean()])).optional(),
    /** Dotted path in the effect or skill, e.g. `stacks`, `damage.ratio`, `interval_s`. */
    path: z.string().min(1),
    op: z.enum(['add', 'set']),
    value: z.union([z.number(), z.string(), z.boolean()]),
    min_stars: z.number().int().min(0).default(0),
    max_stars: z.number().int().min(0).optional(),
    /** A reading or number not confirmed in game: shown as a warning in every battle where it's on. */
    assumption: z.string().optional(),
  })
  .strict()
  .superRefine((m, ctx) => {
    if (m.target === 'effect' && !m.match) ctx.addIssue({ code: 'custom', path: ['match'], message: 'target effect needs `match`' });
    if (m.op === 'add' && typeof m.value !== 'number') ctx.addIssue({ code: 'custom', path: ['value'], message: '`add` needs a number' });
  });
export type ArtifactMod = z.infer<typeof ArtifactModSchema>;

/**
 * A weapon's artifact (user, 2026-12-12): "Exclusive to" one weapon, always on, with a star level (0–10, per build).
 * Its main stat is config gear.artifact (the same for every artifact); its Special Ability is effects added to the
 * weapon and mods to the weapon's own effects or skill, each from a star level.
 */
export const ArtifactSchema = z
  .object({
    name: z.string().min(1),
    /** Its picture (path under data/, cut from the user's in-game screenshots, 2026-12-12). */
    icon: z.string().optional(),
    lore: z.string().optional(),
    /** A detailed or combat stat id (All DMG → all_dmg_increase, All DMG Reduction → dmg_reduction). */
    main_stat: z.object({ stat: Id, text: z.string() }).strict(),
    /** The Special Ability text as the game shows it, by star level (0 = unlocked when owned, 4 = its 4★ upgrade). */
    ability_text: z.array(z.object({ stars: z.number().int().min(0), text: z.string() }).strict()).default([]),
    /** Added to the weapon's effects (`min_stars` / `max_stars` pick them by the artifact's stars). */
    effects: ItemEffects,
    mods: z.array(ArtifactModSchema).default([]),
    /** Ownership effect text (Total ATK: ignored, typed-in ATK already has it). */
    ownership_text: z.string().optional(),
    ...provenance,
  })
  .strict();
export type Artifact = z.infer<typeof ArtifactSchema>;

export const GearSchema = z
  .object({
    id: Id,
    name: z.string().min(1),
    slot: GearSlot,
    s_rank: z.boolean().default(false),
    tags: z.array(Id).default([]),
    /** Already included in Stat Details; display only. */
    bonus_stat: z.string().optional(),
    /** Weapons only. */
    skill: GearSkillSchema.optional(),
    /** Weapons: the artifact exclusive to this weapon (always on; its stars are per build, profile gear artifact_stars). */
    artifact: ArtifactSchema.optional(),
    gear_effect_text: z.string().default(''),
    /** Each rarity adds its effect and keeps all lower ones. */
    rarity_effects: z
      .array(
        z
          .object({
            rarity: Rarity,
            text: z.string(),
            /** Plain stat line, already in Stat Details — never applied again. */
            stat_only: z.boolean().default(false),
          })
          .strict(),
      )
      .default([]),
    /** Weapons only, entered by hand (not on the wiki). */
    basic_attack: z
      .object({
        damage: ScaledValue.optional(),
        cooldown: z.number().positive().optional(),
        /** Seconds from starting the attack to its hit (see items.ts): measured, shown as an assumption. */
        cast_s: z.number().positive().optional(),
        accuracy: z.number().optional(),
        crit_chance: z.number().optional(),
        hits: z.number().int().positive().optional(),
      })
      .strict()
      .optional(),
    ...geometry,
    /** A different footprint from a rarity up (gloves' "+2 [dot] Slots" at epic). The highest that applies wins. */
    rarity_footprints: z.array(z.object({ min_rarity: Rarity, footprint: z.string() }).strict()).default([]),
    /** Plain stat lines from rarity_effects, structured: added to my stats when equipped at that rarity or higher. */
    stat_lines: z.array(z.object({ rarity: Rarity, stat: Id, amount: z.number(), text: z.string().optional() }).strict()).default([]),
    /** The weapon's bonus stat ("Crit Rate +12.5%" = the wiki value). The amount used comes from the profile's
     * bonus_value or config gear.bonus_stat_known for the equipped rarity + tier (accountStats.ts). */
    bonus: z.object({ stat: Id, amount: z.number(), text: z.string().optional() }).strict().optional(),
    /** Reference sprite under data/images/. */
    image: z.string().optional(),
    /** As for items: sprites the game draws for this piece turned, when not just the upright one rotated. */
    turned_images: TurnedImages.optional(),
    image_size: z.object({ w: z.number().int().positive(), h: z.number().int().positive() }).strict().optional(),
    /** Small square menu icon under data/images/ (wiki Gear-Icon), shown next to the gear's name in lists. */
    icon: z.string().optional(),
    effects: ItemEffects,
    /** How much of the effect text `effects` covers. Missing = text only. */
    effects_status: z.enum(['partial', 'complete']).optional(),
    ...provenance,
  })
  .strict()
  .superRefine(geometryCheck);
export type GearData = z.infer<typeof GearSchema>;
