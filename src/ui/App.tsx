/** Overgeared Hero backpack simulator — local web UI (SPEC §8). */
import { type CSSProperties, type ReactNode, useMemo, useRef, useState } from 'react';
import { footprintOf } from '../engine/bag';
import { applySetup } from '../engine/layoutSetup';
import { computeAccountStats } from '../engine/accountStats';
import { type LoadoutIssue, buildHeroIds, buildLoadout } from '../engine/loadout';
import type { LayoutData, Profile } from '../engine/model';
import { readBuild } from '../engine/saves';
import { assetUrl, classIcon, copyIcon, petCostIcon, trashIcon } from './assets';
import { bagImageBlob } from './bagImage';
import { availableSupplies, supplySummary } from '../engine/validate';
import { Dialog } from './components/Dialog';
import { type SaveStore, StoreContext, TEMP_BUILD, fileStore, lastBuild, tempBuild } from './saves';
import { FitBagPreview } from './components/BagPreview';
import { TestStats, TestStatsChip } from './components/TestStats';
import { BagGrid, MARGIN } from './components/BagGrid';
import { RemoveOverlay } from './components/DragOff';
import { getSettings, setSettings, useSettings } from './settings';
import { DragLayer, beginDrag } from './drag';
import { missingGear } from './state/bagEdit';
import { ColumnDrag } from './components/ColumnDrag';
import { Bin, Storage, type StoredView, storedView } from './components/Storage';
import { enhancerOf, toggleEnhancedCell } from '../engine/enhanced';
import { bagSizesFor, sizeOf } from './state/bagSizes';
import { ItemDrawer } from './components/ItemDrawer';
import { parseAbbrev } from '../engine/numbers';
import { BattleTab } from './components/BattleTab';
import { type NavSection, type Page, Sidebar, SideRail, type SideTools } from './components/Sidebar';
import { DataPanel } from './components/DataPanel';
import { EnemyItemEditor } from './components/EnemyItemEditor';
import { MonsterMaker } from './components/MonsterMaker';
import { CostToggle, ItemBrowser, RowsSlider, ViewToggle } from './components/ItemBrowser';
import { type EditTarget, ItemEditor } from './components/ItemEditor';
import { BuildPicker } from './components/BuildPicker';
import { ArrangeLayer } from './components/ArrangeLayer';
import { Panel, showBox } from './components/Panel';
import { ColorEditor } from './colorEdit';
import { type BoxView, useBoxView } from './components/SlotTiles';
import { GearEditor, HeroEditor, HeroInfo, LinksEditor, PetsEditor, SkinsEditor, petCost, petPoints } from './components/SetupEditors';
import { OptimizePanel } from './components/OptimizePanel';
import { PuzzlePage } from './components/PuzzlePage';
import { ProfileEditor } from './components/ProfileEditor';
import { type IssueAction, IssuesPanel } from './components/StatsPanel';
import { type FixContext, fixAll, fixesFor, placeOfIssue } from './state/issueFixes';
import { buildDataRefs, buildFlags } from './state/dataFlags';
import { LandingPage, guideDone } from './components/Landing';
import { SiteFooter } from './components/SiteFooter';
import { APP_TOUR, Tour } from './components/Tour';
import {
  type UiLayout,
  importedBag,
  equipFromScreenshot,
  petsFromScreenshot,
} from './state/layoutOps';
import { ScreenshotImport } from './components/ScreenshotImport';
import { buildCodes } from './app/buildCodes';
import { STORAGE_CELLS } from './app/cellSize';
import { SettingsDialog } from './app/SettingsDialog';
import { STEPS } from './app/steps';
import { useAccountFiles } from './app/useAccountFiles';
import { useArrangement } from './app/useArrangement';
import { useBagActions } from './app/useBagActions';
import { useBagCellSize } from './app/useBagCellSize';
import { useBagPicture } from './app/useBagPicture';
import { useBuildEdit } from './app/useBuildEdit';
import { useBuildFiles } from './app/useBuildFiles';
import { useGameData } from './app/useGameData';
import { useItemBox } from './app/useItemBox';
import { useItemDetails } from './app/useItemDetails';
import { useLoadouts } from './app/useLoadouts';
import { useMessages } from './app/useMessages';
import { useNavigation } from './app/useNavigation';
import { accountOf, useSaves } from './app/useSaves';
import { useScreenshotImport } from './app/useScreenshotImport';
import { useSelection } from './app/useSelection';
import { useShortcuts } from './app/useShortcuts';
import { useTutorial } from './app/useTutorial';

const FULL_MASK = () => new Array(48).fill(1) as number[];

export function App({ store: givenStore }: { store?: SaveStore } = {}) {
  const store = useMemo(() => givenStore ?? fileStore(), [givenStore]);
  const settings = useSettings();
  const nav = useNavigation(settings);
  const { tab, setTab, section, setSection, modeSection, setMenuOpen, mobile, small, wideBuild, step, showIf, goStep, openProfile } = nav;
  const { monsterLink, puzzleLink, dataFocus, setDataFocus, menuOpen, sidebarShown, sidebarLeaving } = nav;
  const messages = useMessages();
  const { message: shownMessage, messageLeaving, setMessage, say, notice, setNotice } = messages;
  const selection = useSelection();
  const { selected, setSelected, extra, setExtra, hovered, setHovered, flash, flashInBag } = selection;
  const itemBoxState = useItemBox({ mobile, setSelected });
  const { pinned, setPinned, peek, setPeek, peekList, hushRow, keepPeek, quiet, setQuiet, shownPick, setShownPick, floatRef, floatAt } = itemBoxState;
  /** Clear all: asking first, right at the button (tester, 2026-12-14). */
  const clearButton = useRef<HTMLButtonElement>(null);
  const [askClear, setAskClear] = useState(false);
  const [clearStorage, setClearStorage] = useState(false);
  /** The Fight button was pressed: the Battle tab runs as soon as it can (0 = nothing asked). */
  const [runRequest, setRunRequest] = useState(0);
  const [editTarget, setEditTarget] = useState<EditTarget | null>(null);
  /** Item editor tab: the game's data, or monster items for enemies. */
  const [editorMode, setEditorMode] = useState<'game' | 'enemy'>('game');
  const { showGuide, setShowGuide, closeLanding, askTour, setAskTour, touring, setTouring, tourStartAccount, askBackup, setAskBackup } = useTutorial();
  // Compact view of the Gear, Pets and Skins boxes (tester's idea, user 2026-12-13).
  const [gearView, , gearToggle] = useBoxView('gear');
  // Pets, Skins and Skill links are only ever picked (user, 2026-12-13: they never need a list view): slots only.
  const petsView = 'compact' as BoxView;
  const skinsView = 'compact' as BoxView;
  const linksView = 'compact' as BoxView;
  const [showSettings, setShowSettings] = useState(false);
  /** Opening a build from the Battle tab while the open one has unsaved changes: asks first. */
  const [askOpen, setAskOpen] = useState<{ name: string | null } | null>(null);
  const arrangement = useArrangement({ settings, shown: wideBuild && !mobile && tab === 'bag', gearView });
  const { arranging, setArranging, arranged, buildPage, pageRoom, foldedBoxes, places, slimBox, placeOf, startArranging } = arrangement;
  const game = useGameData(store);
  const { snap, loadError, loaded, data, dataRef, refresh } = game;
  const saves = useSaves({ store, game, messages, setSelected, setPinned });
  const { account, setAccount, v1Ref, accountText, builds, buildModes, openLayout, openTemp, layout, setLayout, layoutName, setLayoutName, setLayoutDirty, unsaved } = saves;
  const loadouts = useLoadouts({ data, saves, settings, modeSection });
  const { side, setSide, testStats, setTestStats, realProfile, maxAll, profile, enemyBuild, enemyName, editingEnemy, bagLayout, bagProfile } = loadouts;
  const { dualAllowed, modeLayout, ownLoadout, playerLoadout, noPets, loadout, hasSpawns, issues, spawned, value, stats, supplyIds, profileIssues } = loadouts;
  const detailsOf = useItemDetails(data, loadouts);
  const edit = useBuildEdit({ data, saves, loadouts, messages, setSelected, setPinned });
  const { editLayout, editBag, editMyProfile, setBagProfile, setBuildHero, swapHeroes, myBuild, layoutAsBuild } = edit;
  const { shotImport, setShotImport, unsureRarity, setUnsureRarity } = useScreenshotImport({ tab, layoutName, editingEnemy });
  const actions = useBagActions({ data, loadouts, editBag, selection, itemBox: itemBoxState, say, mobile });
  const { maskEdit, setMaskEdit, enhanceEdit, setEnhanceEdit, bagBoxRef, defOf, placeDef, startPlacing, shiftSelect, boxSelect } = actions;
  const { swapGear, placeAllGear, withAllGear, reclassBag, dropTarget, onKey, onDrop, onStore, onTrash, lookBuild } = actions;
  const { copied, copyBagPicture, downloadBagPicture } = useBagPicture({ loadout, layoutName, say });
  const { previewOn, togglePreview, previewTexts, buildContents, loadPreviews, doSaveEnemyBuild, doDeleteLayout, doSaveLayout, doRename } = useBuildFiles({ store, data, saves, loadouts, setEnemyBuild: edit.setEnemyBuild, say });
  const { makeMyCode, doImportCode, makeEnemyCode, doImportEnemyCode, doImportOpponent } = buildCodes({ dataRef, saves, loadouts, edit, messages, setSelected, setPinned });
  const { importing, setImporting, askExport, setAskExport, doExportAccount, doPickAccountFile, doImportAccount } = useAccountFiles({ store, game, saves, messages });
  useShortcuts({
    tab,
    selected,
    setSelected,
    setPinned,
    undo: edit.undo,
    duplicateSelected: actions.duplicateSelected,
    onKey,
    actions: {
      'app.settings': () => setShowSettings(true),
      'app.sidebar': () => (mobile || small ? setMenuOpen((v) => !v) : setSettings({ sidebarHidden: !getSettings().sidebarHidden })),
      ...(tab === 'bag'
        ? {
            'build.preview': () => togglePreview(),
            'shot.import': () => setShotImport({ blob: null }),
            'shot.copy': () => void copyBagPicture(),
            'shot.download': () => void downloadBagPicture(),
          }
        : {}),
    },
  });
  /** The Fight button: to the Battle tab, running the battle as set there (or asking for an opponent first). */
  const fightNow = () => {
    setRunRequest((n) => n + 1);
    if (mobile) goStep('fight');
    else setTab('battle');
  };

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

  // ---------------------------------------------------------------- render
  if (loadError) {
    return (
      <div className="panel" style={{ margin: 24 }}>
        <h2>Couldn't load the game data</h2>
        <p>{loadError}</p>
        <p className="muted">{store.kind === 'files' ? 'Start the app with `npm run dev` from the project folder.' : 'Reload the page; if it keeps happening, the site may be updating.'}</p>
      </div>
    );
  }
  const cellNow = useBagCellSize({ loadout, bagBoxRef, settings, nav });
  if (!snap || !loaded || !data || !profile || !bagProfile || !loadout || !playerLoadout || !stats) return <div style={{ padding: 24 }}>Loading game data…</div>;

  const dataErrors = loaded.errors.length;

  const supply = supplySummary(loadout);
  /** Stored items that aren't a pet's or skin's: those come back by themselves. */
  const storedOwn = (bagLayout.storage ?? []).filter((x) => !['pet_spawn', 'skin_spawn'].includes(data.items.get(x.item)?.kind ?? '')).length;
  const selectedPlacement = selected ? bagLayout.placements.find((x) => x.id === selected) : undefined;
  const selectedStored = selected ? bagLayout.storage?.find((x) => x.id === selected) : undefined;
  const selectedName = (() => {
    const it = selectedPlacement ?? selectedStored;
    return it ? (defOf(it.item)?.name ?? it.item) : '';
  })();
  const bagHeroId = editingEnemy ? bagProfile.active_hero : (layout.hero ?? null);
  const heroClass = bagHeroId ? (data.heroes.get(bagHeroId)?.class ?? null) : null;
  // A double-up build: the bag is the main hero's class's; items and enhanced slots come from both heroes.
  const partnerId = editingEnemy ? null : (modeLayout.partner_hero ?? null);
  const partnerClass = partnerId ? (data.heroes.get(partnerId)?.class ?? null) : null;
  const itemClasses = heroClass && partnerClass && partnerClass !== heroClass ? `${heroClass}+${partnerClass}` : heroClass;
  const bagSizes = bagSizesFor(data, heroClass, partnerClass);
  // The Item box (user, 2026-12-12): on wide screens at the top of the left column, so it's in view with the page
  // scrolled to the top (user: "i cant even see it when im scrolled up to the top"); otherwise under the bag.
  // The Item box shows a hovered list row (not a selected or clicked item): it keeps out of that row's way.
  const detailsDocked = !!places?.details;
  const itemBox = (() => {
              // The Item box (user, 2026-12-12): beside the bag, never over it. Hover shows an item, a pin keeps one to compare.
              // A clicked (selected) item stays shown whatever the pointer passes over on its way to the box, until a click
              // elsewhere lets go of it (no ✕: the box's chevron folds it) (user, 2026-12-12); hover only previews while nothing is selected.
              const held = extra.length === 0 && selected !== quiet ? selected : null;
              const shownKey = held ?? shownPick ?? peek;
              const pin = pinned ? detailsOf(pinned) : null;
              const shown = shownKey && shownKey !== pinned ? detailsOf(shownKey) : null;
              const togglePin = (k: string) => setPinned((p) => (p === k ? null : k));
              // Wide screens: no box while nothing is shown; it floats over the shop (Items box), its only spot (user, 2026-12-13).
              if (wideBuild && !detailsDocked && !pin && !shown) return null;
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
                    <div className="small muted item-dock-empty">{detailsDocked && <h2>Item details</h2>}Hover over an item in the bag, the storage or the list to see its details here. Click one to keep it shown; 📌 pins it to compare.</div>
                  ) : (
                    // Moving the pointer onto the box keeps what it shows (to reach the pin).
                    <div className={`item-dock${pin && shown ? ' compare' : ''}`} onMouseEnter={keepPeek} onMouseLeave={() => setPeek(null)}>
                      {pin && <ItemDrawer {...pin} docked pinned onPin={() => togglePin(pinned!)} onFlash={flashInBag} />}
                      {shown && <ItemDrawer {...shown} docked onPin={() => togglePin(shownKey!)} onFlash={flashInBag} />}
                    </div>
                  )}
                </Panel>
              );
  })();
  /** What the keys do with what's selected: one line, the rest in its tooltip. */
  const selectionHint = (): ReactNode => {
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
        {settings.showSelectedName && <b className="selected-name">{selectedName}</b>}
        {selectedPlacement?.supply && <span className="badge">starting equipment</span>}
        {hint}
      </span>
    );
  };
  // One-click fixes on the checks (tester, 2026-12-14): Fix all applies each check's only fix; where there are
  // several (move it or store it, buy it or remove it…) the player picks on the check.
  const fixCtx: FixContext = {
    loadout,
    rebuild: (l) => buildLoadout(data, bagProfile, l).layout,
    footprint: (id) => {
      const d = placeDef(id);
      return d ? footprintOf(d) : null;
    },
    supplyIds,
  };
  const runFixes = (layoutFix: ((l: UiLayout) => UiLayout) | null | undefined, profileFix: ((p: Profile) => void) | null | undefined) => {
    if (layoutFix) editBag(layoutFix);
    if (profileFix) updateBag(profileFix);
  };
  const issueActions = (i: LoadoutIssue): IssueAction[] => fixesFor(i, fixCtx).map((f) => ({ label: f.label, run: () => runFixes(f.layout, f.profile) }));
  /** To what a check is about: its page or step, then its box lights up and its item is selected. */
  const goToIssue = (i: LoadoutIssue) => {
    const at = placeOfIssue(i);
    goStep(at.step);
    if (at.item) {
      setSelected(at.item);
      setExtra([]);
      setQuiet(null);
    }
    showBox(at.box);
  };
  const fixAllIssues = () => {
    const r = fixAll(issues, fixCtx);
    runFixes(r.layout, r.profile);
    if (r.applied) say(`Fixed ${r.applied} check${r.applied === 1 ? '' : 's'}${r.choices ? `; ${r.choices} need${r.choices === 1 ? 's' : ''} you to pick a fix` : ''}.`);
    else if (r.choices) say(`Pick a fix on ${r.choices === 1 ? 'the check' : `each of the ${r.choices} checks`}.`);
    return r.choices;
  };
  // The items list's hero filter (user, 2026-12-12): the build's hero(es), plus owned heroes with enough stars to
  // unlock one of their exclusive items as starting equipment, of the build's classes. Testing lists every hero.
  const heroFilterOptions = (() => {
    const active = [bagHeroId, partnerId].filter((x): x is string => !!x);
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
  })();
  const bagSize = sizeOf(bagLayout.bag?.mask, bagSizes);
  const gearMissing = missingGear(loadout, (bagLayout.storage ?? []).map((s) => s.item));
  const enhancer = enhancerOf(data, bagProfile, [bagHeroId, partnerId]);
  // The storage box: as tall as the bag (with its 1-cell border), level with it, about a third as wide.
  // As tall as the bag's own cells and level with them (the border around the bag isn't counted); wide enough
  // for items at full size.
  const bagMargin = MARGIN;
  const cell = cellNow;
  // Phones: a wide, low strip under the bag instead of a tall box beside it (tester, 2026-12-12).
  const storageH = (mobile ? Math.min(4, loadout.bag.height) : loadout.bag.height) * cell;
  // 3 cells wide beside the bag (user, 2026-12-13: less dead space, so the Items box gets the room).
  const storageW = (mobile ? loadout.bag.width : STORAGE_CELLS) * cell;
  // The Items box: beside the bag on wide screens; on phones right under the bag (tester, 2026-12-12).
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
  const itemsPanel = (
    <Panel id="battle.items" title="Items" tools={<><RowsSlider /><CostToggle /></>}>
      <ItemBrowser
        data={data}
        heroClass={itemClasses}
        classLocked={modeSection !== 'testing' && !editingEnemy}
        heroOptions={heroFilterOptions}
        showEnemyItems={editingEnemy}
        supplyIds={supplyIds}
        numberKeys={tab === 'bag' && !mobile}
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
          setEditTarget({ category: e.kind === 'gear' ? 'gear' : 'items', id: e.id });
          setTab('editor');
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
  const flags = buildFlags(loadout, loaded);
  const pets = petPoints(data, bagProfile, !!partnerId);
  /** Edit the profile being shown (mine or the enemy's) with a mutating function. */
  const updateBag = (fn: (p: Profile) => void) => {
    const next = structuredClone(bagProfile);
    fn(next);
    setBagProfile(next);
  };

  /** A build's bag for the list's previews (null = the temp build); the open build is shown as it is now. */
  const previewOf = (name: string | null) => {
    if (!data || !account) return null;
    try {
      let l: LayoutData;
      if (!editingEnemy && (name ?? '') === layoutName) l = layout;
      else if (name === null) {
        const t = tempBuild.read();
        l = t ? readBuild(t.text, { v1Profile: v1Ref.current, data: dataRef.current }).layout : { placements: [] };
      } else {
        const text = previewTexts[name];
        if (!text) return <span className="small muted">…</span>;
        l = readBuild(text, { v1Profile: v1Ref.current, data: dataRef.current }).layout;
      }
      return <FitBagPreview loadout={buildLoadout(data, applySetup(account, l.setup), l)} />;
    } catch {
      return <span className="small muted">no preview</span>;
    }
  };

  // On a phone, a page opens its first step (or stays on the current one if it's on that page): see `step`.
  const goPage = (sec: NavSection, t: Page) => {
    setSection(sec);
    if (t === 'data') setDataFocus(false);
    setTab(t);
    setMenuOpen(false);
  };
  /** What the bag and the item list share now, for the border between them. */
  const columnRoom = () => {
    const width = (sel: string) => document.querySelector<HTMLElement>(`.main.build > ${sel}`)?.offsetWidth ?? 0;
    const items = width('.build-items');
    return { room: width('.build-bag') + items, items };
  };

  const buildPanel = (
    <Panel
      id="battle.build"
      className="build-box"
      title={editingEnemy ? `${enemyName}'s build` : 'Build'}
    >
      <BuildPicker
        builds={builds}
        active={editingEnemy ? (enemyBuild?.source_layout ?? '') : layoutName}
        dirty={editingEnemy ? false : unsaved}
        saveEnabled={editingEnemy}
        noTemp={editingEnemy}
        // Only the gear a new build starts with isn't work that could be lost.
        tempHasItems={!layoutName && layout.placements.some((x) => !data.gear.has(x.item))}
        what={editingEnemy ? `${enemyName}'s build` : 'your build'}
        previews={previewOn}
        // The list: names only, or each build's bag too; its toggle is in the open list, the only thing it changes (2026-12-31).
        hotkeys={tab === 'bag'}
        label={editingEnemy ? `${enemyName}'s build` : 'Build'}
        listButtons={
          <ViewToggle
            label="Build list view"
            names={['Build names only', 'Build bag pictures']}
            titles={['Build list: names', "Build list: each build's bag too"]}
            view={previewOn ? 'compact' : 'list'}
            onChange={(v) => (v === 'compact') !== previewOn && togglePreview()}
          />
        }
        headButtons={<>
          {tab === 'bag' && wideBuild && !mobile && (
            <span className="view-toggle arrange-toggle">
            <button className={arranging ? 'active' : ''} aria-pressed={arranging} aria-label="Arrange the boxes" title="Arrange the boxes: move and resize them" onClick={() => (arranging ? setArranging(false) : startArranging())}>
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
                <path d="M2 2.5h5v11H2zM9.5 2.5H14v4H9.5zM9.5 9H14v4.5H9.5z" />
              </svg>
            </button>
            </span>
          )}
        </>}
        shareButtons={
          tab === 'bag' && (
            <span className="copy-wrap">
              <button
                className="bar-icon"
                aria-label="Bag → screenshot"
                disabled={bagLayout.placements.length === 0}
                title="Bag → screenshot: copy a picture of this bag to the clipboard (Export also saves it as a file)"
                onClick={() => void copyBagPicture()}
              >
                <img className="bag-tool-pic" src={copyIcon()} alt="" />
              </button>
              {copied !== null && (
                <span key={copied} className="copied-note" role="status">
                  Copied!
                </span>
              )}
            </span>
          )
        }
        extraButtons={
          <>
            {!editingEnemy && <TestStatsChip tests={testStats} onRevert={() => setTestStats({})} />}
            {settings.maxEverything && !editingEnemy && (
              // Max everything is on: in the build bar, no extra height (user, 2026-12-13).
              <span className="max-all-chip" role="alert" title="Builds act as if you own every hero, pet and skin at max stars, so this build may use things you don't own (e.g. a 3★ starting item with a 2★ hero) and may not work in game.">
                <b>⚠ Max Everything is on</b>
                <span className="max-all-why">may use things you don't own</span>
                <button className="small" onClick={() => setSettings({ maxEverything: false })}>
                  Turn off
                </button>
              </span>
            )}
          </>
        }
        renderPreview={previewOf}
        contents={buildContents}
        onOpenList={() => void loadPreviews()}
        modes={buildModes}
        mode={modeSection}
        onSave={(n, mode) => (editingEnemy ? doSaveEnemyBuild(n, mode) : doSaveLayout(n, mode))}
        onRename={(from, to, mode) => void doRename(from, to, mode)}
        onDelete={(n) => void doDeleteLayout(n)}
        onOpenTemp={openTemp}
        onLoad={(n) => {
          if (!editingEnemy) return void openLayout(n);
          layoutAsBuild(n)
            .then((b) => {
              editLayout((l) => {
                const en = l.battle?.enemy;
                return en && typeof en === 'object' ? { ...l, battle: { ...l.battle!, enemy: { ...en, name: n, build: b } } } : l;
              });
              say(`Loaded "${n}" as ${enemyName}'s build.`);
            })
            .catch((e) => say(`Couldn't load "${n}": ${(e as Error).message}`, true));
        }}
        makeCode={editingEnemy ? makeEnemyCode : makeMyCode}
        {...(loadout ? { bagImage: () => bagImageBlob(loadout) } : {})}
        allowAccount={!editingEnemy}
        onImportCode={(code, useAccount) => (editingEnemy ? doImportEnemyCode(code) : doImportCode(code, useAccount))}
        onScreenshot={(picture) => setShotImport({ blob: picture })}
        onCopy={
          editingEnemy
            ? undefined
            : () => {
                // A copy of this build as it is now (unsaved changes included) in the temp build; the saved build stays as saved.
                setLayout(({ name: _name, ...rest }) => rest);
                setLayoutName('');
                setLayoutDirty(false);
                lastBuild.set(TEMP_BUILD);
                say(`Copied "${layoutName}" into the temp build. Save it under a new name to keep it.`);
              }
        }
        onNew={() => {
          if (editingEnemy) {
            editBag(() => withAllGear({ placements: [] }));
            setSelected(null);
            return;
          }
          // A new build starts in the temp build, with this build's hero, blessings, gear, pets and skins, and only the gear in the bag.
          setLayout((l) => withAllGear({ placements: [], ...(l.hero ? { hero: l.hero } : {}), ...(l.setup ? { setup: l.setup } : {}), ...(l.battle ? { battle: l.battle } : {}) }));
          setLayoutName('');
          setLayoutDirty(false);
          lastBuild.set(TEMP_BUILD);
          setSelected(null);
          setPinned(null);
        }}
      />
    </Panel>
  );

  const rail = !mobile && (small || settings.sidebarHidden);
  // Phones: a tool picked from the menu closes it, so it isn't left lying over the page.
  const fromMenu = (run: () => void) => () => {
    setMenuOpen(false);
    run();
  };
  const sideTools: SideTools = {
    onTutorial: showGuide ? undefined : fromMenu(() => setAskTour(true)),
    onExport: fromMenu(() => setAskExport(true)),
    exportTitle: `Download your account and every saved build as one .zip (a backup you can import later). Saved now in ${store.where()}.`,
    onImport: (f) => {
      setMenuOpen(false);
      void doPickAccountFile(f);
    },
    onSettings: fromMenu(() => setShowSettings(true)),
  };
  const linksHero = bagProfile.heroes.find((h) => h.id === bagProfile.active_hero);
  const linksAside = `${linksHero?.links.length ?? 0} / ${linksHero ? data.config!.heroes.skill_link_stars.filter((st) => st <= linksHero.stars).length : 0}`;
  const anyList = !mobile && (wideBuild ? false : [gearView, skinsView, linksView, petsView].includes('list'));
  // A gear piece's picture dragged into the bag (tester, 2026-12-14): one that's missing comes in new, one in the
  // storage box moves from there; one already in the bag is moved in the bag itself.
  const dragGear = (e: React.PointerEvent, gearId: string, copy: number) => {
    const placed = bagLayout.placements.filter((x) => x.item === gearId);
    const kept = (bagLayout.storage ?? []).filter((x) => x.item === gearId);
    if (copy < placed.length) return;
    const st = kept[copy - placed.length];
    beginDrag(e, st ? { kind: 'stored', id: st.id, item: gearId, rotation: st.rotation ?? 0, grab: 0, inCell: { x: 0.5, y: 0.5 }, scope: 'build' } : { kind: 'item', id: gearId, item: gearId, rotation: 0, grab: 0, inCell: { x: 0.5, y: 0.5 }, scope: 'build' });
  };
  const gearBox = () => (
    <div className={`setup-gear${(places?.gear?.w ?? 0) > 560 ? ' wide-box' : ''}`} style={placeOf('gear') ?? showIf(['gear'])}>
            <Panel id="battle.gear" title="Gear" tools={gearToggle}>
              <GearEditor data={data} profile={bagProfile} update={updateBag} loadout={loadout}
                stored={(bagLayout.storage ?? []).map((s) => s.item)} onDragGear={dragGear}
                onSwap={swapGear}
                unsureRarity={unsureRarity}
                onRarityChecked={(id) => setUnsureRarity((s) => new Set([...s].filter((x) => x !== id)))}
                compact={gearView === 'compact'}
              />
            </Panel>
            </div>
  );
  const petsBox = (
    <div className={`setup-pets${petsView === 'compact' && !mobile ? ' compact' : ''}`} style={placeOf('pets') ?? showIf(['pets'])}>
            <Panel id="battle.pets" title="Pets" aside={noPets ? <span className="muted">Not in raids</span> : petsView === 'compact' ? (
                <span className={`pet-points${pets.used > pets.max ? ' over' : ''}`} title={`Active pets cost ${pets.used} / ${pets.max} points`}>
                  <img src={petCostIcon()} alt="Pet points" />
                  {pets.used} / {pets.max}
                </span>
              ) : `${pets.used} / ${pets.max} points`}>
              <PetsEditor data={data} profile={bagProfile} update={updateBag} dual={!!partnerId} compact={petsView === 'compact'} off={noPets} />
            </Panel>
            </div>
  );
  const skinsBox = (
    <div className={`setup-skins${slimBox('skins')}`} style={placeOf('skins') ?? showIf(['skins'])}>
            <Panel id="battle.skins" title="Skins" aside={`${(bagProfile.equipped_skins ?? []).length} / 2`}>
              <SkinsEditor data={data} profile={bagProfile} update={updateBag} partnerId={partnerId} compact={skinsView === 'compact'} />
            </Panel>
            </div>
  );
  const linksBox = (
    <div className={`setup-links${slimBox('links')}`} style={placeOf('links') ?? showIf(['skins'])}>
            <Panel id="battle.links" title="Skill links" aside={linksAside}>
              <LinksEditor data={data} profile={bagProfile} update={updateBag} partnerId={partnerId} compact={linksView === 'compact'} />
            </Panel>
            </div>
  );
  return (
    <StoreContext.Provider value={store}>
    <DragLayer />
    {showGuide && tab === 'bag' && !askTour && (
      <LandingPage
        heroes={[...data.heroes.values()].filter((h) => h.icon).map((h) => ({ name: h.name, icon: assetUrl(h.icon) }))}
        empty={(account?.heroes.length ?? 0) === 0}
        onProfile={() => {
          closeLanding();
          openProfile();
        }}
        onTour={() => setAskTour(true)}
        onClose={closeLanding}
      />
    )}
    <div className={`app${settings.animateRotation ? ' anim-rot' : ''}${tab === 'bag' && !mobile ? ' locked' : ''}`} style={{ ['--rot-ms' as string]: `${settings.rotationMs}ms` }}>
      {showSettings && <SettingsDialog settings={settings} onClose={() => setShowSettings(false)} />}
      <ColorEditor />
      {mobile && (
        // Phones: one bar with ☰ (the sidebar opens over the page) and the steps.
        <div className="phone-bar">
          <button className="menu-button" aria-label="Menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((v) => !v)}>
            ☰
          </button>
          {STEPS.some((x) => x.tab === tab) ? (
            <nav className="steps" aria-label="Steps">
              {STEPS.map((x, i) => (
                <button key={x.id} aria-current={step === x.id ? 'step' : undefined} className={step === x.id ? 'active' : ''} onClick={() => goStep(x.id)}>
                  {i + 1}. {x.label}
                </button>
              ))}
            </nav>
          ) : (
            <h1>OG Backpack Simulator</h1>
          )}
        </div>
      )}
      {shownMessage && (
        <div className={`message-toast panel small at-${settings.messagePlace}${shownMessage.error ? ' field-error' : ''}${messageLeaving ? ' leaving' : ''}`} role="status">
          <span>{shownMessage.text}</span>
          {shownMessage.action && (
            <button className="small" onClick={shownMessage.action.run}>
              {shownMessage.action.label}
            </button>
          )}
          <button className="icon-button" aria-label="Dismiss the message" onClick={() => setMessage(null)}>
            ✕
          </button>
        </div>
      )}
      <div className={`shell${mobile ? ' mobile' : ''}${menuOpen ? ' menu-open' : ''}${small ? ' small' : ''}${rail ? ' no-sidebar' : ''}`}>
      {rail && <SideRail section={section} mode={modeSection} page={tab} onGo={goPage} tools={sideTools} onShow={() => (small ? setMenuOpen(true) : setSettings({ sidebarHidden: false }))} />}
      {sidebarShown && (
        <Sidebar
          section={section}
          mode={modeSection}
          page={tab}
          dataErrors={dataErrors}
          tools={sideTools}
          leaving={sidebarLeaving}
          onAbout={() => {
            setMenuOpen(false);
            goStep('items');
            setShowGuide(true);
          }}
          onHide={() => (mobile || small ? setMenuOpen(false) : setSettings({ sidebarHidden: true }))}
          onGo={goPage}
        />
      )}
      <div className="content">
      {askTour && (
        <Dialog
          title="Take the tour?"
          onCancel={() => setAskTour(false)}
          actions={[
            {
              label: 'Start the tour',
              kind: 'primary',
              onClick: () => {
                setAskTour(false);
                setSide('me');
                // The welcome card makes way: the tour ends on the Tutorial button that replaces it.
                guideDone.set(true);
                setShowGuide(false);
                tourStartAccount.current = accountText;
                setTouring(true);
                if (getSettings().sidebarHidden) setSettings({ sidebarHidden: false }); // the tour shows the sidebar
              },
            },
          ]}
        >
          <p className="small">A few minutes. It moves between the tabs, highlights each part with a short explanation, and lets you fill in your profile on the way. You can skip it at any step.</p>
        </Dialog>
      )}
      {touring && (
        <Tour
          steps={APP_TOUR}
          onTab={(t) => setTab(t as Page)}
          onStep={(x) => (mobile || small) && setMenuOpen(/^(sidebar|topbar)/.test(x.target ?? ''))}
          onClose={() => {
            setTouring(false);
            setMenuOpen(false);
            setTab('bag');
            // Done with the tour = done with the welcome card; the Tutorial button stays in the sidebar.
            guideDone.set(true);
            setShowGuide(false);
            if (accountText !== tourStartAccount.current) setAskBackup(true);
          }}
        />
      )}
      {askExport && (
        <Dialog
          title="Export your account?"
          onCancel={() => setAskExport(false)}
          actions={[
            {
              label: 'Download .zip',
              kind: 'primary',
              onClick: () => {
                setAskExport(false);
                void doExportAccount();
              },
            },
          ]}
        >
          <p className="small">
            This downloads one .zip file with your profile (heroes, pets, skins, gear and stats) and every build you've saved. Keep it as a backup, or bring everything to another browser or computer
            with Import account.
          </p>
        </Dialog>
      )}
      {askBackup && (
        <Dialog
          title="Back up your account?"
          onCancel={() => setAskBackup(false)}
          actions={[
            {
              label: 'Export account',
              kind: 'primary',
              onClick: () => {
                setAskBackup(false);
                void doExportAccount();
              },
            },
          ]}
        >
          <p className="small">
            Your profile is saved in {store.kind === 'browser' ? 'this browser' : 'the project folder'} already. Export account also downloads it (with every saved build) as one file, so you can bring
            it back on another browser or computer with Import account.
          </p>
        </Dialog>
      )}
      {notice && (
        <div className={`issue ${notice.notes.some((n) => n.level === 'warning') ? 'warning' : ''} notice`} role="status">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <b>{notice.title}</b>
            <button className="small" aria-label="Dismiss" onClick={() => setNotice(null)}>
              ✕
            </button>
          </div>
          <ul>
            {notice.notes.map((n, i) => (
              <li key={i}>{n.message}</li>
            ))}
          </ul>
        </div>
      )}
      {importing && (
        <Dialog
          title={`Import ${importing.file}?`}
          onCancel={() => setImporting(null)}
          actions={[{ label: 'Import', kind: 'primary', disabled: !importing.replaceAccount && importing.builds.length === 0, onClick: () => void doImportAccount(importing) }]}
        >
          {importing.accountText && (
            <label className="check-line">
              <input type="checkbox" checked={importing.replaceAccount} onChange={(e) => setImporting({ ...importing, replaceAccount: e.target.checked })} />
              <span>Replace my account (heroes, stars, skill links, auras) with the one in this file</span>
            </label>
          )}
          {importing.builds.length > 0 ? (
            <>
              <div style={{ marginTop: 8 }}>
                {importing.builds.length} build{importing.builds.length === 1 ? '' : 's'}:
              </div>
              <ul className="small">
                {importing.builds.map((b) => (
                  <li key={b.name}>
                    {b.name}
                    {builds.includes(b.name) && <span className="warn"> (replaces your saved build with this name)</span>}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <div className="small muted" style={{ marginTop: 8 }}>
              No builds in this file.
            </div>
          )}
          {importing.notes.map((n) => (
            <div key={n} className="small muted">
              {n}
            </div>
          ))}
          {importing.edits.length > 0 && (
            <div className="small" style={{ marginTop: 6 }}>
              Item editor changes for: {importing.edits.map((e) => e.category).join(', ')}
              {store.writeEdits ? ' (they replace yours for those kinds)' : <span className="warn"> (not applied in the local project: they live in data/)</span>}
            </div>
          )}
          <div className="small muted">Your other saved builds stay as they are.</div>
        </Dialog>
      )}

      {shotImport && data && (
        <ScreenshotImport
          data={data}
          initial={shotImport.blob}
          target={editingEnemy ? "the enemy's bag" : 'your bag'}
          onCancel={() => setShotImport(false)}
          onImport={(items, cols, seenPets) => {
            setShotImport(false);
            editBag((l) => importedBag(l, items, cols));
            let flagged: string[] = [];
            let raisedPets: string[] = [];
            if (bagProfile) {
              const eq = equipFromScreenshot(bagProfile.gear, items.map((r) => r.itemId), (id) => data.gear.get(id)?.slot);
              flagged = eq.unconfirmed;
              // Its pets too, when the picture shows them.
              const got = seenPets.length ? petsFromScreenshot(bagProfile, seenPets, (id, stars) => petCost(data, id, stars), petPoints(data, bagProfile, !!partnerId).max) : null;
              raisedPets = got?.raised.map((id) => data.pets.get(id)?.name ?? id) ?? [];
              const pets = got?.pets ?? bagProfile.pets;
              if (JSON.stringify([eq.gear, pets]) !== JSON.stringify([bagProfile.gear, bagProfile.pets])) updateBag((p) => void Object.assign(p, { gear: eq.gear, pets }));
            }
            setUnsureRarity(new Set(flagged));
            setSelected(null);
            setPinned(null);
            const unsure = items.filter((r) => !r.confident).length;
            setMessage({
              text: `${items.length} item(s)${seenPets.length ? ` and ${seenPets.length} pet(s)` : ''} put in the build from the screenshot${unsure ? `; ${unsure} marked to check` : ''}.${flagged.length ? ` Gear equipped: check the rarity of ${flagged.length} piece(s) in the Gear box.` : ''}${raisedPets.length ? ` ${raisedPets.join(', ')}: raised to the fewest stars it can have there.` : ''} Ctrl+Z undoes it.`,
            });
          }}
        />
      )}
      {askClear && (
        <Dialog
          title="Clear the bag?"
          anchor={clearButton.current}
          onCancel={() => setAskClear(false)}
          actions={[
            {
              label: 'Clear all',
              kind: 'danger',
              disabled: !bagLayout.placements.length && !clearStorage,
              onClick: () => {
                setAskClear(false);
                editBag((l) => ({ ...l, placements: [], ...(clearStorage ? { storage: undefined } : {}) }));
                setSelected(null);
                setPinned(null);
              },
            },
          ]}
        >
          <p className="small">
            Takes {bagLayout.placements.length} item{bagLayout.placements.length === 1 ? '' : 's'} out of the bag. Ctrl+Z undoes it.
          </p>
          {storedOwn > 0 && (
            <label className="check-line small">
              <input type="checkbox" checked={clearStorage} onChange={(e) => setClearStorage(e.target.checked)} />
              <span>Clear the storage too ({storedOwn})</span>
            </label>
          )}
        </Dialog>
      )}
      {tab === 'bag' && (
        <div ref={buildPage} className={`main build${arranged ? ' arranged' : ''}${editingEnemy ? ' editing-enemy' : ''}${wideBuild && !mobile ? ` slim-left${gearView === 'compact' ? ' gear-in' : ''}${settings.itemsWidth && !arranged ? ' sized' : ''}` : ''}`} style={settings.itemsWidth && wideBuild && !mobile ? ({ ['--items-w']: `${settings.itemsWidth}px` } as CSSProperties) : undefined}>
          <div className="build-strip" style={placeOf('build') ?? showIf(['hero', 'gear', 'pets', 'skins', 'items'])}>
            {buildPanel}
          </div>
          <RemoveOverlay scope="build" />
          <div className="stack build-items" style={mobile ? { display: 'none' } : (placeOf('items') ?? showIf(['items']))}>
            <div className="items-box">
            {!mobile && itemsPanel}
            </div>
          </div>
          <div className="stack build-bag" style={placeOf('bag') ?? showIf(['items'])}>
            {editingEnemy && (
              <div className="issue warning">
                Editing <b>{enemyName}</b>'s build: bag, hero, gear, pets and skins here, its heroes and auras in the Profile tab. It's saved with your build.{' '}
                <button onClick={() => setSide('me')}>Back to my build</button>
              </div>
            )}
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
                  <span className="bag-status">{selectionHint()}</span>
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
              {(maskEdit || enhanceEdit) && !extra.length && !selectedStored && !selectedPlacement && (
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
                <button className="primary" onClick={fightNow} title="Go to the Battle tab and run the battle as it's set there">
                  ⚔ Fight
                </button>
                {/* Show or hide pets' and skins' items in the bag (user, 2026-12-14). */}
                {!editingEnemy && hasSpawns && (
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
                  actionsFor={issueActions}
                  onFixAll={fixAllIssues}
                  onGo={goToIssue}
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
            {mobile && <div className="items-box">{itemsPanel}</div>}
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
          {/* Gear, Skins, Skill links and Pets each have a list and a compact view, in any mix (user, 2026-12-13):
              boxes in list view go to the top; compact ones fit below, Gear beside Skins over Skill links, Pets last. */}
          <div className={`stack build-setup${anyList ? ' has-list' : ''}`} style={showIf(['hero', 'gear', 'pets', 'skins'])}>
            {/* Fixed to its title's height; the details open over the boxes below it (the page doesn't scroll, user 2026-12-13). */}
            <div className="setup-hero" style={placeOf('hero') ?? showIf(['hero'])}>
            <Panel id="battle.hero" title="Hero" aside={mobile ? undefined : <HeroInfo data={data} profile={bagProfile} heroId={editingEnemy ? bagProfile.active_hero : (layout.hero ?? null)} />}>
              <HeroEditor data={data} profile={bagProfile} heroId={editingEnemy ? bagProfile.active_hero : (layout.hero ?? null)} onHero={(id) => {
                  reclassBag(id);
                  if (editingEnemy) setBagProfile({ ...bagProfile, active_hero: id });
                  else setBuildHero(id);
                }} update={updateBag} account={!editingEnemy} infoInHead={!mobile} onProfile={editingEnemy ? undefined : openProfile}
                {...(editingEnemy || !dualAllowed ? {} : { partnerId: layout.partner_hero ?? null, onPartner: (id: string | null) => editLayout((l) => ({ ...l, partner_hero: id ?? undefined })), partnerOptional: modeSection === 'testing', onSwap: swapHeroes })} maxed={!editingEnemy && maxAll} />
            </Panel>
            </div>
            {mobile ? (
              <>
                {gearBox()}
                {petsBox}
                {skinsBox}
                {linksBox}
              </>
            ) : wideBuild ? (
              // Wide screens: a narrow left column of Hero, Pets, Skins, Skill links, ending level with the bag box;
              // Gear goes in its own row under both (user, 2026-12-13).
              <>
                {petsBox}
                {skinsBox}
                {linksBox}
                {/* Compact Gear shares the column's free height with them, so every box has the same space round its pictures (tester, 2026-12-27). */}
                {gearView === 'compact' && <div className="build-gear compact">{gearBox()}</div>}
              </>
            ) : (
              <>
                {gearView === 'list' && gearBox()}
                {skinsView === 'list' && skinsBox}
                {linksView === 'list' && linksBox}
                {petsView === 'list' && petsBox}
                {(gearView === 'compact' || skinsView === 'compact' || linksView === 'compact') && (
                  <div className={`slots-cluster${gearView === 'compact' ? '' : ' no-gear'}`}>
                    {gearView === 'compact' && gearBox()}
                    {(skinsView === 'compact' || linksView === 'compact') && (
                      <div className="cluster-right">
                        {skinsView === 'compact' && skinsBox}
                        {linksView === 'compact' && linksBox}
                      </div>
                    )}
                  </div>
                )}
                {petsView === 'compact' && petsBox}
              </>
            )}
          </div>
          {wideBuild && !mobile && gearView === 'list' && <div className="build-gear list">{gearBox()}</div>}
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
      )}

      {/* Kept mounted (only hidden) so a battle's results survive switching tabs. */}
      <div style={tab === 'battle' ? undefined : { display: 'none' }}>
        <BattleTab
          onProfile={openProfile}
          onMode={mobile ? (m) => goPage(m, 'battle') : undefined}
          visible={tab === 'battle'}
          runRequest={runRequest}
          onRunRequestHandled={() => setRunRequest(0)}
          only={mobile ? (step === 'fight' ? 'fight' : 'opponent') : undefined}
          data={data}
          layout={layout}
          profile={profile}
          layoutName={layoutName}
          builds={builds}
          battle={layout.battle}
          onChange={(b) => editLayout((l) => ({ ...l, battle: b }), false)}
          myBuild={myBuild}
          layoutAsBuild={layoutAsBuild}
          onEditEnemy={() => {
            setSide('enemy');
            setSelected(null);
            // Phones show one step at a time: just switching the tab left an empty page.
            if (mobile) goStep('items');
            else setTab('bag');
          }}
          onOpenBuild={(name) => {
            if ((name ?? '') === layoutName) return;
            if (unsaved) setAskOpen({ name });
            else if (name === null) openTemp();
            else void openLayout(name);
          }}
          onKeep={(l) => {
            editLayout((cur) => ({ ...cur, placements: l.placements, ...(l.storage ? { storage: l.storage } : {}) }));
            say(layoutName ? `Kept the new arrangement in "${layoutName}" (not saved yet).` : 'Kept the new arrangement in the temp build.');
          }}
          onImportOpponent={doImportOpponent}
          onStatsChange={(p) => setAccount(accountOf(p))}
          testStats={testStats}
          onRevertStats={() => setTestStats({})}
          onPetActive={(id, on) => {
            const p = structuredClone(profile);
            for (const pet of p.pets) if (pet.id === id) pet.active = on;
            editMyProfile(p);
          }}
          {...(editingEnemy ? {} : { onPartner: (id: string | null) => editLayout((l) => ({ ...l, partner_hero: id ?? undefined })) })}
          {...(editingEnemy ? {} : { onCarriedAtk: (atk: string) => editLayout((l) => ({ ...l, carried_atk: parseAbbrev(atk) > 0 ? atk : undefined, carried_atk_pct: undefined })) })}
          {...(editingEnemy
            ? {}
            : {
                onCarriedCounter: (status: string, amount: string) =>
                  editLayout((l) => {
                    const { [status]: _old, ...rest } = l.carried_counters ?? {};
                    const next = parseAbbrev(amount) > 0 ? { ...rest, [status]: amount } : rest;
                    return { ...l, carried_counters: Object.keys(next).length ? next : undefined };
                  }),
              })}
          section={modeSection}
          onModeSwitch={(b) => editLayout((l) => ({ ...l, battle: b }), false, false)}
        />
      </div>
      {askOpen && (
        <Dialog
          title={askOpen.name === null ? 'Open the temp build?' : `Open "${askOpen.name}"?`}
          onCancel={() => setAskOpen(null)}
          actions={[
            {
              label: 'Open it',
              kind: 'primary',
              onClick: () => {
                if (askOpen.name === null) openTemp();
                else void openLayout(askOpen.name);
                setAskOpen(null);
              },
            },
          ]}
        >
          <p>Your unsaved changes to "{layoutName}" will be lost.</p>
        </Dialog>
      )}

      {/* Kept mounted (only hidden) so a run and its results survive switching tabs. */}
      <div style={tab === 'optimize' ? undefined : { display: 'none' }}>
        <OptimizePanel
          data={data}
          // Never with typed-over stats: it looks for what's best for the real build.
          profile={ownLoadout!.profile}
          layout={modeLayout}
          layoutName={layoutName}
          loadout={ownLoadout!}
          layouts={builds}
          layoutAsBuild={layoutAsBuild}
          setup={tab === 'optimize' ? buildPanel : null}
          section={modeSection}
          onBattlePage={() => setTab('battle')}
          onForceSkin={(id, on) => {
            const p = structuredClone(ownLoadout!.profile);
            const list = (p.skin_quests_forced ?? []).filter((x) => x !== id);
            p.skin_quests_forced = on ? [...list, id] : list;
            editMyProfile(p);
          }}
          onApply={(placements) => {
            editLayout((l) => ({ ...l, placements: placements.map((p, i) => ({ ...p, id: p.id ?? `${p.item}#${i + 1}` })) }));
            setSide('me');
            setTab('bag');
            say('Optimized build put in the Build tab (not saved yet).');
          }}
        />
      </div>

      {tab === 'profile' && (
        <>
          {editingEnemy && (
            <div className="issue warning" style={{ margin: '8px 12px 0' }}>
              Editing <b>{enemyName}</b>'s profile (stats, heroes, blessings, gear, pets, auras). It's saved with your build.{' '}
              <button onClick={() => setSide('me')}>Back to my profile</button>
            </div>
          )}
          <ProfileEditor
            data={data}
            profile={editingEnemy ? bagProfile : (realProfile ?? bagProfile)}
            issues={profileIssues}
            // Only what's about the account (the build's own checks are in the Build tab).
            loadoutIssues={issues.filter((i) => /^(blessing_|link_)/.test(i.code))}
            onGoToIssue={goToIssue}
            fixesForIssue={issueActions}
            editingEnemy={editingEnemy}
            // My HP / ATK / Block are in the Battle tab's "You" box; phones don't show that box, so they stay here.
            showStats={editingEnemy || mobile}
            // My Profile tab is the account only: heroes, stars, links, auras. It never touches the build's setup.
            onChange={(p) => (editingEnemy ? setBagProfile(p) : setAccount(accountOf(p)))}
          />
        </>
      )}

      {tab === 'puzzle' && <PuzzlePage data={data} say={say} link={puzzleLink} />}
      {tab === 'monster' && <MonsterMaker data={data} linkCode={monsterLink} />}

      {tab === 'editor' && (
        <>
          <div className="row editor-head" data-tour="editor.head">
            <div className="tabs" role="tablist" aria-label="Item editor mode">
              <button role="tab" aria-selected={editorMode === 'game'} className={editorMode === 'game' ? 'active' : ''} onClick={() => setEditorMode('game')}>
                Game items, gear and pets
              </button>
              <button role="tab" aria-selected={editorMode === 'enemy'} className={editorMode === 'enemy' ? 'active' : ''} onClick={() => setEditorMode('enemy')}>
                Monster items
              </button>
            </div>
            <span className="small muted">
              {editorMode === 'game'
                ? `Fix or add game data: shapes and item dots, stats, effects. ${store.kind === 'files' ? 'Your changes are saved into the database (data/<kind>.yaml); where they differ from the wiki, the wiki value is kept under corrections' : 'Your changes override the game data field by field and are kept in this browser (they go into your account export)'}.`
                : 'Items only enemies use (a monster\'s attacks and abilities), to give a typed-in enemy a bag.'}
            </span>
          </div>
          {editorMode === 'game' ? (
            <ItemEditor
              data={data}
              target={editTarget}
              onTarget={setEditTarget}
              onSaved={async (msg) => {
                say(msg);
                await refresh();
              }}
              onError={(msg) => say(msg, true)}
            />
          ) : (
            <EnemyItemEditor
              data={data}
              onSaved={async (msg) => {
                say(msg);
                await refresh();
              }}
              onError={(msg) => say(msg, true)}
            />
          )}
        </>
      )}

      {mobile && STEPS.some((x) => x.tab === tab) && (
        <div className="step-nav">
          {(() => {
            const i = STEPS.findIndex((x) => x.id === step);
            return (
              <>
                <button disabled={i <= 0} onClick={() => goStep(STEPS[i - 1]!.id)}>
                  ← Back
                </button>
                <span className="small muted">
                  {i + 1} / {STEPS.length}
                </span>
                <button className="primary" disabled={i >= STEPS.length - 1} onClick={() => goStep(STEPS[i + 1]!.id)}>
                  {i < STEPS.length - 1 ? `Next: ${STEPS[i + 1]!.label} →` : 'Done'}
                </button>
              </>
            );
          })()}
        </div>
      )}
      {tab === 'data' && <DataPanel key={dataFocus ? 'build' : 'all'} result={loaded} buildRefs={buildDataRefs(playerLoadout)} focusBuild={dataFocus} />}
      <SiteFooter />
      </div>
      </div>
    </div>
    </StoreContext.Provider>
  );
}
