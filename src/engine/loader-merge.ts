/** Putting an edit over a database entry, and finding the ids an entry refers to (for the loader). */
import type { Category } from './loader-read';
import { GEOMETRY_KEYS, PROVENANCE_KEYS } from './model';

export const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export function deepEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));

/**
 * Merge a manual entry onto a wiki entry, field by field.
 * Nested objects merge; lists and values replace; null deletes.
 */
export function mergeEntry(
  base: Record<string, unknown>,
  over: Record<string, unknown>,
  record: (field: string, from: unknown, to: unknown) => void,
): Record<string, unknown> {
  const out = clone(base);
  const skip = new Set<string>([...PROVENANCE_KEYS, 'replaces', 'confirmed', 'id']);

  if (GEOMETRY_KEYS.some((k) => k in over)) {
    for (const k of GEOMETRY_KEYS) {
      if (k in out && !(k in over)) {
        record(k, out[k], undefined);
        delete out[k];
      }
    }
  }

  const walk = (target: Record<string, unknown>, src: Record<string, unknown>, prefix: string) => {
    for (const [k, v] of Object.entries(src)) {
      if (prefix === '' && skip.has(k)) continue;
      const path = prefix ? `${prefix}.${k}` : k;
      if (v === null) {
        if (k in target) record(path, target[k], undefined);
        delete target[k];
      } else if (isPlainObject(v) && isPlainObject(target[k])) {
        walk(target[k] as Record<string, unknown>, v, path);
      } else if (!deepEqual(target[k], v)) {
        record(path, target[k], v);
        target[k] = clone(v);
      }
    }
  };
  walk(out, over, '');

  const notes = [base.notes, over.notes].filter((n): n is string => typeof n === 'string' && n !== '');
  if (notes.length > 0) out.notes = notes.join('\n');
  return out;
}

// ------------------------------------------------------------------ references

type RefSlot = { field: string; target: Category; get: () => string; set: (v: string) => void };

export function refsOf(category: Category, e: Record<string, unknown>): RefSlot[] {
  const out: RefSlot[] = [];
  const list = (key: string, target: Category) => {
    const arr = e[key];
    if (!Array.isArray(arr)) return;
    arr.forEach((_, i) => {
      if (typeof arr[i] === 'string') out.push({ field: `${key}.${i}`, target, get: () => arr[i], set: (v) => (arr[i] = v) });
    });
  };
  const listOf = (key: string, sub: string, target: Category) => {
    const arr = e[key];
    if (!Array.isArray(arr)) return;
    arr.forEach((o, i) => {
      if (isPlainObject(o) && typeof o[sub] === 'string') {
        out.push({ field: `${key}.${i}.${sub}`, target, get: () => o[sub] as string, set: (v) => (o[sub] = v) });
      }
    });
  };
  const one = (key: string, target: Category) => {
    if (typeof e[key] === 'string') out.push({ field: key, target, get: () => e[key] as string, set: (v) => (e[key] = v) });
  };
  switch (category) {
    case 'items':
      list('merges_into', 'items');
      list('components', 'items');
      list('used_up_by', 'items');
      one('hero_exclusive', 'heroes');
      one('skin_exclusive', 'skins');
      break;
    case 'heroes':
      listOf('supplies', 'item', 'items');
      listOf('exclusive_items', 'item', 'items');
      break;
    case 'blessings':
      one('hero', 'heroes');
      break;
    case 'skins':
      one('hero', 'heroes');
      listOf('spawns', 'item', 'items');
      break;
    case 'enemies':
      list('traits', 'enemy_traits');
      listOf('starting_statuses', 'status', 'statuses');
      break;
    default:
      break;
  }
  return out;
}
