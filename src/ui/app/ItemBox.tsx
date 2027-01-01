/** The Item box: the details of the hovered, clicked or pinned item, and a pinned one beside it to compare. */
import type { CSSProperties } from 'react';
import { ItemDrawer } from '../components/ItemDrawer';
import { Panel } from '../components/Panel';
import type { ItemBoxState } from './useItemBox';
import type { useItemDetails } from './useItemDetails';
import type { Selection } from './useSelection';

/**
 * The Item box (user, 2026-12-12): beside the bag, never over it. Hover shows an item, a pin keeps one to compare.
 * A clicked (selected) item stays shown whatever the pointer passes over on its way to the box, until a click
 * elsewhere lets go of it (no ✕: the box's chevron folds it) (user, 2026-12-12); hover only previews while nothing is selected.
 */
export function itemBoxContents({ selected, extra }: Selection, { pinned, quiet, shownPick, peek }: ItemBoxState, detailsOf: ReturnType<typeof useItemDetails>) {
  const held = extra.length === 0 && selected !== quiet ? selected : null;
  const shownKey = held ?? shownPick ?? peek;
  const pin = pinned ? detailsOf(pinned) : null;
  const shown = shownKey && shownKey !== pinned ? detailsOf(shownKey) : null;
  return { shownKey, pin, shown };
}

interface Props {
  contents: ReturnType<typeof itemBoxContents>;
  /** In a place of its own (arranged boxes): a title while it's empty. */
  docked: boolean;
  itemBox: ItemBoxState;
  flashInBag: Selection['flashInBag'];
}

export function ItemBox({ contents: { shownKey, pin, shown }, docked, itemBox: { pinned, setPinned, setPeek, keepPeek }, flashInBag }: Props) {
  const togglePin = (k: string) => setPinned((p) => (p === k ? null : k));
  return (
    // One connected box (tester, 2026-12-14: the "Item" title and the card looked disconnected): the card
    // has no frame of its own, its rarity colour runs along the box's top and behind the title.
    // No title bar: the item's name comes first, so nothing jumps when comparing (tester, 2026-12-27).
    <Panel
      tourId="battle.item"
      title="Item"
      className={`item-panel${pin || shown ? (pin && shown ? ' has-item compare' : ' has-item') : ''}`}
      style={pin && shown ? undefined : ({ ['--rc' as string]: (pin ?? shown)?.look?.color ?? 'var(--border)' } as CSSProperties)}
    >
      {!pin && !shown ? (
        <div className="small muted item-dock-empty">{docked && <h2>Item details</h2>}Hover over an item in the bag, the storage or the list to see its details here. Click one to keep it shown; 📌 pins it to compare.</div>
      ) : (
        // Moving the pointer onto the box keeps what it shows (to reach the pin).
        <div className={`item-dock${pin && shown ? ' compare' : ''}`} onMouseEnter={keepPeek} onMouseLeave={() => setPeek(null)}>
          {pin && <ItemDrawer {...pin} docked pinned onPin={() => togglePin(pinned!)} onFlash={flashInBag} />}
          {shown && <ItemDrawer {...shown} docked onPin={() => togglePin(shownKey!)} onFlash={flashInBag} />}
        </div>
      )}
    </Panel>
  );
}
