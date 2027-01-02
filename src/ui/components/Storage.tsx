/**
 * Beside the bag: a storage box to set items aside while rearranging (anywhere, not on a grid; they don't
 * fight or count). Under the bag: a bin to drop items in to remove them.
 */
import { type KeyboardEvent, type PointerEvent, useLayoutEffect, useRef, useState } from 'react';
import type { Cell } from '../../engine/bag';
import type { Loadout } from '../../engine/loadout';
import { type DragItem, type DragLook, beginDrag, byFinger, dragJustEnded, playDrop, useDraggedId, useDropTarget } from '../drag';
import { defFor, looseColor, turnedCells } from '../state/bagEdit';
import { type KeyAction, type Stored, keyAction } from '../state/layoutOps';
import { setStorageBox, setStoragePointer } from '../state/storageBox';
import { useSettings } from '../settings';
import { SIZE, useCellSize, rarityPaint } from './BagGrid';
import { type SpriteInfo, spriteOf, spriteScale } from './Sprite';
import { TrashIcon } from './BuildPicker';

/** Stored items are drawn at the bag's size (user, 2026-10-20). */
const STORAGE_SCALE = 1;

export interface StoredView {
  id: string;
  item: string;
  name: string;
  /** Its cells as turned, relative to its placement origin (in footprint order). */
  cells: Cell[];
  rotation: 0 | 90 | 180 | 270;
  color: string;
  /** Gear (its rarity colour follows the gear settings). */
  gear?: boolean;
  sprite: SpriteInfo | null;
  /** Top-left corner as shares (0–1) of the box. */
  x: number;
  y: number;
}

/** A stored item as the box draws it, like the bag's; null for one without a shape. */
export function storedView(loadout: Loadout, st: Stored): StoredView | null {
  const def = defFor(loadout, { kind: 'stored', id: st.id, item: st.item });
  const cells = turnedCells(def, st.rotation);
  if (!def || !cells) return null;
  return {
    id: st.id,
    item: st.item,
    name: def.name,
    cells,
    rotation: st.rotation,
    color: looseColor(loadout, st.item),
    gear: loadout.data.gear.has(st.item),
    sprite: spriteOf(def as Parameters<typeof spriteOf>[0], st.rotation),
    x: st.x,
    y: st.y,
  };
}

interface Props {
  items: StoredView[];
  width: number;
  height: number;
  selected: string | null;
  /** The bag these items belong to. */
  scope?: string;
  /** How a held item looks (its cells as turned), to place its corner where it's dropped. */
  look: (d: DragItem) => DragLook | null;
  onSelect: (id: string) => void;
  /** The pointer is over a stored item (null: left it), for the item details beside the bag. */
  onHover?: (id: string | null) => void;
  onRotate: (id: string) => void;
  /** A key while the box has focus (the selected stored item: space turns it, Delete removes it, Escape lets go). */
  onKey?: (action: KeyAction) => void;
  /** Dropped with the item's top-left corner at (fx, fy), as shares of the box. */
  onDrop: (drag: DragItem, fx: number, fy: number) => void;
  /** Space above it, to line it up with the bag's own cells. */
  top?: number;
  /** Items to flash a white outline round (pet spawns a delete just moved here); `n` restarts the flash. */
  flash?: { ids: readonly string[]; n: number };
}

export function Storage({ items, width, height, selected, scope = 'build', look, onSelect, onHover, onRotate, onKey, onDrop, top: offsetTop = 0, flash }: Props) {
  useCellSize();
  const S = SIZE * STORAGE_SCALE; // SIZE can change (phones: the bag shrinks to fit)
  const ref = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  const settings = useSettings();
  const held = useDraggedId(scope);
  const pressed = useRef<string | null>(null);
  // Turning a stored item needs the box's size and where the pointer is in it.
  useLayoutEffect(() => {
    setStorageBox(scope, { w: width / S, h: height / S });
    return () => setStorageBox(scope, null);
  }, [scope, width, height, S]);
  const follow = (e: PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    setStoragePointer(scope, { x: (e.clientX - r.left) / S, y: (e.clientY - r.top) / S });
  };
  useDropTarget(ref, {
    accepts: (d) => d.kind === 'item' || d.scope === scope,
    over: () => setOver(true),
    leave: () => setOver(false),
    drop: (d, x, y) => {
      setOver(false);
      const r = ref.current!.getBoundingClientRect();
      const l = look(d);
      // The held cell is under the pointer: the item's corner is that far up and left of it.
      const g = l?.cells[d.grab];
      const minX = l ? Math.min(...l.cells.map((c) => c.x)) : 0;
      const minY = l ? Math.min(...l.cells.map((c) => c.y)) : 0;
      const offX = g ? (g.x - minX + d.inCell.x) * S : S / 2;
      const offY = g ? (g.y - minY + d.inCell.y) * S : S / 2;
      const fx = (x - r.left - offX) / Math.max(1, r.width || width);
      const fy = (y - r.top - offY) / Math.max(1, r.height || height);
      onDrop(d, Math.max(0, Math.min(1, fx)), Math.max(0, Math.min(1, fy)));
      ref.current?.focus();
    },
  });
  useLayoutEffect(() => playDrop(ref.current, scope, (d) => (d.kind === 'item' ? selected : d.id)));
  const onKeyDown = (e: KeyboardEvent) => {
    const action = keyAction(e);
    // Only turning, removing and letting go mean anything here (arrows don't move stored items).
    if (!action || !onKey || !['rotate', 'remove', 'cancel'].includes(action)) return;
    e.preventDefault();
    onKey(action);
  };
  return (
    <div ref={ref} className={`storage${over ? ' over' : ''}`} role="region" aria-label="Storage" tabIndex={-1} onKeyDown={onKeyDown} onPointerMove={follow} onPointerDownCapture={follow} onPointerLeave={() => setStoragePointer(scope, null)} style={{ width, height, marginTop: offsetTop }}>
      {items.length === 0 && <div className="storage-hint small muted" title="Items here don't fight or count">Storage</div>}
      {items.filter((it) => it.id !== held).map((it) => {
        const minX = Math.min(...it.cells.map((c) => c.x));
        const minY = Math.min(...it.cells.map((c) => c.y));
        const w = (Math.max(...it.cells.map((c) => c.x)) - minX + 1) * S;
        const h = (Math.max(...it.cells.map((c) => c.y)) - minY + 1) * S;
        // Kept inside the box however it was dropped.
        const left = Math.max(0, Math.min(width - w, it.x * width));
        const top = Math.max(0, Math.min(height - h, it.y * height));
        const paint = rarityPaint(it.color, { gear: !!it.gear, selected: it.id === selected, picture: !!it.sprite }, settings);
        const own = new Set(it.cells.map((c) => `${c.x},${c.y}`));
        const edge = (c: Cell, dx: number, dy: number) => (own.has(`${c.x + dx},${c.y + dy}`) ? '0' : paint.edge ? '3px' : '1px');
        return (
          <div
            key={flash?.ids.includes(it.id) ? `${it.id}:flash${flash.n}` : it.id}
            data-item={it.id}
            className={`stored-item${it.id === selected ? ' selected' : ''}${flash?.ids.includes(it.id) ? ' flash' : ''}`}
            style={{ left, top, width: w, height: h }}
            title={`${it.name} (in storage)${it.id === selected ? ' · click again to rotate' : ''}`}
            onMouseEnter={() => !byFinger() && onHover?.(it.id)}
            onMouseLeave={() => onHover?.(null)}
            onPointerDown={(e) => {
              // Selected on the press, as in the bag (space then turns this one).
              pressed.current = null;
              if (byFinger()) onHover?.(null);
              if (it.id !== selected) {
                pressed.current = it.id;
                onSelect(it.id);
              }
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              const lx = (e.clientX - r.left) / S + minX;
              const ly = (e.clientY - r.top) / S + minY;
              // The cell under the pointer (or the nearest one).
              let grab = 0;
              let best = Infinity;
              it.cells.forEach((c, i) => {
                const dist = Math.hypot(c.x + 0.5 - lx, c.y + 0.5 - ly);
                if (dist < best) [best, grab] = [dist, i];
              });
              const g = it.cells[grab]!;
              const inCell = { x: Math.max(0, Math.min(0.99, lx - g.x)), y: Math.max(0, Math.min(0.99, ly - g.y)) };
              beginDrag(e, { kind: 'stored', id: it.id, item: it.item, rotation: it.rotation, grab, inCell, scope });
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (dragJustEnded()) return;
              if (pressed.current === it.id) pressed.current = null;
              else if (it.id === selected) onRotate(it.id);
              else onSelect(it.id);
              ref.current?.focus();
            }}
          >
            {it.cells.map((c) => (
              <div
                key={`${c.x},${c.y}`}
                className="stored-cell"
                style={{
                  left: (c.x - minX) * S,
                  top: (c.y - minY) * S,
                  width: S,
                  height: S,
                  background: paint.background,
                  borderStyle: 'solid',
                  borderColor: paint.edge ?? 'rgba(0,0,0,0.35)',
                  borderWidth: `${edge(c, 0, -1)} ${edge(c, 1, 0)} ${edge(c, 0, 1)} ${edge(c, -1, 0)}`,
                }}
              />
            ))}
            {it.sprite && (
              <img
                src={it.sprite.src}
                alt=""
                draggable={false}
                style={{
                  width: it.sprite.w * spriteScale(it.sprite, S),
                  height: it.sprite.h * spriteScale(it.sprite, S),
                  transform: `translate(-50%, -50%) rotate(${it.sprite.rotation}deg)`,
                }}
              />
            )}
            {!it.sprite && <span className="label">{it.name}</span>}
          </div>
        );
      })}
    </div>
  );
}

/** Drop an item here to take it out of the bag (or the storage box). */
export function Bin({ scope = 'build', onDrop }: { scope?: string; onDrop: (drag: DragItem) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  useDropTarget(ref, {
    accepts: (d) => d.kind !== 'item' && d.scope === scope,
    over: () => setOver(true),
    leave: () => setOver(false),
    drop: (d) => {
      setOver(false);
      onDrop(d);
    },
  });
  return (
    <div ref={ref} className={`bin${over ? ' over' : ''}`} role="region" aria-label="Bin" title="Drop an item here to remove it">
      <TrashIcon />
      <span className="small">Remove</span>
    </div>
  );
}
