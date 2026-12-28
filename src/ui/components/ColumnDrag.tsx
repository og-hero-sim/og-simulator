/**
 * The border between the bag and the item list on wide windows: drag it to share the room out (Discord suggestion,
 * 2026-12-27; the left column keeps its width). Remembered on this device; a double click goes back to the usual place.
 */
import { type PointerEvent as ReactPointerEvent, useRef } from 'react';
import { MIN_ITEMS } from '../settings';

/** The bag box's own buttons need this much. */
export const MIN_BAG = 560;

/** The item list's width: what was asked for, as far as both boxes keep the room they need. */
export function itemsWidth(want: number, room: number): number {
  return Math.round(Math.max(MIN_ITEMS, Math.min(want, room - MIN_BAG)));
}

interface Props {
  /** Where the bag and the item list are, for how much there is to share. */
  room: () => { room: number; items: number };
  onWidth: (items: number | null) => void;
}

export function ColumnDrag({ room, onWidth }: Props) {
  const from = useRef<{ x: number; items: number; room: number } | null>(null);
  const start = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    from.current = { x: e.clientX, ...room() };
  };
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const f = from.current;
    if (!f || Math.abs(e.clientX - f.x) < 2) return;
    onWidth(itemsWidth(f.items - (e.clientX - f.x), f.room));
  };
  const stop = () => {
    from.current = null;
  };
  const step = (by: number) => {
    const r = room();
    onWidth(itemsWidth(r.items + by, r.room));
  };
  return (
    <div
      className="column-drag"
      role="separator"
      aria-orientation="vertical"
      aria-label="Border between the bag and the items"
      title="Drag to give the bag or the items more room. Double click: back to normal."
      tabIndex={0}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={stop}
      onPointerCancel={stop}
      onDoubleClick={() => onWidth(null)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') step(16);
        else if (e.key === 'ArrowRight') step(-16);
        else if (e.key === 'Home') onWidth(null);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    />
  );
}
