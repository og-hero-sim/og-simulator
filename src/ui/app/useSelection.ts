/** What's selected in the bag and the storage, what's hovered there, and which items flash. */
import { useEffect, useState } from 'react';

export function useSelection() {
  const [selected, setSelected] = useState<string | null>(null);
  /** More selected items besides `selected` (Shift+click, Shift+drag a box; user, 2026-10-22). */
  const [extra, setExtra] = useState<string[]>([]);
  useEffect(() => {
    if (!selected) setExtra([]);
  }, [selected]);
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
  return { selected, setSelected, extra, setExtra, hovered, setHovered, flash, flashStashed, flashInBag };
}
export type Selection = ReturnType<typeof useSelection>;
