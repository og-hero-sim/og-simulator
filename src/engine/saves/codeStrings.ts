/** The strings build codes can write as table numbers (see codeTable.ts and tools/code-table.ts). */
import { z } from 'zod';
import type { GameData } from '../loader';
import { AccountFileSchema, BuildFileSchema } from './files';

/** Field names and enum / literal values anywhere in a schema. */
export function schemaStrings(schema: z.ZodTypeAny, out = new Set<string>(), seen = new Set<z.ZodTypeAny>()): Set<string> {
  if (seen.has(schema)) return out;
  seen.add(schema);
  const def = schema._def as { typeName?: string } & Record<string, unknown>;
  const walk = (s: unknown) => s && schemaStrings(s as z.ZodTypeAny, out, seen);
  switch (def.typeName) {
    case 'ZodObject':
      for (const [k, v] of Object.entries((schema as z.AnyZodObject).shape)) {
        out.add(k);
        walk(v);
      }
      break;
    case 'ZodOptional':
    case 'ZodNullable':
      walk(def.innerType);
      break;
    case 'ZodDefault':
      walk(def.innerType);
      break;
    case 'ZodArray':
      walk(def.type);
      break;
    case 'ZodUnion':
    case 'ZodDiscriminatedUnion':
      for (const o of def.options as unknown[]) walk(o);
      break;
    case 'ZodIntersection':
      walk(def.left);
      walk(def.right);
      break;
    case 'ZodRecord':
      walk(def.valueType);
      break;
    case 'ZodEffects':
      walk(def.schema);
      break;
    case 'ZodLazy':
      walk((def.getter as () => unknown)());
      break;
    case 'ZodEnum':
      for (const v of def.values as string[]) out.add(v);
      break;
    case 'ZodLiteral':
      if (typeof def.value === 'string') out.add(def.value);
      break;
    default:
      break;
  }
  return out;
}

/** Every string worth a table number: field names and enum values of the save files, then every id in the game data. */
export function codeStrings(data: GameData): string[] {
  const keys = schemaStrings(BuildFileSchema);
  schemaStrings(AccountFileSchema, keys);
  const ids = new Set<string>();
  for (const m of [data.items, data.gear, data.heroes, data.pets, data.skins, data.blessings, data.auras, data.enemies, data.statuses, data.enemy_traits, data.skills, data.stats]) {
    for (const id of m.keys()) ids.add(id);
  }
  return [...[...keys].sort(), ...[...ids].filter((s) => !keys.has(s)).sort()];
}

/** What a table is missing, in the order it would be appended (sorted). */
export function missingCodeStrings(data: GameData, table: readonly string[]): string[] {
  const have = new Set(table);
  return codeStrings(data).filter((s) => !have.has(s)).sort();
}
