// @vitest-environment jsdom
/** The Build page's boxes where a player puts them (Discord suggestion, 2026-12-27). */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BOXES, type BoxId, boxesIn, dragBorder, dropAt, GAP, moveBox, neighbour, type Node, placeBoxes, readArrangement, readPuzzleArrangement, type Rect, swapBoxes, takeOut, usualPlaces, usualPuzzlePlaces } from '../../src/ui/arrange';
import { ArrangeLayer } from '../../src/ui/components/ArrangeLayer';
import { floatBoxBeside } from '../../src/ui/itemFloat';

afterEach(cleanup);
const [W, H] = [1674, 901];
const list = (t: Node, folded?: Set<string>) => Object.entries(placeBoxes(t, W, H, folded).boxes) as [BoxId, Rect][];
/** No box over another, none outside the page. */
const tidyPage = (t: Node) => {
  const all = list(t);
  for (const [id, r] of all) {
    expect(r.x >= -0.01 && r.y >= -0.01 && r.x + r.w <= W + 0.01 && r.y + r.h <= H + 0.01, `${id} is on the page`).toBe(true);
    for (const [other, o] of all) if (other !== id) expect(r.x + r.w <= o.x + 0.01 || o.x + o.w <= r.x + 0.01 || r.y + r.h <= o.y + 0.01 || o.y + o.h <= r.y + 0.01, `${id} and ${other}`).toBe(true);
  }
};

describe('the places', () => {
  const usual = usualPlaces();
  it('start as they are, with every box once', () => {
    expect(boxesIn(usual).sort()).toEqual(BOXES.filter((b) => b !== 'details').sort());
    tidyPage(usual);
    const { boxes } = placeBoxes(usual, W, H);
    expect(boxes.items!.x).toBeGreaterThan(boxes.bag!.x);
    expect(boxes.build!.y).toBe(0);
  });
  it('any box can go beside any other, on every side, and nothing overlaps', () => {
    for (const id of BOXES)
      for (const target of [...BOXES, null])
        for (const side of ['left', 'right', 'top', 'bottom'] as const) {
          if (id === target || target === 'details') continue;
          const t = moveBox(usual, id, target, side);
          expect(boxesIn(t).filter((b) => b === id)).toHaveLength(1);
          expect(boxesIn(t).length).toBe(id === 'details' ? 9 : 8);
          tidyPage(t);
          expect(readArrangement(JSON.parse(JSON.stringify(t)))).toBeTruthy();
        }
  });
  it('puts a box where it was dropped', () => {
    const b = placeBoxes(moveBox(usual, 'items', null, 'left', 0.3), W, H).boxes;
    expect(b.items!.x).toBe(0);
    expect(b.items!.h).toBe(H);
    const c = placeBoxes(moveBox(usual, 'pets', 'bag', 'bottom', 0.2), W, H).boxes;
    expect(c.pets!.y).toBeCloseTo(c.bag!.y + c.bag!.h + GAP);
    expect(c.pets!.w).toBeCloseTo(c.bag!.w);
  });
  it('trade places, and item details can go back to having none', () => {
    const [a, b] = [placeBoxes(usual, W, H).boxes, placeBoxes(swapBoxes(usual, 'bag', 'items'), W, H).boxes];
    expect(b.bag!.x).toBeCloseTo(a.items!.x, -2);
    expect(takeOut(moveBox(usual, 'details', 'bag', 'bottom'), 'details')).toMatchObject({ dir: 'row' });
    expect(boxesIn(takeOut(usual, 'bag'))).toContain('bag');
  });
  it('a dragged line gives one side what the other loses, down to what it needs', () => {
    const { borders, boxes } = placeBoxes(usual, W, H);
    const line = borders.find((b) => b.dir === 'row' && b.path.length === 0)!;
    const after = placeBoxes(dragBorder(usual, line, 100, W, H), W, H).boxes;
    expect(after.items!.w).toBeCloseTo(boxes.items!.w - 100);
    // Only the boxes at the line: the bag gets it all, Hero and Pets beyond it keep their width.
    expect(after.bag!.w).toBeCloseTo(boxes.bag!.w + 100);
    expect(after.pets!.w).toBeCloseTo(boxes.pets!.w);
    const most = placeBoxes(dragBorder(usual, line, 5000, W, H), W, H).boxes;
    expect(most.items!.w).toBeGreaterThanOrEqual(249);
    tidyPage(dragBorder(usual, line, -5000, W, H));
  });
  it('a folded box is only its title; the others in its column take the room', () => {
    const open = placeBoxes(usual, W, H).boxes;
    const { boxes } = placeBoxes(usual, W, H, new Set(['pets']));
    expect(boxes.pets!.h).toBeLessThan(60);
    expect(boxes.gear!.h).toBeGreaterThan(open.gear!.h);
  });
  it('reads a drop: the nearest side, the middle to trade, the page edge for a whole side', () => {
    const { boxes } = placeBoxes(usual, W, H);
    const bag = boxes.bag!;
    expect(dropAt(boxes, W, H, 'pets', bag.x + bag.w / 2, bag.y + bag.h / 2)).toMatchObject({ target: 'bag', side: 'swap' });
    expect(dropAt(boxes, W, H, 'pets', bag.x + bag.w / 2, bag.y + bag.h - 20)).toMatchObject({ target: 'bag', side: 'bottom' });
    expect(dropAt(boxes, W, H, 'pets', 3, 400)).toMatchObject({ target: null, side: 'left' });
    expect(dropAt(boxes, W, H, 'bag', bag.x + 50, bag.y + 50)).toBeNull();
    expect(dropAt(boxes, W, H, 'details', bag.x + bag.w / 2, bag.y + bag.h / 2)!.side).not.toBe('swap');
    expect(neighbour(boxes, 'bag', 'right')).toBe('items');
    expect(neighbour(boxes, 'bag', 'top')).toBe('build');
  });
  it('a saved arrangement that is broken or misses a box counts as none', () => {
    expect(readArrangement(null)).toBeNull();
    expect(readArrangement({ box: 'bag', size: 1 })).toBeNull();
    expect(readArrangement({ dir: 'row', size: 1, of: [usual, { box: 'bag', size: 1 }] })).toBeNull();
    expect(readArrangement({ ...usual, size: 'x' })).toBeNull();
  });
  it('floating details keep off the bag and the item list wherever those are', () => {
    const page = { left: 210, top: 12, right: 1890, bottom: 913 };
    const side = { left: 0, top: 0, right: 200, bottom: 925 };
    const items = { left: 210, top: 12, right: 800, bottom: 913 };
    const bag = { left: 1060, top: 110, right: 1890, bottom: 913 };
    const f = floatBoxBeside(side, page, [bag, items], 925);
    expect(f.left).toBeGreaterThanOrEqual(items.right);
    expect(f.left + f.width).toBeLessThanOrEqual(bag.left);
  });
});

describe("a puzzle's boxes (Discord suggestion, 2027-01-02)", () => {
  it('start as they are; any can go beside any other, and only an arena puzzle has a shop', () => {
    for (const shop of [false, true]) {
      const usual = usualPuzzlePlaces(shop, (id) => ({ score: { w: 320, h: 400 }, play: { w: 700, h: H }, items: { w: 630, h: H } })[id as 'score'] ?? null);
      const { boxes } = placeBoxes(usual, W, H);
      expect(Object.keys(boxes).sort()).toEqual(['info', ...(shop ? ['items'] : []), 'play', 'score']);
      expect(boxes.score!.h).toBeCloseTo(400, 0);
      expect(boxes.info!.y).toBeCloseTo(400 + GAP, 0);
      const ids = Object.keys(boxes) as BoxId[];
      for (const id of ids)
        for (const target of [...ids, null])
          for (const side of ['left', 'right', 'top', 'bottom'] as const) {
            if (id === target) continue;
            const t = moveBox(usual, id, target, side);
            expect(boxesIn(t).sort()).toEqual([...ids].sort());
            tidyPage(t);
            expect(readPuzzleArrangement(JSON.parse(JSON.stringify(t)), shop)).toBeTruthy();
          }
      expect(readPuzzleArrangement(usual, !shop)).toBeNull();
    }
    expect(readPuzzleArrangement(usualPlaces(), true)).toBeNull();
  });
});

describe('arranging them', () => {
  const show = (tree = usualPlaces()) => {
    const onChange = vi.fn();
    const all = { onChange, onReset: vi.fn(), onDone: vi.fn() };
    render(<ArrangeLayer tree={tree} width={W} height={H} folded={new Set()} arranging {...all} />);
    return all;
  };
  const at = (el: Element, type: string, where: MouseEventInit) => fireEvent(el, new MouseEvent(type, { bubbles: true, ...where }));
  it('drags a box beside another, and trades places with the arrow keys', () => {
    const { onChange } = show();
    const { boxes } = placeBoxes(usualPlaces(), W, H);
    const grab = screen.getByRole('button', { name: 'Move Items' });
    at(grab, 'pointerdown', { button: 0, clientX: 1500, clientY: 300 });
    at(grab, 'pointermove', { clientX: 4, clientY: 300 });
    at(grab, 'pointerup', { clientX: 4, clientY: 300 });
    expect(placeBoxes(onChange.mock.lastCall![0], W, H).boxes.items!.x).toBe(0);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Move Bag' }), { key: 'ArrowRight' });
    expect(placeBoxes(onChange.mock.lastCall![0], W, H).boxes.bag!.x).toBeGreaterThan(boxes.bag!.x);
  });
  it('gives item details a box and takes it away', () => {
    const { onChange } = show();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Give Item details a box' }), { key: 'Enter' });
    const withBox = onChange.mock.lastCall![0] as Node;
    expect(boxesIn(withBox)).toContain('details');
    cleanup();
    const again = show(withBox);
    fireEvent.click(screen.getByRole('button', { name: 'No box for Item details' }));
    expect(boxesIn(again.onChange.mock.lastCall![0])).not.toContain('details');
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(again.onReset).toHaveBeenCalled();
  });
});
