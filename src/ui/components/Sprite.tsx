/** An item's picture in a bag: which one, how big, and where it sits on the item's cells. */
import { type Cell, footprintOf } from '../../engine/bag';
import { imageUrl } from '../staticData';

/** Share of the footprint box a sprite fills. */
export const SPRITE_FILL = 0.9;

/** A sprite and the item's unrotated footprint size in cells, for scaling it into the bag. */
export interface SpriteInfo {
  src: string;
  /** Native pixel size. */
  w: number;
  h: number;
  /** Unrotated footprint bounding box, in cells. */
  cellsW: number;
  cellsH: number;
  rotation: number;
  /**
   * Which side of its box the sprite leans to (unturned): -1 left/top, 1 right/bottom, 0 centred. A shape whose top
   * row is full and bottom row isn't (a T: Candlestick) puts its wide part there, so the sprite sits at the top
   * instead of drooping below the bar (user, 2026-12-12); the same for the other sides.
   */
  anchor?: { x: -1 | 0 | 1; y: -1 | 0 | 1 };
}

/** The sprite of an item or gear definition, if it has one. */
export function spriteOf(def: { image?: string; image_size?: { w: number; h: number } } & Parameters<typeof footprintOf>[0], rotation = 0): SpriteInfo | null {
  if (!def.image || !def.image_size) return null;
  const fp = footprintOf(def);
  if (!fp || fp.cells.length === 0) return null;
  const xs = fp.cells.map((c) => c.x);
  const ys = fp.cells.map((c) => c.y);
  return {
    anchor: anchorOf(fp.cells),
    src: imageUrl(def.image),
    w: def.image_size.w,
    h: def.image_size.h,
    cellsW: Math.max(...xs) - Math.min(...xs) + 1,
    cellsH: Math.max(...ys) - Math.min(...ys) + 1,
    rotation,
  };
}

/** The side a shape is solid on: its first row (column) full and its last not, or the other way round. */
export function anchorOf(cells: readonly Cell[]): { x: -1 | 0 | 1; y: -1 | 0 | 1 } {
  const xs = cells.map((c) => c.x);
  const ys = cells.map((c) => c.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const row = (y: number) => cells.filter((c) => c.y === y).length === w;
  const col = (x: number) => cells.filter((c) => c.x === x).length === h;
  const side = (a: boolean, b: boolean): -1 | 0 | 1 => (a && !b ? -1 : b && !a ? 1 : 0);
  return { x: w > 1 ? side(col(x0), col(x1)) : 0, y: h > 1 ? side(row(y0), row(y1)) : 0 };
}

/**
 * How far (px, on screen, after turning) a sprite of `w`×`h` px moves from the centre of its unturned box of
 * `boxW`×`boxH` px to lean to its anchor side, keeping `pad` px from that edge (never further than the slack).
 */
export function spriteNudge(anchor: SpriteInfo['anchor'], boxW: number, boxH: number, w: number, h: number, rotation: number, pad: number): { x: number; y: number } {
  if (!anchor || (!anchor.x && !anchor.y)) return { x: 0, y: 0 };
  const dx = anchor.x * Math.max(0, (boxW - w) / 2 - pad);
  const dy = anchor.y * Math.max(0, (boxH - h) / 2 - pad);
  const r = (((rotation % 360) + 360) % 360) as 0 | 90 | 180 | 270;
  // Turned clockwise on screen (y down), like the sprite.
  const v = r === 90 ? { x: -dy, y: dx } : r === 180 ? { x: -dx, y: -dy } : r === 270 ? { x: dy, y: -dx } : { x: dx, y: dy };
  return { x: v.x || 0, y: v.y || 0 };
}

/** How big a sprite is drawn in a box of cells of `size` px (90% of the fit, so neighbours don't touch). */
export const spriteScale = (s: SpriteInfo, size: number) => SPRITE_FILL * Math.min((s.cellsW * size) / s.w, (s.cellsH * size) / s.h);

/**
 * The sprite scaled to fit the item's footprint box (keeping its pixel shape, crisp), centred in
 * the cells the item covers and turned with it.
 */
export function Sprite({ s, cells, px, size, label, z, item, className }: { s: SpriteInfo; cells: Cell[]; px: (n: number) => number; size: number; label?: string; z: number; item?: string; className?: string }) {
  const xs = cells.map((c) => c.x);
  const ys = cells.map((c) => c.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const scale = spriteScale(s, size);
  const nudge = spriteNudge(s.anchor, s.cellsW * size, s.cellsH * size, s.w * scale, s.h * scale, s.rotation, size * 0.05);
  return (
    <div
      className={className ? `sprite ${className}` : 'sprite'}
      data-item={item}
      style={{ left: px(minX), top: px(minY), width: (Math.max(...xs) - minX + 1) * size, height: (Math.max(...ys) - minY + 1) * size, zIndex: z }}
    >
      <img src={s.src} alt="" draggable={false} style={{ width: s.w * scale, height: s.h * scale, transform: `translate(-50%, -50%) translate(${nudge.x}px, ${nudge.y}px) rotate(${s.rotation}deg)` }} />
      {label && <span className="label">{label}</span>}
    </div>
  );
}

/** A gear piece's small menu icon (or an empty box of the same size, so names line up). */
export function GearIcon({ icon }: { icon?: string }) {
  return <span className="gear-icon">{icon ? <img src={imageUrl(icon)} alt="" draggable={false} /> : null}</span>;
}
