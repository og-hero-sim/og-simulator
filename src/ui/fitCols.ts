/**
 * Pictures per row so that a whole class's shop list shows without scrolling (user, 2026-12-24: "default to fit
 * every item on 1 screen, consider the max of any class"). Two classes at once (Double Up) can still scroll.
 */
import { type CSSProperties, type RefObject, useLayoutEffect, useRef, useState } from 'react';
import { CLASSES } from '../engine/model';
import type { BrowserEntry } from './state/browser';
import { COMPACT_FIT, useSettings } from './settings';

/** Between pictures, and around them with the frame: `.list.compact` in styles.css. */
const GAP = 4;
const EDGE = 2 * (4 + 1);
const MIN = 3;
const MAX = 30;

/** With costs shown: how tall a picture's own part is for its width, and the strip under it (`.list.compact.costs`). */
const COST_PICTURE = 0.82;
const COST_STRIP = 15;

/** The fewest pictures per row (so the biggest pictures) at which `count` of them fit in the box: squares, or with a strip for the cost. */
export function fitCols(count: number, width: number, height: number, costs = false): number {
  for (let cols = MIN; cols < MAX; cols++) {
    const side = (width - EDGE - (cols - 1) * GAP) / cols;
    const row = (costs ? side * COST_PICTURE + COST_STRIP : side) + GAP;
    if (Math.ceil(count / cols) * row - GAP + EDGE <= height) return cols;
  }
  return MAX;
}

/** The most items any one class can buy: sized for that, the pictures stay the same size whichever class is open. */
export const mostPerClass = (entries: BrowserEntry[]): number =>
  Math.max(...CLASSES.map((c) => entries.filter((e) => e.classes.length === 0 || e.classes.includes(c)).length));

/**
 * `ref` and `style` for the list, following its size. Does nothing in the list view, or when Settings has a fixed number per row:
 * that's picked for the Build page's wide box, so `always` ignores it elsewhere (owner, 2026-12-30: "massive ahh bag and tiny ahh shop").
 */
export function useFitCols(count: number, compact: boolean, costs = false, always = false): { ref: RefObject<HTMLDivElement>; style: CSSProperties | undefined } {
  const fixed = useSettings().compactCols !== COMPACT_FIT;
  const on = compact && (always || !fixed);
  const ref = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !on) return;
    const measure = () => {
      const { width, height } = el.getBoundingClientRect();
      if (width === 0) return;
      // Only as tall as its rows, up to a limit; on the page that fits the window it has the room that's left.
      const limit = parseFloat(getComputedStyle(el).maxHeight);
      setCols(fitCols(count, width, Number.isFinite(limit) ? limit : height, costs));
    };
    measure();
    const seen = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    seen?.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      seen?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [on, count, costs]);
  return { ref, style: on && cols ? ({ '--compact-cols': cols } as CSSProperties) : undefined };
}
