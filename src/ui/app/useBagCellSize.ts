/** Keeps the bag's cells as big as its box allows, and gives their size (px) now. */
import { type RefObject, useLayoutEffect } from 'react';
import type { Loadout } from '../../engine/loadout';
import { BIG_SIZE, MARGIN, setCellSize, useCellSize } from '../components/BagGrid';
import type { Settings } from '../settings';
import { STORAGE_CELLS, boxCellSize, fitCellSize, growCellSize } from './cellSize';
import type { Navigation } from './useNavigation';

// Phones and small windows: bag cells shrink so the bag (with its border) fits its box, no sideways scrolling (tester,
// 2026-12-12). Wide windows: they grow into the room the window has, so the bag keeps up with the item list instead of
// leaving the space under it empty (tester, 2026-12-25). Only the window decides, never what's in the bag.
export function useBagCellSize({ loadout, bagBoxRef, settings, nav: { mobile, wideBuild, tab, step } }: { loadout: Loadout | null; bagBoxRef: RefObject<HTMLDivElement | null>; settings: Settings; nav: Navigation }): number {
  const SIZE_NOW = useCellSize();
  const bagCellsAcross = loadout ? loadout.bag.width + 2 * MARGIN : 0;
  const bagCellsDown = loadout ? bagCellsAcross - loadout.bag.width + loadout.bag.height : 0;
  useLayoutEffect(() => {
    const el = bagBoxRef.current;
    if (!el || !bagCellsAcross) {
      setCellSize(null);
      return;
    }
    const page = el.closest<HTMLElement>('.main.build');
    let frame: HTMLElement | null = null;
    const fit = () => {
      // Folding the Bag box away and opening it again makes a new frame: measuring the old one left the bag tiny
      // (Discord report, 2026-12-28).
      const now = el.querySelector<HTMLElement>('.bag-and-storage');
      if (now !== frame) {
        if (frame) ro?.unobserve(frame);
        if (now) ro?.observe(now);
        frame = now;
      }
      if (!wideBuild || mobile || !frame || !page) return setCellSize(fitCellSize(el.clientWidth, bagCellsAcross + (mobile ? 0 : STORAGE_CELLS)));
      if (settings.arrangement) return setCellSize(boxCellSize(frame.clientWidth, frame.clientHeight, bagCellsAcross, bagCellsDown), undefined, BIG_SIZE);
      const left = page.querySelector<HTMLElement>('.build-setup')?.offsetWidth ?? 0;
      setCellSize(growCellSize(page.clientWidth - left, frame.clientHeight, bagCellsDown, settings.itemsWidth ? frame.clientWidth : undefined), undefined, BIG_SIZE);
    };
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    fit();
    ro?.observe(el);
    if (page) ro?.observe(page);
    return () => ro?.disconnect();
  }, [mobile, wideBuild, bagCellsAcross, bagCellsDown, tab, step, settings.itemsWidth, settings.arrangement]);
  return SIZE_NOW;
}
