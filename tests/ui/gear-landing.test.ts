/** Where a gear piece picked in the Gear box lands (user, 2026-12-12). */
import { describe, expect, it } from 'vitest';
import { buildLayout, createBag, parseFootprint } from '../../src/engine/bag';
import { gearLanding } from '../../src/ui/state/bagEdit';

const bar = { shape: [{ x: 0, y: 0 }, { x: 1, y: 0 }] } as never;
const one = { shape: [{ x: 0, y: 0 }] } as never;
const fp = parseFootprint('##');
const mask = (w: number, h: number) => Array.from({ length: 6 * 8 }, (_, i) => (i % 8 < w && Math.floor(i / 8) < h ? 1 : 0));

describe('gearLanding', () => {
  it("takes the old piece's spot and turn when it fits there", () => {
    const lay = buildLayout(createBag(mask(4, 4)), [{ instanceId: 'old', itemId: 'bar', x: 1, y: 2, rotation: 90 }], new Map([['bar', bar]]));
    expect(gearLanding(lay, fp, { id: 'old', x: 1, y: 2, rotation: 90 })).toEqual({ x: 1, y: 2, rotation: 90 });
  });
  it('else the first free spot, trying other turns', () => {
    // A 1-wide column: only an upright bar fits.
    const lay = buildLayout(createBag(mask(1, 3)), [], new Map());
    expect(gearLanding(lay, fp)).toEqual({ x: 0, y: 0, rotation: 90 });
  });
  it('no room anywhere: null (it goes to storage)', () => {
    const lay = buildLayout(createBag(mask(2, 1)), [{ instanceId: 'r1', itemId: 'one', x: 0, y: 0, rotation: 0 }], new Map([['one', one]]));
    expect(gearLanding(lay, fp)).toBeNull();
  });
});
