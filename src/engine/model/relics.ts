/**
 * Relics (user, 2026-12-12; the game gives them no name): the ARTIFACT tab's pieces that aren't bound to a weapon.
 * Owned relics add one stat to every build: config relics (1% at 0★, +1% per star, up to 10★). Their Total HP line
 * is ignored (typed-in HP already has it).
 */
import { z } from 'zod';
import { Id, provenance } from './common';

export const RelicSchema = z
  .object({
    id: Id,
    name: z.string().min(1),
    /** Its picture (path under data/, cut from the user's in-game screenshots, 2026-12-12). */
    icon: z.string().optional(),
    lore: z.string().optional(),
    /** The stat it raises (a detailed stat id) and its line as the game shows it. */
    stat: Id,
    stat_text: z.string(),
    /** Ownership HP line (ignored). */
    hp_text: z.string().optional(),
    ...provenance,
  })
  .strict();
export type RelicData = z.infer<typeof RelicSchema>;
