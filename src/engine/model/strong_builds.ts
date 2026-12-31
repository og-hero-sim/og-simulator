/** data/strong_builds.yaml — strong builds for the placement puzzles: their items are dealt, and they're the opponents (tools/placement/strong-builds.ts). */
import { z } from 'zod';
import { Id } from './common';

export const StrongBuildSchema = z
  .object({
    /** What it deals most of its damage with: an item or a status. */
    name: z.string().min(1),
    hero: Id,
    gear: z.object({ weapon: Id, shield: Id, rings: z.array(Id).max(2), gloves: z.array(Id).max(2) }).strict(),
    /** "item x y rotation" for everything in the bag, gear included. */
    bag: z.array(z.string().regex(/^[a-z0-9_]+ \d+ \d+ (0|90|180|270)$/)).min(1),
    /** Gear that's Mythic; the rest is Legendary. */
    mythic: z.array(Id).optional(),
    /** Star level of the weapon's artifact. */
    artifact: z.number().int().min(0).optional(),
    pets: z.array(z.object({ id: Id, stars: z.number().int().min(0) }).strict()).optional(),
    /** A player's idea, not one the simulator found: `npm run strong-builds` leaves it in. */
    by_hand: z.literal(true).optional(),
  })
  .strict();
export type StrongBuild = z.infer<typeof StrongBuildSchema>;
export const StrongBuildsFileSchema = z.object({ builds: z.array(StrongBuildSchema) }).strict();

/** data/real_builds.yaml — builds people really play: today's puzzles deal their items (tools/placement/real-builds.ts). */
export const RealBuildSchema = StrongBuildSchema.omit({ by_hand: true })
  .extend({
    /** In the puzzles from this day on, so a build that's added never changes the days before. */
    since: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    /** What it's for: to deal damage (chapters, raids). Left out: to beat an opponent. */
    made_for: z.literal('damage').optional(),
    /** The build code it was read from: the command that adds builds knows by it which ones are in already. */
    code: z.string().optional(),
  })
  .strict();
export type RealBuild = z.infer<typeof RealBuildSchema>;
export const RealBuildsFileSchema = z.object({ builds: z.array(RealBuildSchema) }).strict();
