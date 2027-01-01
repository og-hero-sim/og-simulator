/** The bag as a picture: copied to the clipboard or downloaded. */
import { useEffect, useState } from 'react';
import type { Loadout } from '../../engine/loadout';
import { bagImageBlob, copyImage, downloadBlob } from '../bagImage';
import type { Messages } from './useMessages';

export function useBagPicture({ loadout, layoutName, say }: { loadout: Loadout | null; layoutName: string; say: Messages['say'] }) {
  /** "Copied!" under Bag → screenshot: a counter so each copy restarts the fade; null once it's gone. */
  const [copied, setCopied] = useState<number | null>(null);
  useEffect(() => {
    if (copied === null) return;
    const t = setTimeout(() => setCopied(null), 5000);
    return () => clearTimeout(t);
  }, [copied]);
  const copyBagPicture = async () => {
    if (!loadout || loadout.layout.items.size === 0) return;
    const ok = await copyImage(bagImageBlob(loadout));
    // A small "Copied!" under the button that fades out over 5 s (user, 2026-12-12).
    if (ok) setCopied((c) => (c ?? 0) + 1);
    else say("Couldn't copy here: use Export → Download PNG.", true);
  };
  const downloadBagPicture = async () => {
    if (!loadout || loadout.layout.items.size === 0) return;
    downloadBlob(`${(layoutName || 'temp-build').replace(/[^\w-]+/g, '_')}-bag.png`, await bagImageBlob(loadout));
    say('Downloaded a picture of the bag.');
  };
  return { copied, copyBagPicture, downloadBagPicture };
}
export type BagPicture = ReturnType<typeof useBagPicture>;
