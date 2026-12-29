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
  })
  .strict();
export type StrongBuild = z.infer<typeof StrongBuildSchema>;
export const StrongBuildsFileSchema = z.object({ builds: z.array(StrongBuildSchema) }).strict();
