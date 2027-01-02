/** The Bag box of the Build page: the bag and its storage, their buttons, the build's value and its checks. */
import type { ReactNode } from 'react';
import { toggleEnhancedCell } from '../../engine/enhanced';
import type { LoadResult } from '../../engine/loader';
import { trashIcon } from '../assets';
import { BagGrid, MARGIN } from '../components/BagGrid';
import { Panel } from '../components/Panel';
import { IssuesPanel } from '../components/StatsPanel';
import { Bin, Storage, type StoredView, storedView } from '../components/Storage';
import { type Settings, setSettings } from '../settings';
import { buildFlags } from '../state/dataFlags';
import { STORAGE_CELLS } from './cellSize';
import type { BuildChecks } from './checks';
import type { ClearBag } from './ClearBag';
import type { ShownBuild } from './shownBuild';
import type { BagActions } from './useBagActions';
import type { BuildEdit } from './useBuildEdit';
import type { ItemBoxState } from './useItemBox';
import type { Loadouts } from './useLoadouts';
import type { Navigation } from './useNavigation';
import type { Selection } from './useSelection';

const FULL_MASK = () => new Array(48).fill(1) as number[];

/** What the keys do with what's selected: one line, the rest in its tooltip. */
function SelectionHint({ build: { bagLayout }, selection: { selected, extra }, defOf, showName }: { build: ShownBuild; selection: Selection; defOf: BagActions['defOf']; showName: boolean }): ReactNode {
  const selectedPlacement = selected ? bagLayout.placements.find((x) => x.id === selected) : undefined;
  const selectedStored = selected ? bagLayout.storage?.find((x) => x.id === selected) : undefined;
  const selectedName = (() => {
    const it = selectedPlacement ?? selectedStored;
    return it ? (defOf(it.item)?.name ?? it.item) : '';
  })();
  if (extra.length > 0) {
    const keys = 'Drag one to move them all together (space while dragging turns the group); arrows move them, space turns them round their middle, Delete or Ctrl+X removes, Ctrl+D copies them. Ctrl+click adds or takes one out; Shift+click two corners, or Shift+drag, selects a rectangle. A move that doesn\'t fit is refused.';
    return (
      <span title={keys}>
        <b>{extra.length + 1} items selected</b> {keys}
      </span>
    );
  }
  if (!selectedStored && !selectedPlacement) return null;
  const hint = selectedStored
    ? 'In the storage: drag it into the bag. Space or another click rotates it, Delete removes it. Ctrl+D copies it.'
    : 'Arrows move it, space or another click rotates it (space works while dragging too), Delete or Ctrl+X removes it (or drag it out of this box). Ctrl+D copies it, Ctrl+Z undoes.';
  return (
    <span className="bag-sel-line" title={hint}>
      {showName && <b className="selected-name">{selectedName}</b>}
      {selectedPlacement?.supply && <span className="badge">starting equipment</span>}
      {hint}
    </span>
  );
}

interface Props {
  build: ShownBuild;
  loaded: LoadResult;
  loadouts: Loadouts;
  selection: Selection;
  itemBox: ItemBoxState;
  actions: BagActions;
  editBag: BuildEdit['editBag'];
  checks: BuildChecks;
  clear: ClearBag;
  nav: Navigation;
  settings: Settings;
  /** The size of the bag's cells now (px). */
  cell: number;
  onFight: () => void;
}

export function BagBox({ build, loaded, loadouts, selection, itemBox, actions, editBag, checks, clear, nav, settings, cell, onFight }: Props) {
  const { data, loadout, bagLayout, enemyName, noPets, heroClass, bagSizes, bagSize, storedOwn, gearMissing, enhancer } = build;
  const { side, setSide, enemyBuild, issues, spawned, hasSpawns, value } = loadouts;
  const { selected, setSelected, extra, setExtra, hovered, setHovered, flash } = selection;
  const { setPeek, setQuiet } = itemBox;
  const { maskEdit, setMaskEdit, enhanceEdit, setEnhanceEdit, bagBoxRef, defOf, shiftSelect, boxSelect, placeAllGear, dropTarget, onKey, onDrop, onStore, onTrash, lookBuild } = actions;
  const { clearButton, setAskClear, setClearStorage } = clear;
  const { mobile, wideBuild, setTab, setDataFocus } = nav;
  const flags = buildFlags(loadout, loaded);
  /** Something in the bag or the storage is selected. */
  const hasSelected = !!selected && (bagLayout.placements.some((x) => x.id === selected) || !!bagLayout.storage?.some((x) => x.id === selected));

  /** The storage box's items, drawn like the bag's. */
  const storedViews: StoredView[] = (bagLayout.storage ?? []).flatMap((st) => {
    if (noPets && data?.items.get(st.item)?.kind === 'pet_spawn') return [];
    const view = loadout ? storedView(loadout, st) : null;
    return view ? [view] : [];
  });

  const toggleMask = (x: number, y: number) =>
    editBag((l) => {
      const m = [...(l.bag?.mask ?? FULL_MASK())];
      m[y * 8 + x] = m[y * 8 + x] ? 0 : 1;
      return { ...l, bag: { mask: m } };
    });
  const toggleEnhanced = (x: number, y: number) =>
    editBag((l) => {
      const cells = l.enhanced_cells ?? [];
      // Never more than the hero's skill enhances (user, 2026-12-21); a marked one can always be unmarked.
      const next = toggleEnhancedCell(cells, x, y, enhancer?.count ?? 0);
      return next === cells ? l : { ...l, enhanced_cells: next };
    });
  // The storage box: as tall as the bag (with its 1-cell border), level with it, about a third as wide.
  // As tall as the bag's own cells and level with them (the border around the bag isn't counted); wide enough
  // for items at full size.
  const bagMargin = MARGIN;
  // Phones: a wide, low strip under the bag instead of a tall box beside it (tester, 2026-12-12).
  const storageH = (mobile ? Math.min(4, loadout.bag.height) : loadout.bag.height) * cell;
  // 3 cells wide beside the bag (user, 2026-12-13: less dead space, so the Items box gets the room).
  const storageW = (mobile ? loadout.bag.width : STORAGE_CELLS) * cell;
  const bagSizePick = (
    <label className="muted" title={`The bags ${heroClass ? `a ${heroClass}` : 'this class'} can have: the full 8 × 6 one, or a smaller one`}>
      Bag{' '}
      <select
        aria-label="Bag size"
        value={bagSize ?? ''}
        onChange={(e) => {
          const size = bagSizes.find((b) => b.name === e.target.value);
          if (!size) return;
          setMaskEdit(false);
          editBag((l) => (size.mask ? { ...l, bag: { mask: size.mask } } : { ...l, bag: undefined }));
        }}
      >
        {bagSize === null && <option value="">Custom</option>}
        {bagSizes.map((b) => (
          <option key={b.name} value={b.name}>
            {b.name === 'Full' ? 'Full (48)' : b.name}
          </option>
        ))}
      </select>
    </label>
  );
  return (
      <div
        ref={bagBoxRef}
        className="bag-box"
      >
      <Panel
        id="battle.bag"
        title="Bag"
        className="bag-panel"
        // The keys for what's selected stand beside the title, so the bag never moves (user, 2026-12-14); with
        // nothing selected there's no text (owner, 2026-12-29: "Just remove the random flavor text here pls").
        aside={
          <>
            {loadout.layoutData.placements.length} placed{bagLayout.storage?.length ? ` · ${bagLayout.storage.length} stored` : ''}
            <span className="bag-status"><SelectionHint build={build} selection={selection} defOf={defOf} showName={settings.showSelectedName} /></span>
          </>
        }
        tools={
          enemyBuild && (
            <span className="tabs whose" role="radiogroup" aria-label="Whose build" title="Which bag this box edits: yours, or your opponent's (it has its own bag, hero, gear and pets)">
              <button role="radio" aria-checked={side === 'me'} className={`small${side === 'me' ? ' active' : ''}`} onClick={() => setSide('me')}>
                My build
              </button>
              <button role="radio" aria-checked={side === 'enemy'} className={`small${side === 'enemy' ? ' active enemy-side' : ''}`} onClick={() => setSide('enemy')}>
                ⚔ {enemyName}
              </button>
            </span>
          )
        }
      >
        {(maskEdit || enhanceEdit) && !extra.length && !hasSelected && (
          <div className="bag-editing small">
            {maskEdit ? (
              <div>Click cells to open or close them.</div>
            ) : (
              <div>
                Click the {enhancer?.count === 1 ? 'slot' : `${enhancer?.count ?? ''} slots`} {enhancer?.skill ?? 'the hero skill'} enhanced this run
                {enhancer ? ` (${enhancer.label})` : ''}: they're random in game.
                {enhancer && (bagLayout.enhanced_cells?.length ?? 0) >= enhancer.count && ' To move a mark, click it off first.'}
              </div>
            )}
          </div>
        )}
        {/* Items move with our own pointer drag only, never the browser's: pressing here drops any text selection, which
            the browser would otherwise drag as a faded picture of the whole bag (user's screenshot, 2026-12-14). */}
        <div className="bag-and-storage" onDragStart={(e) => e.preventDefault()} onPointerDownCapture={() => window.getSelection()?.removeAllRanges()}>
          <div className="bag-column">
            <BagGrid
              sized
              flash={flash ?? undefined}
              loadout={loadout}
              issues={issues}
              selected={selected}
              hovered={hovered}
              maskEdit={maskEdit}
              enhanced={bagLayout.enhanced_cells ?? []}
              enhancedLook={enhancer}
              enhanceEdit={enhanceEdit}
              onToggleEnhanced={toggleEnhanced}
              onSelect={(id) => {
                setSelected(id);
                setQuiet(null);
                setExtra([]);
              }}
              multi={extra.length ? new Set([selected!, ...extra]) : undefined}
              onShiftSelect={shiftSelect}
              onBoxSelect={boxSelect}
              onRotate={() => onKey('rotate')}
              onHover={(id) => {
                setHovered(id);
                setPeek(id);
              }}
              onToggleMask={toggleMask}
              dropTarget={dropTarget}
              onDrop={onDrop}
              onKey={onKey}
              acceptsNew
              ghosts={settings.hideSpawns ? undefined : spawned}
            />
          </div>
          {/* Bag and storage in one frame, the same space on every side; the storage sits close to the
              bag's cells, over the bag's empty border (user, 2026-12-12). */}
          <div className="storage-slot" style={{ ['--bag-m' as string]: `${bagMargin * cell}px` }}>
            <Storage
              items={storedViews}
              width={storageW}
              height={storageH}
              selected={selected}
              look={lookBuild}
              onSelect={(id) => {
                setSelected(id);
                setQuiet(null);
                setExtra([]);
              }}
              onHover={setPeek}
              onRotate={() => onKey('rotate')}
              onKey={onKey}
              onDrop={onStore}
              top={mobile ? 0 : bagMargin * cell}
              flash={flash ?? undefined}
            />
            {/* Phones: a trash can beside the storage; off the bag still works too (Discord suggestion, 2026-12-27). */}
            {mobile && <Bin onDrop={onTrash} />}
          </div>
        </div>
        <div className="row small bag-tools">
          <button className="primary" onClick={onFight} title="Go to the Battle tab and run the battle as it's set there">
            ⚔ Fight
          </button>
          {/* Show or hide pets' and skins' items in the bag (user, 2026-12-14), the opponent's too (Discord suggestion, 2027-01-02). */}
          {hasSpawns && (
            <label
              className="check-line"
              title={
                settings.hideSpawns
                  ? "Pets' and skins' items (Spider Egg Sacks …) are kept out of the bag; the battle puts them in the first free spots"
                  : "Pets' and skins' items (Spider Egg Sacks …) are in the bag and can be moved; untick to keep them out"
              }
            >
              <input type="checkbox" checked={!settings.hideSpawns} onChange={(e) => setSettings({ hideSpawns: !e.target.checked })} /> Pet spawns
            </label>
          )}
          {/* At the right (Discord suggestion, 2026-12-28). A screenshot into the bag is under Import, and the bag as a
              picture beside Export, in the Build box (Discord suggestion, 2026-12-29). */}
          {/* Phones: here, so the line under this one is the build value's alone (Discord, 2026-12-29). */}
          {mobile && bagSizePick}
          <span className="bag-icons">
            <button ref={clearButton} className="bag-tool icon-only" aria-label="Clear all" title="Clear all: empty the bag" disabled={!bagLayout.placements.length && !storedOwn} onClick={() => (setClearStorage(!bagLayout.placements.length), setAskClear(true))}>
              <img className="bag-tool-pic" src={trashIcon()} alt="" />
            </button>
          </span>
        </div>
        <div className="row small bag-foot">
          {value && (
            <span
              className="build-value"
              title={`Shop value of the ${value.items} bought item(s) in the bag; starting equipment, gear, pet / skin spawns and stored items don't count.${value.unknown.length ? `\nValue not known: ${value.unknown.join(', ')}` : ''}`}
            >
              Build value <b>{value.total}</b> coins
              {value.unknown.length > 0 && <span className="warn"> + ? ({value.unknown.length} unknown)</span>}
            </span>
          )}
          {/* The checks as a pill a bit right of the build value (user, 2026-12-13: no Checks box). */}
          <IssuesPanel
            issues={issues}
            onSelect={setSelected}
            actionsFor={checks.issueActions}
            onFixAll={checks.fixAllIssues}
            onGo={checks.goToIssue}
            floatOver={wideBuild ? '[data-tour="battle.items"]' : undefined}
            extra={
              flags.length > 0 && (
                <div className="issue warning small data-note" title={flags.map((f) => `${f.name} (${f.id})${f.problems.length ? `: ${f.problems.length} problem(s)` : ''}`).join('\n')}>
                  Some game data this build uses isn't confirmed in game yet{flags.some((f) => f.problems.length) ? ', or has problems in the data files' : ''}:{' '}
                  {flags
                    .slice(0, 8)
                    .map((f) => f.name)
                    .join(', ')}
                  {flags.length > 8 ? ` and ${flags.length - 8} more` : ''}. Results that depend on it may be off.{' '}
                  <button
                    className="small"
                    onClick={() => {
                      setDataFocus(true);
                      setTab('data');
                    }}
                  >
                    Look in the Data tab
                  </button>
                </div>
              )
            }
          />
          {/* Gear that's equipped but not in the bag (user, 2026-12-14: here in the Bag box, not in the Gear box). */}
          {gearMissing.length > 0 && (
            <button className="small primary place-gear" title={`Put the equipped gear that isn't in the bag into it: ${gearMissing.map((g) => data.gear.get(g)?.name ?? g).join(', ')}`} onClick={() => placeAllGear(gearMissing)}>
              Place all gear ({gearMissing.length})
            </button>
          )}
          <span className="row">
            {!mobile && bagSizePick}
            {/* No "Edit cells" (user, 2026-12-12: clutter): bags are picked by size; saved custom cells still load. */}
            {(enhancer || (bagLayout.enhanced_cells?.length ?? 0) > 0) && (
              <button
                className={enhanceEdit ? 'primary small' : 'small'}
                onClick={() => {
                  setEnhanceEdit((m) => !m);
                  setMaskEdit(false);
                }}
                style={enhancer && !enhanceEdit ? { borderColor: enhancer.color } : undefined}
                title={enhancer ? `Mark the ${enhancer.count === 1 ? 'slot' : `${enhancer.count} slots`} ${enhancer.skill} enhanced this run: ${enhancer.label}` : "This hero has no skill that enhances slots: these marks do nothing"}
              >
                {enhanceEdit ? 'Done' : `${enhancer ? `${enhancer.skill} slots` : 'Enhanced cells'}${bagLayout.enhanced_cells?.length ? ` (${bagLayout.enhanced_cells.length})` : ''}`}
              </button>
            )}
          </span>
        </div>
        {!enhancer && (bagLayout.enhanced_cells?.length ?? 0) > 0 && (
          <div className="issue warning small">
            {bagLayout.enhanced_cells!.length} enhanced cell(s) are marked, but this hero has no skill that enhances slots, so they do nothing.{' '}
            <button className="small" onClick={() => editBag((l) => ({ ...l, enhanced_cells: undefined }))}>
              Clear them
            </button>
          </div>
        )}
        {enhancer && (bagLayout.enhanced_cells?.length ?? 0) > enhancer.count && (
          <div className="issue warning small">
            {enhancer.skill} enhances {enhancer.count} slot{enhancer.count === 1 ? '' : 's'}; {bagLayout.enhanced_cells!.length} are marked.
          </div>
        )}
      </Panel>
      </div>
  );
}
