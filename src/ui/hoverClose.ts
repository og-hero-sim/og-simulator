/**
 * Dropdowns close once the pointer has left both the open list and the bar that opened it (user, 2026-12-12).
 * A short grace delay keeps them open while the pointer crosses a gap or wobbles over an edge.
 */
import { useEffect, useRef } from 'react';

export const HOVER_CLOSE_MS = 400;

export function useHoverClose(open: boolean, close: () => void, ms = HOVER_CLOSE_MS) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) clearTimeout(timer.current);
    return () => clearTimeout(timer.current);
  }, [open]);
  return {
    onMouseEnter: () => clearTimeout(timer.current),
    onMouseLeave: () => {
      if (!open) return;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => closeRef.current(), ms);
    },
  };
}
