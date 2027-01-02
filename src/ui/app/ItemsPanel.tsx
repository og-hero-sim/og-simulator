/** The Items box of the Build page: the item list with its Stats and Starting equipment tabs. */
import { computeAccountStats } from '../../engine/accountStats';
import { buildHeroIds } from '../../engine/loadout';
import { availableSupplies, supplySummary } from '../../engine/validate';
import { assetUrl, classIcon } from '../assets';
import { CostToggle, ItemBrowser, RowsSlider } from '../components/ItemBrowser';
import type { EditTarget } from '../components/ItemEditor';
import { Panel } from '../components/Panel';
import { TestStats } from '../components/TestStats';
import { useSettings } from '../settings';
import type { ShownBuild } from './shownBuild';
import type { BagActions } from './useBagActions';
import type { BuildEdit } from './useBuildEdit';
import type { ItemBoxState } from './useItemBox';
import type { Loadouts } from './useLoadouts';
import type { Navigation } from './useNavigation';
import type { Selection } from './useSelection';

/**
 * The items list's hero filter (user, 2026-12-12): the build's hero(es), plus owned heroes with enough stars to
 * unlock one of their exclusive items as starting equipment, of the build's classes. Testing lists every hero.
 */
function heroFilterOptions({ data, bagProfile, editingEnemy, heroId, heroClass, partnerId, partnerClass }: ShownBuild, modeSection: Navigation['modeSection']) {
  const active = [heroId, partnerId].filter((x): x is string => !!x);
  const stars = new Map(bagProfile.heroes.map((h) => [h.id, h.stars]));
  const classes = [heroClass, partnerClass].filter(Boolean);
  const testing = modeSection === 'testing' || editingEnemy;
  return [...data.heroes.values()]
    .filter((h) => {
      if (active.includes(h.id) || testing) return true;
      const have = stars.get(h.id);
      if (have === undefined || (!testing && !classes.includes(h.class))) return false;
      const excl = new Set(h.exclusive_items.map((x) => x.item));
      return h.supplies.some((s) => excl.has(s.item) && s.stars <= have);
    })
    .map((h) => {
      const playing = active.includes(h.id);
      // A hero you aren't playing: only the exclusives your stars unlock as starting equipment (user, 2026-12-13).
      const have = stars.get(h.id) ?? -1;
      const excl = new Set(h.exclusive_items.map((x) => x.item));
      const only = playing || testing ? undefined : h.supplies.filter((s) => excl.has(s.item) && s.stars <= have).map((s) => s.item);
      return { id: h.id, name: h.name, src: h.icon ? assetUrl(h.icon) : classIcon(h.class), tag: playing ? 'playing' : stars.has(h.id) ? `${stars.get(h.id)}★` : undefined, only };
    });
}

interface Props {
  build: ShownBuild;
  loadouts: Loadouts;
  nav: Navigation;
  selection: Selection;
  itemBox: ItemBoxState;
  startPlacing: BagActions['startPlacing'];
  editBag: BuildEdit['editBag'];
  /** Open an item or gear piece in the item editor. */
  onEditItem: (target: EditTarget) => void;
}

export function ItemsPanel({ build, loadouts, nav: { tab, mobile, modeSection }, selection: { setSelected, setExtra }, itemBox: { peekList, hushRow, setShownPick }, startPlacing, editBag, onEditItem }: Props) {
  const { data, loadout, editingEnemy, itemClasses, stats } = build;
  const { ownLoadout, testStats, setTestStats, supplyIds } = loadouts;
  const supply = supplySummary(loadout);
  const { numberKeys } = useSettings();
  return (
    <Panel id="battle.items" title="Items" tools={<><RowsSlider /><CostToggle /></>}>
      <ItemBrowser
        data={data}
        heroClass={itemClasses}
        classLocked={modeSection !== 'testing' && !editingEnemy}
        heroOptions={heroFilterOptions(build, modeSection)}
        showEnemyItems={editingEnemy}
        supplyIds={supplyIds}
        numberKeys={numberKeys && tab === 'bag' && !mobile}
        {...(editingEnemy || !ownLoadout
          ? {}
          : {
              stats: {
                changed: Object.keys(testStats).length > 0,
                body: <TestStats data={data} own={computeAccountStats(data, ownLoadout.profile, buildHeroIds(ownLoadout)).detailed} tests={testStats} stats={stats} onChange={setTestStats} />,
              },
            })}
        onPick={(e) => {
          hushRow(e.id);
          startPlacing(e.id);
        }}
        onHover={(e) => peekList(e && !e.needsShape ? `item:${e.id}` : null)}
        onShow={(id) => {
          setSelected(null);
          setExtra([]);
          setShownPick(`item:${id}`);
        }}
        onEdit={(e) => {
          onEditItem({ category: e.kind === 'gear' ? 'gear' : 'items', id: e.id });
        }}
        starting={{
          heroName: loadout.hero?.name ?? null,
          used: supply?.used ?? 0,
          capacity: supply?.capacity ?? 0,
          available: availableSupplies(loadout),
          inBag: new Set([...loadout.entries.values()].filter((e) => e.supply).map((e) => e.def.id)),
          onAdd: (s) => startPlacing(s.item.id, true),
          onRemove: (itemId) => {
            editBag((l) => ({ ...l, placements: l.placements.filter((p) => !(p.supply && p.item === itemId)) }));
            setSelected(null);
          },
        }}
      />
    </Panel>
  );
}
