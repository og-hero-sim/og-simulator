/** The Item box: the details of the hovered, clicked or pinned item, and a pinned one beside it to compare. */
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { ItemDrawer } from '../components/ItemDrawer';
import { Panel } from '../components/Panel';
import type { ItemBoxState } from './useItemBox';
import type { useItemDetails } from './useItemDetails';
import type { Selection } from './useSelection';

/**
 * The Item box (user, 2026-12-12): beside the bag, never over it. Hover shows an item, a pin keeps one to compare.
 * A clicked (selected) item stays shown whatever the pointer passes over on its way to the box, until a click
 * elsewhere lets go of it (no ✕: the box's chevron folds it) (user, 2026-12-12); hover only previews while nothing is selected.
 * Exactly two selected items stand side by side without a pin (Discord suggestion, 2027-01-02); the one picked first on the left.
 * More picked one by one do too, two at a time with arrows (same day); a box drawn around items is a group to move.
 */
export function itemBoxContents({ selected, extra, oneByOne }: Selection, { pinned, quiet, shownPick, peek }: ItemBoxState, detailsOf: ReturnType<typeof useItemDetails>) {
  const held = extra.length === 0 && selected !== quiet ? selected : null;
  const keys = selected && (extra.length === 1 || (oneByOne && extra.length > 1)) ? [...extra].reverse().concat(selected) : [pinned, held ?? shownPick ?? peek];
  return [...new Set(keys)].flatMap((key) => {
    const details = key ? detailsOf(key) : null;
    return key && details ? [{ key, details }] : [];
  });
}

type Contents = ReturnType<typeof itemBoxContents>;
type DetailsOf = ReturnType<typeof useItemDetails>;

/** Given `again`, an empty box shows its last item (Settings › Item list): nothing once that item is gone. */
function useKept(contents: Contents, again: DetailsOf | null): Contents {
  const last = useRef<string | null>(null);
  const newest = contents.at(-1)?.key;
  useEffect(() => {
    if (newest) last.current = newest;
  }, [newest]);
  const key = again && !contents.length ? last.current : null;
  const details = key ? again!(key) : null;
  return key && details ? [{ key, details }] : contents;
}

/** So many items stand side by side; more are behind the arrows. */
const SIDE_BY_SIDE = 2;

interface Props {
  contents: Contents;
  /** An item's details, to keep showing the last one; null: an empty box shows its dots. */
  again?: DetailsOf | null;
  itemBox: ItemBoxState;
  flashInBag: Selection['flashInBag'];
}

export function ItemBox({ contents: now, again = null, itemBox: { pinned, setPinned, setPeek, keepPeek }, flashInBag }: Props) {
  const contents = useKept(now, again);
  const togglePin = (k: string) => setPinned((p) => (p === k ? null : k));
  const comparing = contents.length > 1;
  const many = contents.length > SIDE_BY_SIDE;
  const last = Math.max(0, contents.length - SIDE_BY_SIDE);
  // Each one picked or let go shows the newest again; the arrows go back from there.
  const [at, setAt] = useState({ from: last, last });
  const from = at.last === last ? at.from : last;
  const go = (to: number) => setAt({ from: to, last });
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
        // Three bouncing dots instead of a text (Discord suggestion, 2027-01-02); the words are in the tooltip.
        <div className="small muted item-dock-empty">
          <span className="waiting-dots" role="img" aria-label="No item picked" title="Hover over an item to see it here. Click one to keep it shown; the pin keeps it there to compare.">
            <i />
            <i />
            <i />
          </span>
        </div>
      ) : (
        <>
          {many && (
            <div className="compare-steps row small">
              <button type="button" className="icon-button" aria-label="The item before" disabled={from === 0} onClick={() => go(from - 1)}>
                ‹
              </button>
              <span className="muted">
                {from + 1} and {from + 2} of {contents.length}
              </span>
              <button type="button" className="icon-button" aria-label="The next item" disabled={from === last} onClick={() => go(from + 1)}>
                ›
              </button>
            </div>
          )}
          {/* Moving the pointer onto the box keeps what it shows (to reach the pin). */}
          <div className={`item-dock${comparing ? ' compare' : ''}`} onMouseEnter={keepPeek} onMouseLeave={() => setPeek(null)}>
            {/* By place, not by item: what's folded open stays so from one item to the next. */}
            {contents.slice(from, from + SIDE_BY_SIDE).map(({ key, details }, place) => (
              <ItemDrawer key={place} {...details} docked pinned={key === pinned} onPin={() => togglePin(key)} onFlash={flashInBag} />
            ))}
          </div>
        </>
      )}
    </Panel>
  );
}
