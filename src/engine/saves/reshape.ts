/**
 * After a build is read: a reshaped item (migrate.ts, RESHAPED_ITEMS_V10) whose new cells are blocked (outside the
 * bag, on a closed cell or on another item) goes to the storage box with a note, so the build still loads and plays
 * without it overlapping anything. Only the new cells count: a placement that was already broken stays as it was.
 */
import { applySetup } from '../layoutSetup';
import type { GameData } from '../loader';
import { buildLoadout } from '../loadout';
import type { LayoutData } from '../model';
import { accountToProfile, AccountFileSchema } from './files';
import type { ReshapedPlacement } from './migrate';
import type { SaveNote } from './salvage';

const key = (c: { x: number; y: number }) => `${c.x},${c.y}`;

export function settleReshaped(layout: LayoutData, reshaped: readonly ReshapedPlacement[], data: GameData, notes: SaveNote[], what = 'Build'): LayoutData {
  if (!reshaped.length) return layout;
  const profile = applySetup(accountToProfile(AccountFileSchema.parse({})), layout.setup);
  const lo = buildLoadout(data, profile, layout);
  // The instance ids buildLoadout gave each placement (same rule: the saved id, else item#n in order).
  const counters = new Map<string, number>();
  const ids = layout.placements.map((p) => {
    if (p.id) return p.id;
    const n = (counters.get(p.item) ?? 0) + 1;
    counters.set(p.item, n);
    return `${p.item}#${n}`;
  });
  const moved = new Set<number>();
  for (const r of reshaped) {
    const i = layout.placements.findIndex((p, k) => !moved.has(k) && p.item === r.item && p.x === r.x && p.y === r.y && (p.rotation ?? 0) === r.rotation);
    if (i < 0) continue;
    const added = new Set(r.added.map(key));
    const blocked = lo.layout.issues.filter((iss) => iss.instanceIds.includes(ids[i]!) && iss.cells.some((c) => added.has(key(c))));
    if (!blocked.length) continue;
    moved.add(i);
    const name = data.items.get(r.item)?.name ?? data.gear.get(r.item)?.name ?? r.item;
    const by = blocked.flatMap((iss) => (iss.code === 'overlap' ? iss.instanceIds.filter((x) => x !== ids[i]) : [])).map((x) => lo.entries.get(x)?.def.name ?? x);
    const why = by.length
      ? `${[...new Set(by)].join(', ')} ${new Set(by).size > 1 ? 'are' : 'is'} in the way`
      : blocked.some((iss) => iss.code === 'out_of_bounds')
        ? 'it would stick out of the bag'
        : 'it would cover a closed bag cell';
    notes.push({ level: 'warning', message: `${what}: ${name} is one cell longer now and ${why}, so it was moved to the storage box. Drag it back into the bag where it fits.` });
  }
  if (!moved.size) return layout;
  const storage = [...(layout.storage ?? [])];
  layout.placements.forEach((p, k) => {
    if (moved.has(k)) storage.push({ ...(p.id ? { id: p.id } : {}), item: p.item, x: 0, y: 0, rotation: p.rotation ?? 0, supply: p.supply ?? false });
  });
  return { ...layout, placements: layout.placements.filter((_, k) => !moved.has(k)), storage };
}
