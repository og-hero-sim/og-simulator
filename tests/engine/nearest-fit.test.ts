/** findNearestFit: the free spot nearest a given origin (copies land next to what they copy; user, 2026-12-12). */
import { describe, expect, it } from 'vitest';
import { type ShapeDef, buildLayout, createBag, findNearestFit } from '../../src/engine/bag';

const bag = createBag(Array.from({ length: 32 }, () => 1)); // 8 × 4
const defs = new Map<string, ShapeDef>([
  ['rock', { id: 'rock', shape: [{ x: 0, y: 0 }] }],
  ['sword', { id: 'sword', shape: [{ x: 0, y: 0 }, { x: 0, y: 1 }] }],
]);
const lay = (ps: { id: string; item: string; x: number; y: number; rotation?: 0 | 90 | 180 | 270 }[], b = bag) =>
  buildLayout(b, ps.map((p) => ({ instanceId: p.id, itemId: p.item, x: p.x, y: p.y, rotation: p.rotation ?? 0 })), defs);
const ROCK = { cells: [{ x: 0, y: 0 }], dots: [] };
const SWORD = { cells: [{ x: 0, y: 0 }, { x: 0, y: 1 }], dots: [] };

describe('findNearestFit', () => {
  it('picks the free cell right next to the original, not the first free one in the bag', () => {
    // Bag empty except a rock in the middle: the first free spot would be (0,0); the nearest is beside it.
    expect(findNearestFit(lay([{ id: 'r', item: 'rock', x: 4, y: 2 }]), ROCK, 0, { x: 4, y: 2 })).toEqual({ x: 5, y: 2 });
  });

  it('on a tie the order is right, below, left, above', () => {
    const rocks = (...at: [number, number][]) => lay([{ id: 'r', item: 'rock', x: 4, y: 1 }, ...at.map(([x, y], i) => ({ id: `b${i}`, item: 'rock', x, y }))]);
    const near = { x: 4, y: 1 };
    expect(findNearestFit(rocks(), ROCK, 0, near)).toEqual({ x: 5, y: 1 });
    expect(findNearestFit(rocks([5, 1]), ROCK, 0, near)).toEqual({ x: 4, y: 2 });
    expect(findNearestFit(rocks([5, 1], [4, 2]), ROCK, 0, near)).toEqual({ x: 3, y: 1 });
    expect(findNearestFit(rocks([5, 1], [4, 2], [3, 1]), ROCK, 0, near)).toEqual({ x: 4, y: 0 });
  });

  it('keeps the turn, steps round items in the way, and gives null when nothing fits', () => {
    // A sword lying down (90°) at (2,0)-(3,0); a rock blocks (4,0): the copy goes under it.
    const l = lay([
      { id: 's', item: 'sword', x: 2, y: 0, rotation: 90 },
      { id: 'r', item: 'rock', x: 4, y: 0 },
    ]);
    expect(findNearestFit(l, SWORD, 90, { x: 2, y: 0 })).toEqual({ x: 2, y: 1 });
    const tiny = createBag([1, 0, 0, 0, 0, 0, 0, 0]);
    expect(findNearestFit(lay([{ id: 'r', item: 'rock', x: 0, y: 0 }], tiny), ROCK, 0, { x: 0, y: 0 })).toBeNull();
  });
});
