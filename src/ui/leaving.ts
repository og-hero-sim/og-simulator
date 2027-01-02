/** Opening and closing that shows (Discord suggestion, 2026-12-29): what closes stays drawn for the time its way out takes. */
import { useEffect, useRef, useState } from 'react';

const LEAVE_MS = 170;

/** Whether this browser draws animations and the player hasn't turned them down. */
export const canAnimate = (): boolean =>
  typeof document !== 'undefined' && typeof document.getAnimations === 'function' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** `value` while it's there, then its last one `ms` longer with `leaving` true. */
export function useLeaving<T>(value: T | null | false | undefined, ms = LEAVE_MS): [T | null, boolean] {
  const last = useRef<T | null>(null);
  const [, redraw] = useState(0);
  const there = value !== null && value !== undefined && value !== false;
  if (there) last.current = value;
  else if (last.current !== null && !canAnimate()) last.current = null;
  useEffect(() => {
    if (there || last.current === null) return;
    const t = setTimeout(() => {
      last.current = null;
      redraw((n) => n + 1);
    }, ms);
    return () => clearTimeout(t);
  }, [there, ms]);
  return there ? [value, false] : [last.current, last.current !== null];
}
