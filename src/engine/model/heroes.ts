/** Heroes (SPEC §4.6). */
import { z } from 'zod';
import { ClassId, HeroRarity, Id, Source, provenance } from './common';
import { ItemEffects } from './effects';

export const HeroSchema = z
  .object({
    id: Id,
    name: z.string().min(1),
    /** Picture shown next to the name: a fan kit path relative to data/assets/, or images/… (under data/) for one from the wiki. */
    icon: z.string().optional(),
    class: ClassId,
    rarity: HeroRarity,
    /** As listed on the wiki; checked against config. */
    base_supply_ability: z.number().int().nonnegative(),
    /** Skill ids are global, so other heroes can link them. Their battle effects are in skill_effects. */
    skills: z.array(z.object({ id: Id, name: z.string().min(1), text: z.string(), /** The game's own picture of the skill (fan kit). */ icon: z.string().optional() }).strict()).default([]),
    /** Which of this hero's skills other heroes can link, at which star level. */
    skill_links: z.array(z.object({ stars: z.number().int().min(0), skill: Id }).strict()).default([]),
    exclusive_items: z.array(z.object({ item: Id, note: z.string().optional() }).strict()).default([]),
    /** Starting equipment unlocked by this hero's stars. */
    supplies: z.array(z.object({ stars: z.number().int().min(0), item: Id }).strict()).default([]),
    /** The supplies list was checked against the game's hero screen (which items, at which stars). */
    supplies_checked: z
      .object({ source: Source, verified: z.boolean(), date: z.string().min(1), notes: z.string().optional() })
      .strict()
      .optional(),
    /** Skin names as the wiki lists them; the skins themselves are in data/skins/. */
    skins: z.array(z.string()).default([]),
    /** Hero skills in battle, by skill id (entered by hand): effects run for the active hero (own skills + links). */
    skill_effects: z
      .record(
        Id,
        z
          .object({
            effects: ItemEffects,
            /** complete / partial (some text isn't simulated) / shop (no battle effect) / needs_values (numbers missing). */
            status: z.enum(['complete', 'partial', 'shop', 'needs_values']),
            notes: z.string().optional(),
            /**
             * The skill enhances random bag slots at the start of the game (they're picked on the layout: Enhanced
             * cells). count: how many; color: how they're drawn; label: what the enhancement does there.
             */
            enhanced_slots: z.object({ count: z.number().int().positive(), color: z.string().min(1), label: z.string().min(1) }).strict().optional(),
            /** What the skill does in the shop, only for how realistic an arena bag is: the chance (%) that a shop has one more item, on sale. */
            shop: z.object({ extra_sale_pct: z.number().min(0).max(100) }).strict().optional(),
          })
          .strict(),
      )
      .default({}),
    ...provenance,
  })
  .strict();
export type HeroData = z.infer<typeof HeroSchema>;
