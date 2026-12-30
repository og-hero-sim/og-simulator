/**
 * Taking an item out of a bag by dragging it off (user, 2026-10-20), the same on every page with a bag: let go in another box
 * of the page (or in the gap nearest to one), it's removed. In the bag's own box, off the bag, it goes back.
 */
import { type DragItem, dragUnder, nearestBox, useDragState, useDropElsewhere } from '../drag';
import { TrashIcon } from './BuildPicker';

/** The page of each bag, and the box the bag is in. */
const PAGES = {
  build: { page: '.main.build', bag: 'bag-box' },
  arena: { page: '.main.puzzle', bag: 'puzzle-bag' },
  puzzle: { page: '.main.puzzle', bag: 'puzzle-bag' },
} as const;
type Scope = keyof typeof PAGES;

/** The other box an item let go at (x, y) lands in; null in the bag's own. */
function otherBoxAt(scope: Scope, x: number, y: number, under: Element | null): Element | null {
  const { page, bag } = PAGES[scope];
  const at = document.querySelector(page);
  if (!at) return null;
  const boxes = [...at.querySelectorAll(`.${bag}, .panel`)].filter((b) => b.classList.contains(bag) || !b.closest(`.${bag}`));
  const box = nearestBox(boxes, x, y, under);
  return box && !box.classList.contains(bag) ? box : null;
}

export const useDragOff = (scope: Scope, remove: (d: DragItem) => void) =>
  useDropElsewhere(scope, (d, x, y, under) => {
    if (d.kind !== 'item' && otherBoxAt(scope, x, y, under)) remove(d);
  });

/** While a bag's item is held over another box: letting go there removes it. */
export function RemoveOverlay({ scope, text = 'Remove item' }: { scope: Scope; text?: string }) {
  const d = useDragState();
  if (!d || d.kind === 'item' || d.scope !== scope) return null;
  const r = otherBoxAt(scope, d.x, d.y, dragUnder())?.getBoundingClientRect();
  if (!r) return null;
  return (
    <div className="remove-overlay" aria-hidden="true" style={{ left: r.left, top: r.top, width: r.width, height: r.height }}>
      <TrashIcon />
      <span>{text}</span>
    </div>
  );
}
