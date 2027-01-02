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
 * Exactly two selected items stand side by side without a pin (Discord suggestion, 2027-01-02); the one picked first on the left; more than two are a group to move.
 */
export function itemBoxContents({ selected, extra }: Selection, { pinned, quiet, shownPick, peek }: ItemBoxState, detailsOf: ReturnType<typeof useItemDetails>) {
  const held = extra.length === 0 && selected !== quiet ? selected : null;
  const keys = selected && extra.length === 1 ? [extra[0]!, selected] : [pinned, held ?? shownPick ?? peek];
  return [...new Set(keys)].flatMap((key) => {
    const details = key ? detailsOf(key) : null;
    return key && details ? [{ key, details }] : [];
  });
}

interface Props {
  contents: ReturnType<typeof itemBoxContents>;
  /** In a place of its own (arranged boxes): a title while it's empty. */
  docked: boolean;
  itemBox: ItemBoxState;
  flashInBag: Selection['flashInBag'];
}

export function ItemBox({ contents, docked, itemBox: { pinned, setPinned, setPeek, keepPeek }, flashInBag }: Props) {
  const togglePin = (k: string) => setPinned((p) => (p === k ? null : k));
  const comparing = contents.length > 1;
  return (
    // One connected box (tester, 2026-12-14: the "Item" title and the card looked disconnected): the card
    // has no frame of its own, its rarity colour is the box's border and the tint behind the name.
    // No title bar: the item's name comes first, so nothing jumps when comparing (tester, 2026-12-27).
    <Panel
      tourId="battle.item"
      title="Item"
      className={`item-panel${contents.length ? ' has-item' : ''}${comparing ? ' compare' : ''}`}
      style={comparing ? undefined : ({ ['--rc' as string]: contents[0]?.details.look?.color ?? 'var(--border)' } as CSSProperties)}
    >
      {!contents.length ? (
        <div className="small muted item-dock-empty">{docked && <h2>Item details</h2>}Hover over an item in the bag, the storage or the list to see its details here. Click one to keep it shown; 📌 pins it to compare, or select two in the bag.</div>
      ) : (
        // Moving the pointer onto the box keeps what it shows (to reach the pin).
        <div className={`item-dock${comparing ? ' compare' : ''}`} onMouseEnter={keepPeek} onMouseLeave={() => setPeek(null)}>
          {/* By place, not by item: what's folded open stays so from one item to the next. */}
          {contents.map(({ key, details }, place) => (
            <ItemDrawer key={place} {...details} docked pinned={key === pinned} onPin={() => togglePin(key)} onFlash={flashInBag} />
          ))}
        </div>
      )}
    </Panel>
  );
}
