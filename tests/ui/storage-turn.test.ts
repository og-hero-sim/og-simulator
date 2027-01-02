// @vitest-environment jsdom
/** An item in the storage turns the way the settings say, like one in the bag (Discord suggestion, 2027-01-02). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildLoadout } from '../../src/engine/loadout';
import { DEFAULT_SETTINGS, setSettings } from '../../src/ui/settings';
import { keyOnSelected } from '../../src/ui/state/bagEdit';
import { type UiLayout, withIds } from '../../src/ui/state/layoutOps';
import { setStorageBox, setStoragePointer } from '../../src/ui/state/storageBox';
import { makeData, makeProfile } from '../helpers';

const data = makeData();
const profile = makeProfile(data);
/** A sword (1 wide, 2 tall) in a storage of 8 × 4 cells, with its corner at column x, row y. */
const start = (x: number, y: number) => withIds({ bag: { width: 8, height: 4, mask: Array.from({ length: 32 }, () => 1) }, placements: [], storage: [{ id: 's', item: 'sword', x: x / 8, y: y / 4, rotation: 0 }] } as never) as UiLayout;
function turns(l: UiLayout, n: number, scope = 'puzzle') {
  const seen: string[] = [];
  for (let k = 0; k < n; k++) {
    l = keyOnSelected(l, buildLoadout(data, profile, l as Parameters<typeof buildLoadout>[2]), 's', 'rotate', scope)!.layout!;
    const s = l.storage![0]!;
    seen.push(`${Number((s.x * 8).toFixed(3))},${Number((s.y * 4).toFixed(3))} ${s.rotation}`);
  }
  return seen;
}

beforeEach(() => setStorageBox('puzzle', { w: 8, h: 4 }));
afterEach(() => {
  setStorageBox('puzzle', null);
  setSettings({ ...DEFAULT_SETTINGS });
});

describe('turning an item in the storage', () => {
  it('keeps its top-left corner by default, or the corner picked', () => {
    expect(turns(start(3, 1), 2)).toEqual(['3,1 90', '3,1 180']);
    setSettings({ placedOtherPivot: 'bottom-right' });
    expect(turns(start(3, 1), 2)).toEqual(['2,2 90', '3,1 180']);
  });

  it('goes round its centre as in the bag, and is back after four turns', () => {
    setSettings({ placedOtherPivot: 'center' });
    expect(turns(start(3, 1), 4)).toEqual(['2,1 90', '3,0 180', '3,1 270', '3,1 0']);
  });

  it('keeps the tile under the pointer, and uses the centre when the pointer is elsewhere', () => {
    setSettings({ placedOtherPivot: 'cursor' });
    setStoragePointer('puzzle', { x: 3.5, y: 2.5 });
    expect(turns(start(3, 1), 4)).toEqual(['3,2 90', '3,2 180', '2,2 270', '3,1 0']);
    setStoragePointer('puzzle', { x: 7.5, y: 0.5 });
    expect(turns(start(3, 1), 1)).toEqual(['2,1 90']);
  });
});
