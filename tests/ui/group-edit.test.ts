/**
 * Several selected items move and turn as one piece (user, 2026-12-12): arrows, space (round the selection's
 * middle) and dragging one of them; a move that would put any of them off the bag or on another item is refused.
 * Deleting a pet spawn moves it to the storage box's bottom-right corner instead of doing nothing.
 */
import { describe, expect, it } from 'vitest';
import { type Cell, footprintOf, placeFootprint } from '../../src/engine/bag';
import { buildLoadout } from '../../src/engine/loadout';
import { LayoutSchema } from '../../src/engine/model';
import type { DragItem } from '../../src/ui/drag';
import { dropInBin, groupLanding, keyOnGroup, keyOnSelected, removeItem } from '../../src/ui/state/bagEdit';
import { type UiLayout, withIds } from '../../src/ui/state/layoutOps';
import { makeData, makeProfile } from '../helpers';

const data = makeData();
const profile = makeProfile(data);
const FULL = Array.from({ length: 32 }, () => 1); // 8 × 4, every cell usable

const ui = (placements: { id: string; item: string; x: number; y: number; rotation?: 0 | 90 | 180 | 270 }[], mask = FULL): UiLayout =>
  withIds(LayoutSchema.parse({ bag: { mask }, placements: placements.map((p) => ({ rotation: 0, ...p })) }));
const lo = (l: UiLayout) => buildLoadout(data, profile, l as Parameters<typeof buildLoadout>[2]);
const at = (l: UiLayout, id: string) => {
  const p = l.placements.find((q) => q.id === id)!;
  return { x: p.x, y: p.y, rotation: p.rotation };
};
const cellsOf = (l: UiLayout, id: string) => lo(l).layout.items.get(id)!.cells.map((c) => `${c.x},${c.y}`).sort();
const key = (l: UiLayout, ids: string[], a: Parameters<typeof keyOnGroup>[3]) => keyOnGroup(l, lo(l), ids, a)!;

describe('moving several selected items', () => {
  const start = ui([
    { id: 's', item: 'sword', x: 0, y: 0 }, // (0,0) (0,1)
    { id: 'r', item: 'rock', x: 1, y: 0 },
  ]);

  it('arrows move the whole group one cell, keeping its shape (into cells the group itself leaves)', () => {
    const r = key(start, ['s', 'r'], 'right');
    expect(r.valid).toBe(true);
    expect(at(r.layout, 's')).toEqual({ x: 1, y: 0, rotation: 0 });
    expect(at(r.layout, 'r')).toEqual({ x: 2, y: 0, rotation: 0 });
    const d = key(r.layout, ['s', 'r'], 'down');
    expect(d.valid).toBe(true);
    expect(at(d.layout, 's')).toEqual({ x: 1, y: 1, rotation: 0 });
    expect(at(d.layout, 'r')).toEqual({ x: 2, y: 1, rotation: 0 });
  });

  it('a move off the bag is refused for the whole group (no item is squeezed back in on its own)', () => {
    expect(key(start, ['s', 'r'], 'left').valid).toBe(false);
    expect(key(start, ['s', 'r'], 'up').valid).toBe(false);
    // Onto an unusable cell inside the bag too.
    const holed = ui([{ id: 's', item: 'sword', x: 0, y: 0 }, { id: 'r', item: 'rock', x: 1, y: 0 }], FULL.map((v, i) => (i === 2 ? 0 : v)));
    expect(key(holed, ['s', 'r'], 'right').valid).toBe(false);
  });

  it('a move onto an item outside the selection is refused', () => {
    const l = ui([...start.placements, { id: 'b', item: 'rock', x: 2, y: 0 }]);
    expect(key(l, ['s', 'r'], 'right').valid).toBe(false);
    // With the blocker selected too, they all move.
    const all = key(l, ['s', 'r', 'b'], 'right');
    expect(all.valid).toBe(true);
    expect(at(all.layout, 'b')).toEqual({ x: 3, y: 0, rotation: 0 });
  });

  it('items in the storage box are left out of a move', () => {
    const l: UiLayout = { ...start, storage: [{ id: 'st', item: 'rock', x: 0.5, y: 0.5, rotation: 0, supply: false }] };
    const r = key(l, ['s', 'r', 'st'], 'right');
    expect(r.valid).toBe(true);
    expect(r.layout.storage).toEqual(l.storage);
  });
});

describe('turning several selected items', () => {
  it('space turns the group a quarter clockwise round its middle, each item turned too', () => {
    // Sword standing at (0,0)-(0,1), rock at (1,0): a 2 × 2 box.
    const l = ui([
      { id: 's', item: 'sword', x: 0, y: 0 },
      { id: 'r', item: 'rock', x: 1, y: 0 },
    ]);
    const r = key(l, ['s', 'r'], 'rotate');
    expect(r.valid).toBe(true);
    expect(at(r.layout, 's').rotation).toBe(90);
    expect(cellsOf(r.layout, 's')).toEqual(['0,0', '1,0']); // the sword lies along the top
    expect(cellsOf(r.layout, 'r')).toEqual(['1,1']); // the rock went from the top-right to the bottom-right
  });

  it('four turns bring an odd-shaped group back where it was', () => {
    // A 1 × 3 column: sword (2,0)-(2,1) and rock (2,2), in a bag with room round it.
    let l = ui([
      { id: 's', item: 'sword', x: 2, y: 0 },
      { id: 'r', item: 'rock', x: 2, y: 2 },
    ]);
    const first = l.placements.map((p) => ({ ...p }));
    for (let k = 0; k < 4; k++) {
      const r = key(l, ['s', 'r'], 'rotate');
      expect(r.valid).toBe(true);
      l = r.layout;
    }
    expect(l.placements).toEqual(first);
  });

  it("dots turn with the group: an item's dot stays on the item it touched", () => {
    // Scope "o##" with its origin at (2,1): cells (2,1) (3,1), its dot on (1,1) where the rock is.
    const l = ui([
      { id: 'sc', item: 'scope', x: 2, y: 1 },
      { id: 'r', item: 'rock', x: 1, y: 1 },
    ]);
    const dotOf = (x: UiLayout) => {
      const p = x.placements.find((q) => q.id === 'sc')!;
      return placeFootprint(footprintOf(data.items.get('scope')!)!, p).dots.map((c: Cell) => `${c.x},${c.y}`);
    };
    let cur = l;
    expect(dotOf(cur)).toEqual(cellsOf(cur, 'r'));
    for (let k = 0; k < 3; k++) {
      const r = key(cur, ['sc', 'r'], 'rotate');
      expect(r.valid).toBe(true);
      cur = r.layout;
      expect(dotOf(cur)).toEqual(cellsOf(cur, 'r'));
    }
  });

  it('a turn that would go off the bag or onto another item is refused', () => {
    // A row of three along the bottom edge: turning it stands it up past the bottom.
    const edge = ui([
      { id: 'a', item: 'rock', x: 0, y: 3 },
      { id: 'b', item: 'rock', x: 1, y: 3 },
      { id: 'c', item: 'rock', x: 2, y: 3 },
    ]);
    expect(key(edge, ['a', 'b', 'c'], 'rotate').valid).toBe(false);
    // In the middle it fits, unless something else sits where it'd turn to.
    const mid = ui([
      { id: 'a', item: 'rock', x: 2, y: 1 },
      { id: 'b', item: 'rock', x: 3, y: 1 },
      { id: 'c', item: 'rock', x: 4, y: 1 },
    ]);
    expect(key(mid, ['a', 'b', 'c'], 'rotate').valid).toBe(true);
    const blocked = ui([...mid.placements, { id: 'x', item: 'rock', x: 3, y: 0 }]);
    expect(key(blocked, ['a', 'b', 'c'], 'rotate').valid).toBe(false);
  });
});

describe('dragging one of several selected items', () => {
  const l = ui([
    { id: 's', item: 'sword', x: 0, y: 0 },
    { id: 'r', item: 'rock', x: 1, y: 0 },
  ]);
  const held = (rotation: 0 | 90 | 180 | 270 = 0, grab = 0): DragItem => ({ kind: 'placed', id: 's', item: 'sword', rotation, grab, inCell: { x: 0.5, y: 0.5 }, scope: 'build' });

  it('moves the whole group so the held cell is under the pointer, and previews every cell', () => {
    const g = groupLanding(l, lo(l), ['s', 'r'], held(), 4, 2)!;
    expect(g.valid).toBe(true);
    expect(at(g.layout, 's')).toEqual({ x: 4, y: 2, rotation: 0 });
    expect(at(g.layout, 'r')).toEqual({ x: 5, y: 2, rotation: 0 });
    expect(g.cells.map((c) => `${c.x},${c.y}`).sort()).toEqual(['4,2', '4,3', '5,2']);
  });

  it('turning the held item (space while dragging) turns the whole group', () => {
    const g = groupLanding(l, lo(l), ['s', 'r'], held(90), 4, 1)!;
    expect(g.valid).toBe(true);
    expect(at(g.layout, 's').rotation).toBe(90);
    expect(at(g.layout, 'r').rotation).toBe(90);
    // Same shape as turning it with space: the sword along the top, the rock under its right end.
    const sw = cellsOf(g.layout, 's');
    expect(sw).toContain('4,1');
    expect(sw).toHaveLength(2);
    const [rx, ry] = cellsOf(g.layout, 'r')[0]!.split(',').map(Number);
    expect(sw).toContain(`${rx},${ry! - 1}`);
  });

  it('a drop off the bag or onto another item is invalid', () => {
    expect(groupLanding(l, lo(l), ['s', 'r'], held(), 7, 0)!.valid).toBe(false); // the rock would hang off the right
    const blocked = ui([...l.placements, { id: 'x', item: 'rock', x: 5, y: 2 }]);
    expect(groupLanding(blocked, lo(blocked), ['s', 'r'], held(), 4, 2)!.valid).toBe(false);
  });

  it("isn't a group drag when the held item isn't one of the selected", () => {
    expect(groupLanding(l, lo(l), ['r'], held(), 4, 2)).toBeNull();
  });
});

describe('deleting pet spawns', () => {
  const l = ui([
    { id: 'e', item: 'egg', x: 0, y: 0 },
    { id: 'r', item: 'rock', x: 1, y: 0 },
  ]);

  it('Delete on a pet spawn in the bag moves it to the bottom-right corner of the storage box', () => {
    const r = keyOnSelected(l, lo(l), 'e', 'remove')!;
    expect(r.selected).toBeNull();
    expect(r.layout!.placements.map((p) => p.id)).toEqual(['r']);
    expect(r.layout!.storage).toEqual([expect.objectContaining({ id: 'e', item: 'egg', x: 1, y: 1 })]);
  });

  it('a pet spawn already in the storage box goes to its corner too; other items are still removed', () => {
    const s: UiLayout = { ...l, storage: [{ id: 'e2', item: 'egg', x: 0.2, y: 0.1, rotation: 90, supply: false }] };
    const r = keyOnSelected(s, lo(s), 'e2', 'remove')!;
    expect(r.layout!.storage).toEqual([{ id: 'e2', item: 'egg', x: 1, y: 1, rotation: 90, supply: false }]);
    expect(removeItem(l, lo(l), 'r').placements.map((p) => p.id)).toEqual(['e']);
  });

  it('dragging a pet spawn out of the Bag box stores it the same way', () => {
    const d: DragItem = { kind: 'placed', id: 'e', item: 'egg', rotation: 0, grab: 0, inCell: { x: 0.5, y: 0.5 }, scope: 'build' };
    const r = dropInBin(l, d, lo(l));
    expect(r.placements.map((p) => p.id)).toEqual(['r']);
    expect(r.storage?.[0]).toMatchObject({ id: 'e', x: 1, y: 1 });
  });
});

describe('turning one item round the centre of its cells', () => {
  it("doesn't creep toward the top-left: four turns bring a 1 × 2 item back where it was", async () => {
    const { setSettings, DEFAULT_SETTINGS } = await import('../../src/ui/settings');
    const { turnInBag } = await import('../../src/ui/state/bagEdit');
    setSettings({ ...DEFAULT_SETTINGS, placedSquarePivot: 'center', placedOtherPivot: 'center' });
    try {
      const l = ui([{ id: 's', item: 'sword', x: 3, y: 1 }]);
      let p = { id: 's', item: 'sword', x: 3, y: 1, rotation: 0 as 0 | 90 | 180 | 270 };
      const seen: string[] = [];
      for (let k = 0; k < 4; k++) {
        p = { ...p, ...turnInBag(lo(l), p) };
        seen.push(`${p.x},${p.y}`);
      }
      expect(p).toMatchObject({ x: 3, y: 1, rotation: 0 });
      // Like the hand of a clock: its upper cell stays put, and the other one goes left, up, right and back down
      // (Discord suggestion, 2027-01-02: it swung forth and back between two spots).
      expect(seen).toEqual(['2,1', '3,0', '3,1', '3,1']);
    } finally {
      setSettings({ ...DEFAULT_SETTINGS });
    }
  });
});
