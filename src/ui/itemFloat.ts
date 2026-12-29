/**
 * Where the floating Item box goes on the wide Build page (user, 2026-12-14): over the left side (the sidebar and
 * the Hero / Pets / Skins / Skill links / Gear column), from the top of that column to the bottom of the screen,
 * stopping short of the bag, so it never covers the item list or the bag.
 */
export interface FloatBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

type Rect = { left: number; top: number; right: number; bottom: number };

/** Room kept between the box and the bag, and to the screen's edges. */
export const FLOAT_GAP = 8;

/**
 * @param sidebar the mode sidebar's box, when it's shown (the Item box may cover it)
 * @param setup the left column (Hero, Pets, Skins, Skill links)
 * @param bag the Bag column: the Item box ends before its left edge
 */
export function floatBox(sidebar: Rect | null, setup: Rect, bag: Rect, viewportH: number): FloatBox {
  const left = Math.round((sidebar ? sidebar.left : setup.left) + FLOAT_GAP);
  const top = Math.round(setup.top);
  const width = Math.max(0, Math.round(bag.left - FLOAT_GAP - left));
  const height = Math.max(0, Math.round(viewportH - FLOAT_GAP - top));
  return { left, top, width, height };
}

/** Narrower than this and the details can't be read. */
const FLOAT_MIN = 230;
/**
 * The same with boxes a player moved (arrange.ts): over the widest stretch from the sidebar to the page's right edge that
 * has neither the bag nor the item list in it. With no such stretch, over the sidebar and as little more as it needs.
 */
export function floatBoxBeside(sidebar: Rect | null, page: Rect, keepClear: Rect[], viewportH: number): FloatBox {
  const from = sidebar ? sidebar.left : page.left;
  let best = { left: from, right: from };
  let left = from;
  for (const r of [...keepClear].sort((a, b) => a.left - b.left)) {
    if (r.left - left > best.right - best.left) best = { left, right: r.left };
    left = Math.max(left, r.right);
  }
  if (page.right - left > best.right - best.left) best = { left, right: page.right };
  const width = Math.min(560, best.right - best.left - 2 * FLOAT_GAP);
  const top = Math.round(page.top);
  const height = Math.max(0, Math.round(viewportH - FLOAT_GAP - top));
  if (width < FLOAT_MIN) return { left: Math.round(from + FLOAT_GAP), top, width: 300, height };
  return { left: Math.round(best.left + FLOAT_GAP), top, width: Math.round(width), height };
}

export const sameBox = (a: FloatBox | null, b: FloatBox | null) =>
  a === b || (!!a && !!b && a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height);
