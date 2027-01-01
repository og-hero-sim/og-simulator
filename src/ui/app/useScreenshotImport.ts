/** The screenshot import window: opening it (also by pasting a picture), and the gear whose rarity it couldn't tell. */
import { useEffect, useState } from 'react';
import type { Page } from '../components/Sidebar';
import { pictureIn } from '../screenshotImport';

export function useScreenshotImport({ tab, layoutName, editingEnemy }: { tab: Page; layoutName: string; editingEnemy: boolean }) {
  /** The screenshot import window: open (false = closed), with a picture already pasted or not. */
  const [shotImport, setShotImport] = useState<{ blob: Blob | null } | false>(false);
  /** Gear the screenshot import put in the Gear box whose rarity the picture can't tell: flagged until changed or confirmed. */
  const [unsureRarity, setUnsureRarity] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => setUnsureRarity(new Set()), [layoutName, editingEnemy]);
  // Pasting a picture on the Build tab opens the screenshot import with it (user, 2026-12-12).
  useEffect(() => {
    if (tab !== 'bag') return;
    const onPaste = (e: ClipboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (shotImport || t?.closest?.('input, textarea, [contenteditable="true"]') || document.querySelector('.dialog-backdrop')) return;
      const blob = pictureIn(e.clipboardData?.items, e.clipboardData?.files);
      if (!blob) return;
      e.preventDefault();
      setShotImport({ blob });
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [tab, shotImport]);
  return { shotImport, setShotImport, unsureRarity, setUnsureRarity };
}
export type ScreenshotImportState = ReturnType<typeof useScreenshotImport>;
