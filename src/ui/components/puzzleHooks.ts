/** What playing a placement puzzle and an arena puzzle have in common: undo by key, and the room left for the breakdown. */
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';

/** Ctrl+Z undoes the last change. */
export function useUndoKey(undo: () => void) {
  const undoRef = useRef(undo);
  undoRef.current = undo;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 'z') return;
      e.preventDefault();
      undoRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

/** The height left in a column under its first box (the scores) for the breakdown, its title and edges taken off. */
export function useRoomUnder(column: RefObject<HTMLElement | null>): number {
  const [room, setRoom] = useState(Infinity);
  useLayoutEffect(() => {
    const el = column.current;
    const scores = el?.firstElementChild as HTMLElement | null;
    if (!el || !scores || typeof ResizeObserver === 'undefined') return;
    const fit = () => setRoom(el.clientHeight ? el.clientHeight - scores.offsetHeight - 70 : Infinity);
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    ro.observe(scores);
    return () => ro.disconnect();
  }, [column]);
  return room;
}
