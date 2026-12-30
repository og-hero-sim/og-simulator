// @vitest-environment jsdom
/** A finger selects what it touches: the item before it keeps neither its edge nor its dots (owner's screenshot, 2026-12-30). */
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildLayout, createBag, footprintOf } from '../../src/engine/bag';
import { loadGameDataFromDir, readDataDir } from '../../src/engine/loader-node';
import { PuzzlePage } from '../../src/ui/components/PuzzlePage';
import { firstSpot } from '../../src/ui/state/bagEdit';
import { enginePool } from '../../src/ui/workers/pool';

const { data: all } = loadGameDataFromDir(join(__dirname, '../../data'));
enginePool().setData(readDataDir(join(__dirname, '../../data')));
const data = { ...all, arena_builds: ['master', 'diamond', 'platinum'].flatMap((l) => all.arena_builds.filter((b) => b.league === l && !b.any_coins).slice(0, 3)) };

beforeEach(() => localStorage.clear());
afterEach(cleanup);

/** jsdom has no pointer events with a type of their own. */
const point = (el: Element, name: 'pointermove' | 'pointerdown' | 'pointerup', pointerType: 'touch' | 'mouse') => fireEvent(el, Object.assign(new MouseEvent(name, { bubbles: true, button: 0 }), { pointerType }));

/** What a phone sends for a tap: the finger's own events, then a pretend mouse that never leaves. */
function tap(el: Element) {
  for (const name of ['pointerdown', 'pointerup'] as const) point(el, name, 'touch');
  fireEvent.mouseEnter(el);
  fireEvent.click(el);
}

describe('touching an item in the bag', () => {
  it('selects it and lets go of the one before', () => {
    render(<PuzzlePage data={data} say={() => {}} link="arena-diamond-2026-12-30" />);
    const cells = () => [...screen.getByRole('grid', { name: 'Backpack' }).querySelectorAll<HTMLElement>('.item-cell')];
    const ids = [...new Set(cells().map((c) => c.dataset.item!))];
    const at = (id: string) => cells().find((c) => c.dataset.item === id)!;
    const marked = (cls: string) => [...new Set(cells().filter((c) => c.classList.contains(cls)).map((c) => c.dataset.item))];
    tap(at(ids[0]!));
    expect(marked('selected')).toEqual([ids[0]]);
    expect(marked('hovered')).toEqual([]);
    // Only pressed (a drag or a long press sends no pretend mouse).
    point(at(ids[1]!), 'pointerdown', 'touch');
    point(at(ids[1]!), 'pointerup', 'touch');
    expect(marked('selected')).toEqual([ids[1]]);
    expect(marked('hovered')).toEqual([]);
    // A mouse still hovers.
    fireEvent.mouseEnter(at(ids[0]!));
    expect(marked('hovered')).toEqual([]);
    point(document.body, 'pointermove', 'mouse');
    fireEvent.mouseEnter(at(ids[0]!));
    expect(marked('hovered')).toEqual([ids[0]]);
  });
});

describe('an item clicked in the list', () => {
  it('is turned when it only fits that way (owner, 2026-12-30)', () => {
    const fp = footprintOf(data.items.get('longsword')!)!;
    const long = { w: Math.max(...fp.cells.map((c) => c.x)) + 1, h: Math.max(...fp.cells.map((c) => c.y)) + 1 };
    expect(long.h).toBeGreaterThan(long.w);
    // A bag 8 wide of which only `w` x `h` cells can be used.
    const bag = (w: number, h: number) => buildLayout(createBag(Array.from({ length: 48 }, (_, i) => (i % 8 < w && Math.floor(i / 8) < h ? 1 : 0))), [], new Map());
    expect(firstSpot(bag(long.w, long.h), fp)?.rotation).toBe(0);
    expect(firstSpot(bag(long.h, long.w), fp)?.rotation).toBe(90);
    expect(firstSpot(bag(1, 1), fp)).toBeNull();
  });
});
