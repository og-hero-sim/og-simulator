/**
 * A list of buttons whose highlight is one pill that slides to the picked one (owner, 2026-12-27: it speeds up, slows
 * down and settles). The pill is measured from the picked button, so the buttons can have any size, and only its
 * place moves, which the browser does by itself: a page that is busy right after the click can't freeze it halfway.
 */
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';

export interface SlideItem<T extends string> {
  id: T;
  label: string;
  icon: ReactNode;
}

interface Props<T extends string> {
  label: string;
  items: SlideItem<T>[];
  value: T | null;
  onPick: (id: T) => void;
  /** Pictures only (the thin strip); the name is in the tooltip. */
  small?: boolean;
  across?: boolean;
  /** The picked one is the page you're on ('page'), or the group it's in ('true'). */
  current?: 'page' | 'true';
  /** Nothing of this list is open now (Profile): the pill is only an outline of the last pick. */
  idle?: boolean;
  className?: string;
}

type Place = { x: number; y: number; w: number; h: number };

export function SlideList<T extends string>({ label, items, value, onPick, small = false, across = false, current = 'true', idle = false, className = '' }: Props<T>) {
  const ref = useRef<HTMLUListElement>(null);
  const [at, setAt] = useState<Place | null>(null);
  useLayoutEffect(() => {
    const list = ref.current;
    if (!list) return;
    const measure = () => {
      const on = list.querySelector<HTMLElement>('[data-on]');
      const next = on && on.offsetWidth > 0 ? { x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight } : null;
      setAt((old) => (old && next && old.x === next.x && old.y === next.y && old.w === next.w && old.h === next.h ? old : next));
    };
    measure();
    const seen = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    seen?.observe(list);
    return () => seen?.disconnect();
  }, [value, small, across, items]);
  return (
    <ul ref={ref} className={`slide-list${across ? ' across' : ''}${small ? ' small' : ''}${idle ? ' idle' : ''} ${className}`} aria-label={label}>
      {at && <li aria-hidden="true" className="slide-pill" style={{ width: at.w, height: at.h, transform: `translate(${at.x}px, ${at.y}px)` }} />}
      {items.map((it) => {
        const on = it.id === value;
        return (
          <li key={it.id}>
            <button
              data-on={on ? '' : undefined}
              className={`slide-item${on ? ' on' : ''}`}
              aria-label={it.label}
              title={small || across ? it.label : undefined}
              aria-current={on && !idle ? current : undefined}
              onClick={() => onPick(it.id)}
            >
              {it.icon}
              {!small && <span className="side-label">{it.label}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
