/** data/placement_table.yaml — what each dot connection is worth, learned from fights (tools/placement/train.ts). */
import { z } from 'zod';
import { Id } from './common';

export const PlacementWorthSchema = z
  .object({
    /** An item or gear id → what it's worth to have anything it affects under its dots. */
    gives: z.record(Id, z.number()),
    /**
     * "giver>target" → how much better (or worse) that one target is. In the file they're one line per giver, "target
     * 0.03, target -0.02", because thousands of separate entries are slow to read.
     */
    pairs: z.record(Id, z.string().regex(/^[a-z0-9_]+ -?[\d.]+(, [a-z0-9_]+ -?[\d.]+)*$/)).transform((byGiver) => {
      const pairs: Record<string, number> = {};
      for (const [giver, list] of Object.entries(byGiver)) {
        for (const one of list.split(', ')) {
          const [target, worth] = one.split(' ') as [string, string];
          pairs[`${giver}>${target}`] = Number(worth);
        }
      }
      return pairs;
    }),
  })
  .strict();
export type PlacementWorth = z.output<typeof PlacementWorthSchema>;

export const PlacementTableSchema = z
  .object({
    /** How it was made. */
    trained: z.object({ date: z.string(), puzzles: z.number().int(), layouts: z.number().int() }).strict(),
    /** For dealing damage (raids, the target dummy). */
    damage: PlacementWorthSchema,
    /** For beating an opponent (Arena, Chapters, the sandbox). */
    win: PlacementWorthSchema,
  })
  .strict();
export type PlacementTable = z.output<typeof PlacementTableSchema>;
