import { useEffect, useState } from 'react';

/**
 * A phone: narrow, and held upright or used by touch. A computer's window that is only narrow because the page is zoomed
 * in is neither, so zooming never turns the page into the phone one (owner, 2026-12-25: "It shouldnt even happen").
 */
export const PHONE = '(max-width: 820px) and (orientation: portrait), (max-width: 820px) and (pointer: coarse)';

/** Whether a CSS media query matches now. */
export function useMedia(query: string): boolean {
  const get = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : false);
  const [on, setOn] = useState(get);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const m = window.matchMedia(query);
    const f = () => setOn(m.matches);
    m.addEventListener?.('change', f);
    return () => m.removeEventListener?.('change', f);
  }, [query]);
  return on;
}
