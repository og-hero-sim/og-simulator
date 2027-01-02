/** What the replay shows: where each bag's items sit, and a side as it is at one tick. */
import type { Loadout } from '../loadout';
import type { BagSnapshot, CombatItem, Combatant, FrameSide, ItemNow, Side } from './types';

/** Where each item of a bag sits (combat ids: the enemy's carry its fight prefix). */
export function snapshotBag(lo: Loadout, side: Side, fight: number, prefix: string): BagSnapshot {
  const { bag, layout } = lo;
  const rows: string[] = [];
  for (let y = 0; y < bag.height; y++) rows.push(Array.from({ length: bag.width }, (_, x) => (bag.mask[y * bag.width + x] === 1 ? '1' : '0')).join(''));
  const items = [...layout.items].map(([id, placed]) => ({
    id: prefix + id,
    itemId: placed.placement.itemId,
    rotation: placed.placement.rotation,
    cells: placed.cells.map((c) => ({ x: c.x, y: c.y })),
  }));
  return { side, fight, width: bag.width, height: bag.height, rows, items };
}

/** How far an item is towards its next activation (0–1), or its skill; -1 = it has neither. */
function chargeOf(it: CombatItem): number {
  if (it.baseCooldown !== null && !it.schedule && (it.maxAttacks === null || it.attacks < it.maxAttacks)) return Math.max(0, Math.min(1, it.progress));
  return it.skill?.intervalTicks ? Math.min(1, it.skill.ticks / it.skill.intervalTicks) : -1;
}

/** A Sealed item is disabled through this tick. */
export const isSealed = (it: CombatItem, tick: number): boolean => it.sealedUntil >= tick && it.sealedUntil > 0;

const same = (a: ItemNow, b: ItemNow) => (Object.keys(a) as (keyof ItemNow)[]).every((k) => a[k] === b[k]);

/** `before`: this side's frame before, whose item ids and numbers are used again while they're the same. */
export function frameSide(c: Combatant, tick: number, before: FrameSide | undefined, now: (it: CombatItem) => ItemNow): FrameSide {
  const items = before && before.items.length === c.items.length && c.items.every((it, i) => it.id === before.items[i]) ? before.items : c.items.map((it) => it.id);
  const numbers = c.items.map((it, i) => {
    const n = now(it);
    const was = items === before?.items ? before.numbers[i]! : undefined;
    return was && same(was, n) ? was : n;
  });
  return {
    hp: c.hp,
    maxHp: c.maxHp,
    block: c.block,
    berserk: c.berserkEnabled ? c.berserkStacks : 0,
    statuses: Object.fromEntries([...c.statuses].filter(([, v]) => v.stacks > 0).map(([k, v]) => [k, v.stacks])),
    items,
    charge: c.items.map(chargeOf),
    numbers: before && numbers.every((n, i) => n === before.numbers[i]) && numbers.length === before.numbers.length ? before.numbers : numbers,
    sealed: c.items.filter((it) => isSealed(it, tick)).map((it) => it.id),
  };
}
