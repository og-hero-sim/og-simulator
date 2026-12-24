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

export const sameBox = (a: FloatBox | null, b: FloatBox | null) =>
  a === b || (!!a && !!b && a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height);
