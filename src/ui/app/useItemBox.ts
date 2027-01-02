/** What the Item box shows (hovered, pinned or clicked items) and where it floats on wide screens. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { type FloatBox, floatBox, floatBoxBeside, sameBox } from '../itemFloat';
import { getSettings } from '../settings';

/** How long the pointer rests on a row of the item list before its details show (tester, 2026-12-14: less in the way). */
const LIST_PEEK_MS = 350;

/** `docked`: the box has a place of its own on the page (arranged boxes), so it never gets in the way. */
export function useItemBox({ mobile, docked, setSelected }: { mobile: boolean; docked: boolean; setSelected: (id: string | null) => void }) {
  /** The item pinned in the Item box (an instance id, or item:<id> for a list row), to compare with what's hovered. */
  const [pinned, setPinned] = useState<string | null>(null);
  /** What the pointer is over for the Item box: a bag or storage item's id, or item:<id> for a row of the item list. */
  const [peek, setPeekNow] = useState<string | null>(null);
  const peekTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Leaving an item waits a moment, so moving between two items doesn't flash the selected one in between.
  // Settings › Item details "on click" (tester, 2026-12-14): hovering shows nothing.
  const setPeek = (k: string | null) => {
    clearTimeout(peekTimer.current);
    if (k && getSettings().itemDetails === 'click') return;
    if (k && k === quietHover.current) return;
    if (k !== quietHover.current) quietHover.current = null;
    if (k) {
      setPeekNow(k);
    } else peekTimer.current = setTimeout(() => setPeekNow(null), getSettings().peekLingerMs);
  };
  /**
   * Hovering a row of the item list: after a short wait, so sweeping over the list doesn't flash details. On wide
   * screens the Item box opens over the left side, so it never covers the list or the bag (user, 2026-12-14).
   */
  const peekList = (k: string | null) => {
    clearTimeout(peekTimer.current);
    if (k !== quietRow.current) quietRow.current = null;
    if (k && k === quietRow.current) return;
    if (!k || getSettings().itemDetails === 'click') return setPeek(null);
    peekTimer.current = setTimeout(() => setPeekNow(k), peek ? 120 : LIST_PEEK_MS);
  };
  /**
   * An item just put in (from the list, dragged in, a gear pick): it's selected, so arrows and Delete act on it, but
   * the Item box doesn't open for it (user, 2026-12-14: "dont show item details when im just tryna place an item").
   * Clicking it in the bag, or hovering it again after the pointer has left it, shows its details as usual.
   */
  const [quiet, setQuiet] = useState<string | null>(null);
  const quietHover = useRef<string | null>(null);
  /** The list row just clicked to put its item in: its details stay away until the pointer moves to another row. */
  const quietRow = useRef<string | null>(null);
  const selectPlaced = (id: string, underPointer = false) => {
    setSelected(id);
    // Phones: there's no hover to show them later, so its details open right away (Discord suggestion, 2026-12-28).
    // A docked box covers nothing, so it shows them right away too (Discord suggestion, 2027-01-02).
    setQuiet(mobile || docked ? null : id);
    // Dropped: the pointer is on it, so the hover that follows the drop doesn't open it either.
    quietHover.current = underPointer && !docked ? id : null;
  };
  /** Wide screens: where the floating Item box goes, over the sidebar and the left column, up to the bag's edge. */
  const floatEl = useRef<HTMLDivElement | null>(null);
  const [floatAt, setFloatAt] = useState<FloatBox | null>(null);
  const placeFloat = useCallback(() => {
    const main = floatEl.current?.closest('.main');
    const setup = main?.querySelector('.build-setup');
    const bag = main?.querySelector('.build-bag');
    if (!setup || !bag) return;
    const side = main!.closest('.shell')?.querySelector(':scope > .sidebar');
    const items = main!.querySelector('.build-items');
    const next = main!.classList.contains('arranged') && items
      ? floatBoxBeside(side?.getBoundingClientRect() ?? null, main!.getBoundingClientRect(), [bag.getBoundingClientRect(), items.getBoundingClientRect()], window.innerHeight)
      : floatBox(side?.getBoundingClientRect() ?? null, setup.getBoundingClientRect(), bag.getBoundingClientRect(), window.innerHeight);
    setFloatAt((p) => (sameBox(p, next) ? p : next));
  }, []);
  // Measured when the box opens, and again when the window changes size.
  const floatRef = useCallback(
    (el: HTMLDivElement | null) => {
      floatEl.current = el;
      if (el) placeFloat();
    },
    [placeFloat],
  );
  useEffect(() => {
    window.addEventListener('resize', placeFloat);
    return () => window.removeEventListener('resize', placeFloat);
  }, [placeFloat]);
  /** An item clicked in the list with "details only" (Settings › Item list): shown until a click elsewhere. */
  const [shownPick, setShownPick] = useState<string | null>(null);
  useEffect(() => {
    if (!shownPick) return;
    const away = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t?.closest?.('.list-row, .item-dock, .item-float')) setShownPick(null);
    };
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [shownPick]);
  /** The list row of an item just put in: its details go, and stay away until the pointer moves to another row. */
  const hushRow = (itemId: string) => {
    if (docked) return;
    clearTimeout(peekTimer.current);
    quietRow.current = `item:${itemId}`;
    if (peek === quietRow.current) setPeekNow(null);
  };
  /** The pointer is on the box: it keeps what it shows. */
  const keepPeek = () => clearTimeout(peekTimer.current);
  return { pinned, setPinned, peek, setPeek, peekList, hushRow, keepPeek, quiet, setQuiet, selectPlaced, shownPick, setShownPick, floatRef, floatAt };
}
export type ItemBoxState = ReturnType<typeof useItemBox>;
