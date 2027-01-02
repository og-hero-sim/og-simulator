/** What's selected in the bag and the storage, what's hovered there, and which items flash. */
import { useCallback, useEffect, useState } from 'react';

export function useSelection() {
  const [selected, setSelected] = useState<string | null>(null);
  /** More selected items besides `selected` (Shift+click, Shift+drag a box; user, 2026-10-22). */
  const [extra, setExtraNow] = useState<string[]>([]);
  /** They were picked one by one (Ctrl+click), to compare; a box drawn around them or copies are a group to move. */
  const [oneByOne, setOneByOne] = useState(false);
  const setExtra = useCallback((ids: string[], picked = false) => {
    setExtraNow(ids);
    setOneByOne(picked);
  }, []);
  useEffect(() => {
    if (!selected) setExtra([]);
  }, [selected, setExtra]);
  /** Pet spawns a delete just moved into storage: flashed there for a moment (user, 2026-12-12). */
  const [flash, setFlash] = useState<{ ids: string[]; n: number } | null>(null);
  const flashStashed = (ids: string[]) => {
    if (!ids.length) return;
    setFlash((f) => ({ ids, n: (f?.n ?? 0) + 1 }));
  };
  /** A chip clicked in the Item box: that item flashes in the bag (or storage); what the box shows stays (user, 2026-12-12). */
  const flashInBag = (id: string) => setFlash((f) => ({ ids: [id], n: (f?.n ?? 0) + 1 }));
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 1800);
    return () => clearTimeout(t);
  }, [flash]);
  const [hovered, setHovered] = useState<string | null>(null);
  return { selected, setSelected, extra, setExtra, oneByOne, hovered, setHovered, flash, flashStashed, flashInBag };
}
export type Selection = ReturnType<typeof useSelection>;
