/** The optimizer's rotations of an item follow its shape, also after the item editor changed it. */
import { describe, expect, it } from 'vitest';
import type { Item } from '../../src/engine/loader';
import { distinctRotations } from '../../src/engine/optimizer/arrange';
import { combatData } from '../combat-fixture';

describe('rotations of an edited item', () => {
  it("are those of the new shape, not the old one's", () => {
    const data = combatData();
    const blade = data.items.get('blade')!;
    const withShape = (shape: Item['shape']) => ({ ...data, items: new Map(data.items).set('blade', { ...blade, shape, dots: [] }) });
    const square = withShape([{ x: 0, y: 0 }]);
    const corner = withShape([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }]);
    expect(distinctRotations(square, 'blade')).toEqual([0]);
    expect(distinctRotations(corner, 'blade')).toEqual([0, 90, 180, 270]);
    expect(distinctRotations(square, 'blade')).toEqual([0]);
  });
});
