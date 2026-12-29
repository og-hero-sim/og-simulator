/** What's in a saved build, by name, for the build list's search (Discord suggestion, 2026-12-28). */
import type { GameData } from '../../engine/loader';
import { readBuild } from '../../engine/saves';

/** The names (and nicknames) of a build's gear, items and pets, each once; [] when the file can't be read. */
export function buildContentNames(text: string, data: GameData): string[] {
  try {
    const { layout } = readBuild(text, { data });
    const gear = layout.setup?.gear;
    const ids = [gear?.weapon?.id, gear?.shield?.id, ...(gear?.rings ?? []).map((r) => r.id), ...(gear?.gloves ?? []).map((g) => g.id), ...layout.placements.map((p) => p.item), ...(layout.storage ?? []).map((p) => p.item)];
    const out = new Set<string>();
    for (const id of ids) {
      if (!id) continue;
      const def = data.gear.get(id) ?? data.items.get(id);
      if (!def) continue;
      out.add(def.name);
      if ('aliases' in def) for (const a of def.aliases) out.add(a);
    }
    for (const p of layout.setup?.pets ?? []) {
      const pet = data.pets.get(p.id);
      if (pet) out.add(pet.name);
    }
    return [...out];
  } catch {
    return [];
  }
}
