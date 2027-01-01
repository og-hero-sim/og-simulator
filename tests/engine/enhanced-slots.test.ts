/** Venom's and Cecilia's enhanced slots in the puzzles (owner, 2026-12-30: "You also need to let me place venom and Cecelia tiles"). */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bestSlots, enhancerOf, slotIssue, toggleEnhancedCell } from '../../src/engine/enhanced';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { makePuzzle } from '../../src/engine/placement/puzzle';
import { decodePuzzle, encodePuzzle } from '../../src/engine/placement/code';

const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
/** The first puzzle whose hero has the skill. One at a time: dealing a puzzle fights, so making many takes minutes. */
function withSlots() {
  for (let i = 0; i < 300; i++) {
    const q = makePuzzle(data, `slot-${i}`);
    if (enhancerOf(data, q.profile, q.layout.hero)) return q;
  }
  throw new Error('no puzzle with enhanced slots');
}
const p = withSlots();
const count = enhancerOf(data, p.profile, p.layout.hero)!.count;

describe('enhanced slots', () => {
  it('no more than the skill has, and only on slots of the bag', () => {
    const lo = buildLoadout(data, p.profile, p.layout);
    const free = lo.bag.mask.flatMap((v, i) => (v ? [{ x: i % lo.bag.width, y: Math.floor(i / lo.bag.width) }] : []));
    let marked = toggleEnhancedCell([], free[0]!.x, free[0]!.y, count);
    expect(marked).toEqual([free[0]]);
    expect(toggleEnhancedCell(marked, free[0]!.x, free[0]!.y, count)).toEqual([]);
    for (const c of free.slice(1, 6)) marked = toggleEnhancedCell(marked, c.x, c.y, count);
    expect(marked).toHaveLength(count);
    expect(slotIssue(data, p.profile, { ...p.layout, enhanced_cells: marked })).toBeNull();
    expect(slotIssue(data, p.profile, { ...p.layout, enhanced_cells: free.slice(0, count + 1) })).toBeTruthy();
    expect(slotIssue(data, p.profile, { ...p.layout, enhanced_cells: [{ x: 40, y: 0 }] })).toBeTruthy();
    const back = decodePuzzle(data, encodePuzzle(data, p, p.layout.placements, marked));
    expect(back.ok && back.slots).toEqual(marked);
  });

  it('are picked by trying each item', () => {
    const g = bestSlots(data, p.profile, p.layout);
    let r = g.next();
    let last = r.value[0]!;
    // Whatever scores best in a round is kept: here the last one offered.
    while (!r.done) {
      last = r.value.at(-1)!;
      r = g.next(r.value.map((_, i) => i));
    }
    expect(r.value).toEqual(last);
    expect(r.value).toHaveLength(count);
  });
});
