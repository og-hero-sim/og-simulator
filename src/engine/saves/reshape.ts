/**
 * After a build is read: a reshaped item (migrate.ts, RESHAPED_ITEMS_V10 and _V14) whose new cells are blocked
 * (outside the bag, on a closed cell or on another item) takes the next place its new shape can lie over the old
 * one. If none is free it goes to the storage box with a note, so the build still loads and plays without it
 * overlapping anything. Only the new cells count: a placement that was already broken stays as it was.
 */
import { applySetup } from '../layoutSetup';
import type { GameData } from '../loader';
import { buildLoadout } from '../loadout';
import type { LayoutData } from '../model';
import { accountToProfile, AccountFileSchema } from './files';
import type { ReshapedPlacement } from './migrate';
import type { SaveNote } from './salvage';

type Placement = LayoutData['placements'][number];
const key = (c: { x: number; y: number }) => `${c.x},${c.y}`;

/** The instance ids buildLoadout gives placements (same rule: the saved id, else item#n in order). */
function instanceIds(placements: readonly Placement[]): string[] {
  const counters = new Map<string, number>();
  return placements.map((p) => {
    if (p.id) return p.id;
    const n = (counters.get(p.item) ?? 0) + 1;
    counters.set(p.item, n);
    return `${p.item}#${n}`;
  });
}

export function settleReshaped(layout: LayoutData, reshaped: readonly ReshapedPlacement[], data: GameData, notes: SaveNote[], what = 'Build'): LayoutData {
  if (!reshaped.length) return layout;
  const profile = applySetup(accountToProfile(AccountFileSchema.parse({})), layout.setup);
  let placements = [...layout.placements];
  const stored: Placement[] = [];

  /** Why the new cells of placement i are blocked, or null if they're free. */
  const blockedBy = (tried: Placement[], i: number, cells: ReshapedPlacement['added']): string | null => {
    const lo = buildLoadout(data, profile, { ...layout, placements: tried });
    const id = instanceIds(tried)[i]!;
    const added = new Set(cells.map(key));
    const blocked = lo.layout.issues.filter((iss) => iss.instanceIds.includes(id) && iss.cells.some((c) => added.has(key(c))));
    if (!blocked.length) return null;
    const by = new Set(blocked.flatMap((iss) => (iss.code === 'overlap' ? iss.instanceIds.filter((x) => x !== id) : [])).map((x) => lo.entries.get(x)?.def.name ?? x));
    if (by.size) return `${[...by].join(', ')} ${by.size > 1 ? 'are' : 'is'} in the way`;
    return blocked.some((iss) => iss.code === 'out_of_bounds') ? 'it would stick out of the bag' : 'it would cover a closed bag cell';
  };

  // Settled copies are skipped, so two copies on the same spot are each looked at once.
  const settled = new Set<Placement>();
  for (const r of reshaped) {
    const i = placements.findIndex((p) => !settled.has(p) && p.item === r.item && p.x === r.x && p.y === r.y && (p.rotation ?? 0) === r.rotation);
    if (i < 0) continue;
    const old = placements[i]!;
    const why = blockedBy(placements, i, r.added);
    if (why === null) {
      settled.add(old);
      continue;
    }
    const other = (r.alternatives ?? [])
      .map((a) => ({ added: a.added, tried: placements.map((p, k) => (k === i ? { ...p, x: a.x, y: a.y } : p)) }))
      .find((a) => blockedBy(a.tried, i, a.added) === null);
    if (other) {
      placements = other.tried;
      settled.add(placements[i]!);
      continue;
    }
    placements = placements.filter((_, k) => k !== i);
    stored.push(old);
    const name = data.items.get(r.item)?.name ?? data.gear.get(r.item)?.name ?? r.item;
    notes.push({ level: 'warning', message: `${what}: ${name} ${r.change} and ${why}, so it was moved to the storage box. Drag it back into the bag where it fits.` });
  }
  if (!stored.length) return { ...layout, placements };
  const storage = [...(layout.storage ?? []), ...stored.map((p) => ({ ...(p.id ? { id: p.id } : {}), item: p.item, x: 0, y: 0, rotation: p.rotation ?? 0, supply: p.supply ?? false }))];
  return { ...layout, placements, storage };
}
