/** The Build page: where its boxes go on phones, narrow and wide windows, and where a player put them. */
import type { CSSProperties, ReactNode } from 'react';
import { ArrangeLayer } from '../components/ArrangeLayer';
import { ColumnDrag } from '../components/ColumnDrag';
import { RemoveOverlay } from '../components/DragOff';
import type { BoxView } from '../components/SlotTiles';
import { type Settings, setSettings } from '../settings';
import type { Arrangement } from './useArrangement';
import type { ItemBoxState } from './useItemBox';
import type { Loadouts } from './useLoadouts';
import type { Navigation } from './useNavigation';

/** What the bag and the item list share now, for the border between them. */
const columnRoom = () => {
  const width = (sel: string) => document.querySelector<HTMLElement>(`.main.build > ${sel}`)?.offsetWidth ?? 0;
  const items = width('.build-items');
  return { room: width('.build-bag') + items, items };
};

interface Props {
  nav: Navigation;
  settings: Settings;
  arrangement: Arrangement;
  /** The player gave the Item box its own place in their arrangement, so it doesn't float. */
  detailsDocked: boolean;
  loadouts: Loadouts;
  gearView: BoxView;
  /** Where the Item box floats on wide screens. */
  float: Pick<ItemBoxState, 'floatRef' | 'floatAt'>;
  /** The boxes. `itemBox` is null while it has nothing to show. */
  strip: ReactNode;
  items: ReactNode;
  bag: ReactNode;
  itemBox: ReactNode;
  setup: ReactNode;
}

export function BuildPage({ nav: { mobile, wideBuild, showIf }, settings, arrangement, detailsDocked, loadouts: { editingEnemy, enemyName, setSide }, gearView, float: { floatRef, floatAt }, strip, items, bag, itemBox, setup }: Props) {
  const { arranging, setArranging, arranged, buildPage, pageRoom, foldedBoxes, placeOf } = arrangement;
  // The Item box (user, 2026-12-12): on wide screens it floats over the side away from the bag, so it's in view with the
  // page scrolled to the top (user: "i cant even see it when im scrolled up to the top"), unless the player gave it a
  // place of its own; otherwise under the bag.
  return (
    <div ref={buildPage} className={`main build${arranged ? ' arranged' : ''}${editingEnemy ? ' editing-enemy' : ''}${wideBuild && !mobile ? ` slim-left${gearView === 'compact' ? ' gear-in' : ''}${settings.itemsWidth && !arranged ? ' sized' : ''}` : ''}`} style={settings.itemsWidth && wideBuild && !mobile ? ({ ['--items-w']: `${settings.itemsWidth}px` } as CSSProperties) : undefined}>
      <div className="build-strip" style={placeOf('build') ?? showIf(['hero', 'gear', 'pets', 'skins', 'items'])}>
        {strip}
      </div>
      <RemoveOverlay scope="build" />
      <div className="stack build-items" style={mobile ? { display: 'none' } : (placeOf('items') ?? showIf(['items']))}>
        <div className="items-box">
        {!mobile && items}
        </div>
      </div>
      <div className="stack build-bag" style={placeOf('bag') ?? showIf(['items'])}>
        {editingEnemy && (
          <div className="issue warning">
            Editing <b>{enemyName}</b>'s build: bag, hero, gear, pets and skins here, its heroes and auras in the Profile tab. It's saved with your build.{' '}
            <button onClick={() => setSide('me')}>Back to my build</button>
          </div>
        )}
        {bag}
        {/* The Items box: beside the bag on wide screens; on phones right under the bag (tester, 2026-12-12). */}
        {mobile && <div className="items-box">{items}</div>}
        {!wideBuild && itemBox}
      </div>
      {/* The Item box floats over the shop while an item is shown, and only there (user, 2026-12-13). */}
      {detailsDocked && (
        <div className="build-details" style={placeOf('details')}>
          {itemBox}
        </div>
      )}
      {wideBuild && !detailsDocked && itemBox && (
        <div ref={floatRef} className="item-float" style={floatAt ? { left: floatAt.left, top: floatAt.top, width: floatAt.width, height: floatAt.height } : { visibility: 'hidden' }}>
          {itemBox}
        </div>
      )}
      {setup}
      {arranged && pageRoom && (
        <ArrangeLayer
          tree={arranged}
          width={pageRoom.w}
          height={pageRoom.h}
          folded={foldedBoxes}
          arranging={arranging}
          onChange={(arrangement) => setSettings({ arrangement })}
          onReset={() => {
            setSettings({ arrangement: null, itemsWidth: null });
            setArranging(false);
          }}
          onDone={() => setArranging(false)}
        />
      )}
      {wideBuild && !mobile && !arranged && <ColumnDrag room={columnRoom} onWidth={(w) => setSettings({ itemsWidth: w })} />}
    </div>
  );
}
