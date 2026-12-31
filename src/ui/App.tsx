/** Overgeared Hero backpack simulator — local web UI (SPEC §8). */
import { type ComponentProps, type CSSProperties, type ReactNode, Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { parse as parseYaml, stringify } from 'yaml';
import { findFirstFit, findNearestFit, footprintOf, isUsable, occupantsAt, placeFootprint } from '../engine/bag';
import { buildSynergyReport } from '../engine/effects/synergy';
import { type GameData, type Gear, type Item, loadGameData, loadProfile } from '../engine/loader';
import { enginePool } from './workers/pool';
import { applySetup, setupFromProfile, withHeroSkins, withPetStars } from '../engine/layoutSetup';
import { computeAccountStats } from '../engine/accountStats';
import { type Loadout, type LoadoutIssue, buildHeroIds, buildLoadout, buildValue, nextGearDef } from '../engine/loadout';
import type { EnemyBuild, GameMode, LayoutData, Profile } from '../engine/model';
import { gameModeOf, type SaveNote, accountToProfile, adoptLegacy, profileToAccount, readAccount, readBuild, writeAccount, writeBuild } from '../engine/saves';
import { aggregateStats } from '../engine/stats';
import { assetUrl, classIcon, copyIcon, petCostIcon, trashIcon } from './assets';
import { buildContentNames } from './state/buildContents';
import { bagImageBlob, copyImage, downloadBlob } from './bagImage';
import { availableSupplies, supplySummary, validateLoadout } from '../engine/validate';
import { type Snapshot, downloadText } from './api';
import { Dialog } from './components/Dialog';
import { type SaveStore, StoreContext, TEMP_BUILD, fileStore, lastBuild, readDraft, tempBuild, writeDraft } from './saves';
import { FitBagPreview } from './components/BagPreview';
import { type AccountImport, accountArchive, downloadBytes, looksLikeBuild, readAccountArchive } from './state/accountArchive';
import { unzipFiles } from './state/zip';
import { type CodeParts, decodeBuildCode, encodeBuildCode, mergeCodeParts } from '../engine/saves/buildCode';
import { PHONE, useMedia } from './useMedia';
import { TestStats, TestStatsChip, type StatTotals } from './components/TestStats';
import { BASE_SIZE, BIG_SIZE, BagGrid, MARGIN, rarityColor, setCellSize, spriteOf, useCellSize } from './components/BagGrid';
import { RemoveOverlay, useDragOff } from './components/DragOff';
import { TrashIcon } from './components/BuildPicker';
import { ANCHORS, MESSAGE_PLACES, ITEM_CLICKS, type ItemClick, otherClicks, COMPACT_FIT, COMPACT_MAX, COMPACT_MIN, DEFAULT_SETTINGS, DEFAULT_WARN_COLORS, luminance, DEFAULT_THEME_COLORS, DEFAULT_LINK_COLOR, FONT_AREAS, FONT_MAX, FONT_MIN, type FontScale, RARITY_LOOKS, type RarityLook, type Settings, getSettings, setSettings, useSettings } from './settings';
import { FIXED_SHORTCUTS, KEY_ACTIONS, comboOf, conflicts, keysFor, matches, rebindKeys, showCombo, typing } from './keybinds';
import { type DragItem, DragLayer, beginDrag, dragJustEnded, useDragLook, useDropTarget } from './drag';
import { type Landing, dropInBag, dropInBin, firstSpot, gearLanding, groupLanding, keyOnGroup, keyOnSelected, landing, lookOf, missingGear, stashedIds, turnedCells } from './state/bagEdit';
import { ColumnDrag } from './components/ColumnDrag';
import { Bin, Storage, type StoredView, storedView } from './components/Storage';
import { enhancerOf, toggleEnhancedCell } from '../engine/enhanced';
import { bagSizesFor, reclassMask, sizeOf } from './state/bagSizes';
import { type ArtifactInfo, type ItemLook, ItemDrawer } from './components/ItemDrawer';
import { artifactMainStat, artifactStars, artifactStarsOf } from '../engine/artifacts';
import type { Artifact } from '../engine/model';
import { battleStartStats } from '../engine/combat/battle';
import { parseAbbrev } from '../engine/numbers';
import { solidLayout, syncSpawnPlacements, wantedSpawns, withoutPets, withoutSpawnPlacements, withPetSpawns, withTestStats } from '../engine/combat/setup';
import { resolveEnemy } from '../engine/combat/montecarlo';
import { BattleTab } from './components/BattleTab';
import { playerEnemy } from './components/BattlePanel';
import { MODES, ModeAndPage, type NavSection, type Page, Sidebar, SideRail, type SideTools } from './components/Sidebar';
import type { Section } from './components/BattleTab';
import { DataPanel } from './components/DataPanel';
import { EnemyItemEditor } from './components/EnemyItemEditor';
import { MonsterMaker } from './components/MonsterMaker';
import { monsterCodeFromHash } from '../engine/saves/monsterCode';
import { CostToggle, ItemBrowser, ViewToggle } from './components/ItemBrowser';
import { type EditTarget, ItemEditor } from './components/ItemEditor';
import { BuildPicker } from './components/BuildPicker';
import { ArrangeLayer } from './components/ArrangeLayer';
import { type BoxId, placeBoxes, usualPlaces } from './arrange';
import { Panel, useFolded, showBox } from './components/Panel';
import { maxedProfile, unmaxProfile } from './state/maxAll';
import { ColorEditor } from './colorEdit';
import { type BoxView, useBoxView } from './components/SlotTiles';
import { BuildStats, GearEditor, HeroEditor, HeroInfo, LinksEditor, PetsEditor, SkinsEditor, petCost, petPoints } from './components/SetupEditors';
import { OptimizePanel } from './components/OptimizePanel';
import { PuzzlePage } from './components/PuzzlePage';
import { puzzleSeedFromHash } from '../engine/placement/code';
import { ProfileEditor } from './components/ProfileEditor';
import { type IssueAction, IssuesPanel, ItemStats } from './components/StatsPanel';
import { type FixContext, fixAll, fixesFor, placeOfIssue } from './state/issueFixes';
import { itemLook, itemWorth } from './state/worth';
import { buildDataRefs, buildFlags } from './state/dataFlags';
import { LandingPage, guideDone } from './components/Landing';
import { SiteFooter } from './components/SiteFooter';
import { useLeaving } from './leaving';
import { copyText } from './components/CodeDialogs';
import { applySettings, readSettingsCode, settingsCode } from './settingsCode';
import { APP_TOUR, Tour } from './components/Tour';
import {
  type KeyAction,
  type UiLayout,
  addPlacement,
  addStored,
  fromStorage,
  moveBy,
  reachShift,
  removePlacement,
  removeStored,
  rotateCw,
  toStorage,
  updatePlacement,
  updateStored,
  importedBag,
  equipFromScreenshot,
  petsFromScreenshot,
  withIds,
} from './state/layoutOps';
import { ScreenshotImport } from './components/ScreenshotImport';
import { pictureIn } from './screenshotImport';
import { NumInput } from './components/NumInput';
import { type FloatBox, floatBox, floatBoxBeside, sameBox } from './itemFloat';

type Tab = Page;
/** Sidebar entries that aren't a game mode (Profile, Puzzle, Developer). */
const isOwnPage = (s: NavSection): s is 'profile' | 'puzzle' | 'dev' => s === 'profile' || s === 'puzzle' || s === 'dev';
/** Modes where a build can play two heroes. */
const DUAL_SECTIONS: string[] = ['endless', 'double_up', 'testing'];
/** How long the pointer rests on a row of the item list before its details show (tester, 2026-12-14: less in the way). */
const LIST_PEEK_MS = 350;
/** The Text size sliders' names (user, 2026-12-12). */
const ITEM_CLICK_LABEL: Record<ItemClick, string> = { place: 'Into the bag', hold: 'On the cursor', none: 'Show only' };
const FONT_LABEL: Record<keyof FontScale, string> = { app: 'Everything', sidebar: 'Sidebar', item: 'Item details', battle: 'Battle page' };

const SECTION_KEY = 'og-sim/section';
type InlineEnemy = Exclude<NonNullable<NonNullable<LayoutData['battle']>['enemy']>, string>;

export const DEFAULT_PROFILE: Profile = {
  basic_stats: { hp: '1M', atk: '100K', initial_block: 0 },
  detailed_stats: {},
  heroes: [],
  active_hero: null,
  gear: { weapon: null, shield: null, rings: [], gloves: [] },
  pets: [],
  owned_pets: [],
  artifacts: [],
  relics: [],
  aura: null,
  auras: [],
  skins: [],
  equipped_skins: [],
  skin_quests_done: [],
};

/** The menu over the page slides out before it goes; the sidebar beside the page makes room at once. */
function useMenuLeaving(shown: boolean, overPage: boolean): [boolean, boolean] {
  const [there, leaving] = useLeaving(shown);
  return overPage ? [!!there, leaving] : [shown, false];
}

const FULL_MASK = () => new Array(48).fill(1) as number[];

/** Phones (user, 2026-10-20): one section at a time, in this order, with Back / Next. */
/** How long a plain message stays. */
const MESSAGE_MS = 7000;
/** How long "No room" stays (owner, 2026-12-30: "dismiss the no room warning after like 5s"). */
const BRIEF_MS = 5000;

const STEPS = [
  { id: 'profile', label: 'Profile', tab: 'profile' },
  { id: 'hero', label: 'Hero & blessings', tab: 'bag' },
  { id: 'gear', label: 'Gear', tab: 'bag' },
  { id: 'pets', label: 'Pets', tab: 'bag' },
  { id: 'skins', label: 'Skins', tab: 'bag' },
  { id: 'opponent', label: 'Opponent', tab: 'battle' },
  { id: 'items', label: 'Items & bag', tab: 'bag' },
  { id: 'fight', label: 'Fight', tab: 'battle' },
] as const;
type StepId = (typeof STEPS)[number]['id'];

type Raw = Record<string, unknown>;

/** The account-wide part of a profile, normalised: HP / ATK / Block, heroes with stars, links and blessings, owned pets and skins with stars, auras. */
const accountOf = (p: Profile): Profile => accountToProfile(profileToAccount(p));

export function App({ store: givenStore }: { store?: SaveStore } = {}) {
  const store = useMemo(() => givenStore ?? fileStore(), [givenStore]);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** A monster test link (#monster=…, posted by the Discord bot) opens the Monster builder with it. */
  const [monsterLink] = useState(() => (typeof window !== 'undefined' ? monsterCodeFromHash(window.location.hash) : null));
  /** Opened from a puzzle link (the bot's daily post): which puzzle. */
  const [puzzleLink] = useState(() => (typeof window !== 'undefined' ? puzzleSeedFromHash(window.location.hash) : null));
  const [tab, setTab] = useState<Tab>(monsterLink ? 'monster' : puzzleLink ? 'puzzle' : 'bag');
  useEffect(() => {
    // Read once: a reload shouldn't load the link over the changes made since.
    if (monsterLink || puzzleLink) window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }, [monsterLink, puzzleLink]);
  /** The sidebar's mode (or Profile / Developer) the page belongs to (user, 2026-12-12). Remembered in this browser. */
  const [section, setSectionState] = useState<NavSection>(() => {
    try {
      const v = localStorage.getItem(SECTION_KEY) as NavSection | null;
      return v && [...MODES.map((m) => m.id), 'profile', 'dev'].includes(v) ? v : 'chapter';
    } catch {
      return 'chapter';
    }
  });
  const setSection = (v: NavSection) => {
    setSectionState(v);
    try {
      localStorage.setItem(SECTION_KEY, v);
    } catch {
      /* a convenience only */
    }
  };
  /** Phones: the sidebar opens over the page from the ☰ button. */
  const [menuOpen, setMenuOpen] = useState(false);
  /** The last game mode chosen, for pages opened without the sidebar (the tour, the Fight button …). */
  const lastMode = useRef<Section>(!isOwnPage(section) ? section : 'chapter');
  if (!isOwnPage(section)) lastMode.current = section;
  // Pages opened some other way (the guide, the tour, Fight) still show where they are in the sidebar.
  useEffect(() => {
    const want: NavSection = tab === 'profile' || tab === 'puzzle' ? tab : tab === 'editor' || tab === 'data' || tab === 'monster' ? 'dev' : isOwnPage(section) ? lastMode.current : section;
    if (want !== section) setSectionState(want);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);
  /** The account: heroes I own with stars and links, auras. Saved automatically. */
  const [account, setAccount] = useState<Profile | null>(null);
  /** The version-1 profile the account came from (older builds are completed from it). */
  const [migratedFromV1, setMigratedFromV1] = useState<Raw | null>(null);
  const v1Ref = useRef<Raw | null>(null);
  v1Ref.current = migratedFromV1;
  /** The account as of now, for loading builds (an older build's own stars and blessings move into it). */
  const accountRef = useRef<Profile | null>(null);
  accountRef.current = account ?? accountRef.current;
  /** The account text last saved (or loaded), so only real changes are written. */
  const savedAccount = useRef<string | null>(null);
  const [builds, setBuilds] = useState<string[]>([]);
  /** The game mode each saved build was made for (builds without one aren't in it). */
  const [buildModes, setBuildModes] = useState<Record<string, GameMode>>({});
  /** What loading or importing a file had to change or drop. */
  const [notice, setNotice] = useState<{ title: string; notes: SaveNote[] } | null>(null);
  const [importing, setImporting] = useState<(AccountImport & { file: string; replaceAccount: boolean }) | null>(null);
  const [layout, setLayout] = useState<UiLayout>({ placements: [] });
  const [layoutName, setLayoutName] = useState('');
  const [layoutDirty, setLayoutDirty] = useState(false);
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
  /** Clear all: asking first, right at the button (tester, 2026-12-14). */
  const clearButton = useRef<HTMLButtonElement>(null);
  const [askClear, setAskClear] = useState(false);
  const [clearStorage, setClearStorage] = useState(false);
  /** Stats typed over to try things out (the Items box's Stats tab): never saved, in every fight until reverted. */
  const [testStats, setTestStats] = useState<StatTotals>({});
  /** The screenshot import window: open (false = closed), with a picture already pasted or not. */
  const [shotImport, setShotImport] = useState<{ blob: Blob | null } | false>(false);
  /** Gear the screenshot import put in the Gear box whose rarity the picture can't tell: flagged until changed or confirmed. */
  const [unsureRarity, setUnsureRarity] = useState<ReadonlySet<string>>(new Set());
  /** The Fight button was pressed: the Battle tab runs as soon as it can (0 = nothing asked). */
  const [runRequest, setRunRequest] = useState(0);
  /** The item whose side panel is open: only set by clicking it. */
  /** The item pinned in the Item box (an instance id, or item:<id> for a list row), to compare with what's hovered. */
  const [pinned, setPinned] = useState<string | null>(null);
  /** What the pointer is over for the Item box: a bag or storage item's id, or item:<id> for a row of the item list. */
  const [peek, setPeekNow] = useState<string | null>(null);
  const peekTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // Leaving an item waits a moment, so moving between two items doesn't flash the selected one in between.
  // Settings › Item details "on click" (tester, 2026-12-14): hovering shows nothing.
  const setPeek = (k: string | null) => {
    clearTimeout(peekTimer.current);
    if (k && getSettings().itemDetails === 'click') return;
    if (k && k === quietHover.current) return;
    if (k !== quietHover.current) quietHover.current = null;
    if (k) {
      setPeekNow(k);
    } else peekTimer.current = setTimeout(() => setPeekNow(null), getSettings().peekLingerMs);
  };
  /**
   * Hovering a row of the item list: after a short wait, so sweeping over the list doesn't flash details. On wide
   * screens the Item box opens over the left side, so it never covers the list or the bag (user, 2026-12-14).
   */
  const peekList = (k: string | null) => {
    clearTimeout(peekTimer.current);
    if (k !== quietRow.current) quietRow.current = null;
    if (k && k === quietRow.current) return;
    if (!k || getSettings().itemDetails === 'click') return setPeek(null);
    peekTimer.current = setTimeout(() => setPeekNow(k), peek ? 120 : LIST_PEEK_MS);
  };
  /**
   * An item just put in (from the list, dragged in, a gear pick): it's selected, so arrows and Delete act on it, but
   * the Item box doesn't open for it (user, 2026-12-14: "dont show item details when im just tryna place an item").
   * Clicking it in the bag, or hovering it again after the pointer has left it, shows its details as usual.
   */
  const [quiet, setQuiet] = useState<string | null>(null);
  const quietHover = useRef<string | null>(null);
  /** The list row just clicked to put its item in: its details stay away until the pointer moves to another row. */
  const quietRow = useRef<string | null>(null);
  const selectPlaced = (id: string, underPointer = false) => {
    setSelected(id);
    // Phones: there's no hover to show them later, so its details open right away (Discord suggestion, 2026-12-28).
    setQuiet(mobile ? null : id);
    // Dropped: the pointer is on it, so the hover that follows the drop doesn't open it either.
    quietHover.current = underPointer ? id : null;
  };
  /** Wide screens: where the floating Item box goes, over the sidebar and the left column, up to the bag's edge. */
  const floatEl = useRef<HTMLDivElement | null>(null);
  const [floatAt, setFloatAt] = useState<FloatBox | null>(null);
  const placeFloat = useCallback(() => {
    const main = floatEl.current?.closest('.main');
    const setup = main?.querySelector('.build-setup');
    const bag = main?.querySelector('.build-bag');
    if (!setup || !bag) return;
    const side = main!.closest('.shell')?.querySelector(':scope > .sidebar');
    const items = main!.querySelector('.build-items');
    const next = main!.classList.contains('arranged') && items
      ? floatBoxBeside(side?.getBoundingClientRect() ?? null, main!.getBoundingClientRect(), [bag.getBoundingClientRect(), items.getBoundingClientRect()], window.innerHeight)
      : floatBox(side?.getBoundingClientRect() ?? null, setup.getBoundingClientRect(), bag.getBoundingClientRect(), window.innerHeight);
    setFloatAt((p) => (sameBox(p, next) ? p : next));
  }, []);
  // Measured when the box opens, and again when the window changes size.
  const floatRef = useCallback(
    (el: HTMLDivElement | null) => {
      floatEl.current = el;
      if (el) placeFloat();
    },
    [placeFloat],
  );
  useEffect(() => {
    window.addEventListener('resize', placeFloat);
    return () => window.removeEventListener('resize', placeFloat);
  }, [placeFloat]);
  /** An item clicked in the list with "details only" (Settings › Item list): shown until a click elsewhere. */
  const [shownPick, setShownPick] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [maskEdit, setMaskEdit] = useState(false);
  const [enhanceEdit, setEnhanceEdit] = useState(false);
  const [editTarget, setEditTarget] = useState<EditTarget | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean; brief?: boolean; action?: { label: string; run: () => void } } | null>(null);
  // A plain message and a brief warning go away by themselves; an error or one with a button stays until it's closed.
  const [shownMessage, messageLeaving] = useLeaving(message);
  useEffect(() => {
    if (!message || (message.error && !message.brief) || message.action) return;
    const t = setTimeout(() => setMessage(null), message.brief ? BRIEF_MS : MESSAGE_MS);
    return () => clearTimeout(t);
  }, [message]);
  /** Whose build the Build and Profile tabs edit: mine, or the typed-in enemy's (when it has a build). */
  const [side, setSide] = useState<'me' | 'enemy'>('me');
  /** Item editor tab: the game's data, or monster items for enemies. */
  const [editorMode, setEditorMode] = useState<'game' | 'enemy'>('game');
  /** The Data tab opened from the Build tab's note: only what this build uses. */
  const [dataFocus, setDataFocus] = useState(false);
  const [showGuide, setShowGuide] = useState(() => !guideDone.get());
  const closeLanding = () => {
    guideDone.set(true);
    setShowGuide(false);
  };
  /** The tutorial: asking whether to start it, then running. */
  const [askTour, setAskTour] = useState(false);
  const [touring, setTouring] = useState(false);
  // Compact view of the Gear, Pets and Skins boxes (tester's idea, user 2026-12-13).
  const [gearView, , gearToggle] = useBoxView('gear');
  // Pets, Skins and Skill links are only ever picked (user, 2026-12-13: they never need a list view): slots only.
  const petsView = 'compact' as BoxView;
  const skinsView = 'compact' as BoxView;
  const linksView = 'compact' as BoxView;
  const settings = useSettings();
  const [showSettings, setShowSettings] = useState(false);
  const mobile = useMedia(PHONE);
  // Small windows (a page zoomed in): the sidebar is the thin strip, and ☰ opens it over the page.
  const small = useMedia('(max-width: 1100px)') && !mobile;
  // Three columns on the Build page (styles.css: wider than 1480px).
  const wideBuild = useMedia('(min-width: 1481px)');
  // The Build page's boxes where the player put them (arrange.ts): each gets its place in px, so the page always fits.
  const [arranging, setArranging] = useState(false);
  const arranged = wideBuild && !mobile && tab === 'bag' ? settings.arrangement : null;
  const buildPage = useRef<HTMLDivElement>(null);
  const watched = useRef<{ el: HTMLDivElement; stop: () => void } | null>(null);
  const [pageRoom, setPageRoom] = useState<{ w: number; h: number } | null>(null);
  const foldedIds = useFolded(FOLDABLE);
  const foldedBoxes = useMemo(() => new Set(foldedIds.split(',').map((x) => x.replace('battle.', ''))), [foldedIds]);
  // Looked at after every render: after a reload the page only appears once the data is loaded, and must be measured then.
  useLayoutEffect(() => {
    const el = arranged ? buildPage.current : null;
    if ((watched.current?.el ?? null) === el) return;
    watched.current?.stop();
    watched.current = null;
    if (!el) return;
    const read = () => setPageRoom((p) => (p && p.w === el.clientWidth && p.h === el.clientHeight ? p : { w: el.clientWidth, h: el.clientHeight }));
    read();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read);
    ro?.observe(el);
    watched.current = { el, stop: () => ro?.disconnect() };
  });
  useEffect(
    () => () => {
      watched.current?.stop();
      watched.current = null;
    },
    [],
  );
  const places = useMemo(() => (arranged && pageRoom ? placeBoxes(arranged, pageRoom.w, pageRoom.h, foldedBoxes).boxes : null), [arranged, pageRoom, foldedBoxes]);
  // Escape and going to another page end the arranging.
  useEffect(() => {
    if (!arranging) return;
    if (!arranged) return setArranging(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setArranging(false);
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [arranging, !!arranged]);
  /** Too narrow for its usual title and pictures. */
  const slimBox = (id: BoxId) => ((places?.[id]?.w ?? Infinity) < 180 ? ' slim-box' : '');
  /** Where a box goes, when they're arranged. */
  const placeOf = (id: BoxId): CSSProperties | undefined => {
    const b = places?.[id];
    return b ? { left: b.x, top: b.y, width: b.w, height: b.h } : undefined;
  };
  /** The first time, the boxes start where they are on this screen. */
  const startArranging = () => {
    if (!settings.arrangement) {
      const page = buildPage.current;
      const sel: Record<BoxId, string> = { build: '.build-strip', hero: '.setup-hero', pets: '.setup-pets', skins: '.setup-skins', links: '.setup-links', gear: '.setup-gear', bag: '.build-bag', items: '.build-items', details: '.none' };
      const rect = (id: BoxId) => page?.querySelector<HTMLElement>(sel[id])?.getBoundingClientRect();
      const [skins, links] = [rect('skins'), rect('links')];
      setSettings({
        arrangement: usualPlaces({
          gearList: gearView === 'list',
          sideBySide: !!skins && !!links && links.left > skins.left + 20,
          size: (id) => {
            const b = rect(id);
            return b ? { w: b.width, h: b.height } : null;
          },
        }),
      });
    }
    setArranging(true);
  };
  const [step, setStep] = useState<StepId>('profile');
  /** On a phone, only the current step's sections show. */
  const showIf = (ids: StepId[]) => (!mobile || ids.includes(step) ? undefined : { display: 'none' as const });
  // The step belongs to the open page: a window that turned into a phone's showed an empty Profile step (2026-12-25).
  useEffect(() => {
    const inTab = STEPS.filter((x) => x.tab === tab);
    if (mobile && inTab.length && !inTab.some((x) => x.id === step)) setStep(inTab[0]!.id);
  }, [mobile, tab, step]);
  const goStep = (id: StepId) => {
    setStep(id);
    setTab(STEPS.find((x) => x.id === id)!.tab as Tab);
    document.documentElement.scrollTop = 0;
  };
  const openProfile = () => goStep('profile');
  /** The account as the tour started: if the profile was filled in during it, the end offers a backup. */
  const tourStartAccount = useRef<string | null>(null);
  const [askBackup, setAskBackup] = useState(false);
  /** Export account asks first: it downloads a .zip (user, 2026-12-12). */
  const [askExport, setAskExport] = useState(false);
  /** Opening a build from the Battle tab while the open one has unsaved changes: asks first. */
  const [askOpen, setAskOpen] = useState<{ name: string | null } | null>(null);
  /** The build list shows each build's bag (remembered in this browser). */
  const [previewOn, setPreviewOn] = useState(() => {
    try {
      return localStorage.getItem('og-sim/preview-bags') === '1';
    } catch {
      return false;
    }
  });
  /** Saved builds' files, read when the list opens with previews on. */
  const [previewTexts, setPreviewTexts] = useState<Record<string, string>>({});
  /** The names of what's in each saved build, for the build list's search. */
  const [buildContents, setBuildContents] = useState<Record<string, string[]>>({});

  const togglePreview = () => {
    const next = !previewOn;
    setPreviewOn(next);
    try {
      localStorage.setItem('og-sim/preview-bags', next ? '1' : '0');
    } catch {
      /* a convenience only */
    }
  };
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
  /** "Copied!" under Bag → screenshot: a counter so each copy restarts the fade; null once it's gone. */
  const [copied, setCopied] = useState<number | null>(null);
  useEffect(() => {
    if (copied === null) return;
    const t = setTimeout(() => setCopied(null), 5000);
    return () => clearTimeout(t);
  }, [copied]);
  const say = (text: string, error: boolean | 'brief' = false, action?: { label: string; run: () => void }) => setMessage({ text, error: !!error, brief: error === 'brief', ...(action ? { action } : {}) });
  /** Show what loading a file had to change; info-only notes are shown too (they explain an upgrade). */
  const showNotes = (title: string, notes: SaveNote[]) => setNotice(notes.length ? { title, notes } : null);

  // ---------------------------------------------------------------- loading
  const loaded = useMemo(() => (snap ? loadGameData(snap.data) : null), [snap]);
  // The worker pool (Monte Carlo, optimizer, screenshot import) gets the same data files, item editor edits included.
  useEffect(() => {
    if (snap) enginePool().setData(snap.data);
  }, [snap]);
  const data: GameData | null = loaded?.data ?? null;
  const dataRef = useRef<GameData | null>(null);
  dataRef.current = data;

  /**
   * A build read from a file, with what an older file saved per build (blessings, pet and skin stars, HP / ATK /
   * Block) moved into the account where it has none yet (notes say what moved, and what differed).
   */
  const adopt = useCallback((layout: LayoutData, what: string): { layout: LayoutData; notes: SaveNote[] } => {
    const acc = accountRef.current;
    if (!acc) return { layout, notes: [] };
    const d = dataRef.current;
    const a = adoptLegacy(
      acc,
      layout,
      what,
      (kind, id) => (kind === 'hero' ? d?.heroes.get(id)?.name : kind === 'pet' ? d?.pets.get(id)?.name : d?.skins.get(id)?.name) ?? id,
      (id) => d?.blessings.get(id)?.name ?? id,
    );
    if (a.changed) {
      accountRef.current = a.account;
      setAccount(a.account);
    }
    return { layout: a.layout, notes: a.notes };
  }, []);

  const refresh = useCallback(async () => {
    try {
      setSnap({ data: await store.readData(), profile: null, layouts: [] });
      setLoadError(null);
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, [store]);

  /** A saved build as the app uses it (any file version). */
  const loadBuild = useCallback(
    async (name: string) => {
      const r = readBuild(await store.readBuild(name), { v1Profile: v1Ref.current, data: dataRef.current }, `"${name}"`);
      return { layout: withIds(r.layout), notes: r.notes };
    },
    [store],
  );
  /** A saved build to edit: read, with its older per-build values moved into the account. */
  const loadMine = useCallback(
    async (name: string) => {
      const r = await loadBuild(name);
      const a = adopt(r.layout, `"${name}"`);
      return { layout: withIds(a.layout), notes: [...r.notes, ...a.notes] };
    },
    [loadBuild, adopt],
  );

  /** Open a saved build; its notes are shown (or added to `collect`, to show with others). */
  const openLayout = useCallback(
    async (name: string, collect?: SaveNote[]) => {
      try {
        const r = await loadMine(name);
        // Loading a build only changes MY build: the enemy (battle settings) already set up stays, so I can
        // pair any build of mine with any enemy. The first load (nothing set up yet) takes the file's battle too.
        setLayout((cur) => (cur.battle ? { ...r.layout, battle: cur.battle } : r.layout));
        setLayoutName(name);
        setLayoutDirty(false);
        lastBuild.set(name);
        setSelected(null);
        if (collect) collect.push(...r.notes);
        else showNotes(`Loaded "${name}"`, r.notes);
      } catch (e) {
        say(`Couldn't load "${name}": ${(e as Error).message}`, true);
      }
    },
    [loadMine],
  );

  /** Open the temp build (a scratch build that isn't in the list; empty if there's none yet). */
  const openTemp = useCallback((collect?: SaveNote[]) => {
    const t = tempBuild.read();
    const read = t ? readBuild(t.text, { v1Profile: v1Ref.current, data: dataRef.current }, 'The temp build') : null;
    const a = read ? adopt(read.layout, 'the temp build') : null;
    const r = read && a ? { layout: a.layout, notes: [...read.notes, ...a.notes] } : null;
    setLayout((cur) => {
      const base: UiLayout = r ? withIds(r.layout) : { placements: [], ...(cur.hero ? { hero: cur.hero } : {}), ...(cur.setup ? { setup: cur.setup } : {}) };
      return cur.battle ? { ...base, battle: cur.battle } : base;
    });
    setLayoutName('');
    setLayoutDirty(false);
    lastBuild.set(TEMP_BUILD);
    setSelected(null);
    setPinned(null);
    if (r && collect) collect.push(...r.notes);
    else if (r) showNotes('Opened the temp build', r.notes);
  }, [adopt]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // First load: the account, then my unsaved changes if I left any, else the last build I had open (or the example).
  const started = useRef(false);
  useEffect(() => {
    if (!snap || !data || started.current) return;
    started.current = true;
    void (async () => {
      const draft = readDraft();
      let acc = readAccount(null);
      try {
        acc = readAccount(await store.readAccount());
      } catch (e) {
        say(`Couldn't read ${store.where()}: ${(e as Error).message}`, true);
      }
      v1Ref.current = acc.migratedFromV1;
      accountRef.current = acc.profile;
      setMigratedFromV1(acc.migratedFromV1);
      savedAccount.current = writeAccount(acc.profile, acc.migratedFromV1);
      const names = await store.listBuilds().catch(() => [] as string[]);
      setBuilds(names);
      const notes = [...acc.notes];
      // Unsaved changes to a new build (before the temp build existed) become the temp build.
      if (draft && !draft.name) {
        if (!tempBuild.read()) tempBuild.write(draft.text);
        writeDraft(null);
        openTemp(notes);
      } else if (draft) {
        const r = readBuild(draft.text, { v1Profile: acc.migratedFromV1, data: dataRef.current }, 'Your unsaved changes');
        const a = adopt(r.layout, `your unsaved changes to "${draft.name}"`);
        notes.push(...r.notes, ...a.notes);
        setLayout(withIds(a.layout));
        setLayoutName(draft.name);
        setLayoutDirty(true);
        const when = draft.at ? new Date(draft.at).toLocaleString() : 'earlier';
        say(`Brought back your unsaved changes${draft.name ? ` to "${draft.name}"` : ''} (${when}).`, false, {
          label: 'Discard them',
          run: () => {
            writeDraft(null);
            if (draft.name && names.includes(draft.name)) void openLayout(draft.name);
            else openTemp();
            setMessage(null);
          },
        });
      } else {
        const last = lastBuild.get();
        const pick = last && names.includes(last) ? last : last !== TEMP_BUILD && names.includes('example') ? 'example' : null;
        // Its notes (what moved into the account) are shown with the account's.
        if (pick) await openLayout(pick, notes);
        else openTemp(notes);
      }
      showNotes('Your saved files were updated to the new format', notes);
      setAccount(accountRef.current ?? acc.profile);
    })();
  }, [snap, data, store, openLayout, openTemp, adopt]);

  // The account saves itself (it's the same for every build).
  const accountText = useMemo(() => (account ? writeAccount(account, migratedFromV1) : null), [account, migratedFromV1]);
  useEffect(() => {
    if (!accountText || savedAccount.current === null || accountText === savedAccount.current) return;
    const t = setTimeout(() => {
      store
        .writeAccount(accountText)
        .then(() => void (savedAccount.current = accountText))
        .catch((e: Error) => say(`Couldn't save the account to ${store.where()}: ${e.message}`, true));
    }, 400);
    return () => clearTimeout(t);
  }, [accountText, store]);

  // Unsaved build changes are kept in this browser, so closing the tab doesn't lose them.
  // The temp build is kept as it's edited.
  useEffect(() => {
    if (!account) return;
    if (!layoutName) {
      writeDraft(null);
      const t = setTimeout(() => tempBuild.write(writeBuild(layout)), 300);
      return () => clearTimeout(t);
    }
    if (!layoutDirty) return writeDraft(null);
    const t = setTimeout(() => writeDraft({ name: layoutName, text: writeBuild(layout), at: new Date().toISOString() }), 300);
    return () => clearTimeout(t);
  }, [account, layout, layoutDirty, layoutName]);
  /** Unsaved changes to a saved build (the temp build is never "unsaved": it's kept as it's edited). */
  const unsaved = layoutDirty && !!layoutName;

  // Closing or reloading the tab with unsaved build changes asks first (the browser's own "Leave site?" box).
  useEffect(() => {
    if (!unsaved) return;
    const ask = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [unsaved]);

  /** My profile as the engine uses it: the account with this build's setup put in. */
  const realProfile = useMemo(() => (account ? applySetup(account, layout.setup) : null), [account, layout.setup]);
  // Max everything (Profile page, user 2026-12-13): builds see every hero, pet and skin owned at max stars.
  const maxAll = settings.maxEverything && !!data;
  const profile = useMemo(() => (realProfile && maxAll ? maxedProfile(data!, realProfile) : realProfile), [realProfile, maxAll, data]);

  // ---------------------------------------------------------------- derived
  // The enemy's build (when the typed-in enemy has one) is edited with the same Build / Profile tabs.
  const inlineEnemy: InlineEnemy | null = typeof layout.battle?.enemy === 'object' ? layout.battle.enemy : null;
  const enemyBuild = inlineEnemy?.build ?? null;
  const editingEnemy = side === 'enemy' && !!enemyBuild;
  const bagLayout: UiLayout = useMemo(
    () => (editingEnemy && enemyBuild ? withIds({ placements: enemyBuild.placements, bag: enemyBuild.bag, enhanced_cells: enemyBuild.enhanced_cells, storage: enemyBuild.storage }) : layout),
    [editingEnemy, enemyBuild, layout],
  );
  const bagProfile: Profile | null = editingEnemy && enemyBuild ? enemyBuild.profile : profile;
  /** Two heroes only play in Endless Tower, Double Up and Testing (user, 2026-12-12); elsewhere a saved second hero is kept but sits out. */
  const modeSection = isOwnPage(section) ? lastMode.current : section;
  const dualAllowed = DUAL_SECTIONS.includes(modeSection);
  const modeLayout = useMemo(() => (dualAllowed || !layout.partner_hero ? layout : { ...layout, partner_hero: undefined }), [layout, dualAllowed]);
  const ownLoadout = useMemo(() => (data && profile ? buildLoadout(data, profile, modeLayout) : null), [data, profile, modeLayout]);
  const playerLoadout = useMemo(() => (ownLoadout ? withTestStats(ownLoadout, testStats) : null), [ownLoadout, testStats]);
  // Raids have no pets (owner, 2026-12-25): the pages show the build without them; the build itself keeps its pets for the other modes.
  const noPets = modeSection === 'raid' && !editingEnemy && data?.config?.modes.raid?.pets === false;
  const loadout = useMemo(
    () => (editingEnemy ? (data && bagProfile ? buildLoadout(data, bagProfile, bagLayout) : null) : playerLoadout && noPets ? withoutPets(playerLoadout) : playerLoadout),
    [editingEnemy, data, bagProfile, bagLayout, playerLoadout, noPets],
  );
  // Pet and skin spawns are real items in my bag while the pet / skin is on, so they can be moved (user, 2026-11-06).
  // Not an edit of mine: no undo step, and the build isn't marked unsaved.
  useEffect(() => {
    if (!playerLoadout) return;
    // Hidden (user, 2026-12-14): out of the bag; the battle puts them in the first free spots.
    const next = settings.hideSpawns ? withoutSpawnPlacements(playerLoadout.data, playerLoadout.layoutData) : syncSpawnPlacements(playerLoadout);
    if (next) setLayout((l) => (l === layout ? withIds({ ...l, placements: next.placements, storage: next.storage }) : l));
  }, [playerLoadout, settings.hideSpawns]); // eslint-disable-line react-hooks/exhaustive-deps
  // Whether any pet or skin on this build puts items in the bag (the Pet spawns switch only shows then).
  const hasSpawns = useMemo(() => (playerLoadout ? wantedSpawns(noPets ? withoutPets(playerLoadout) : playerLoadout).size > 0 : false), [playerLoadout, noPets]);
  // The chapter's wave counts on the Chapters pages only: the saved battle can still be another mode's until its Battle page opens.
  const chapter = layout.battle?.chapter;
  const roundBattle = useMemo(() => (modeSection === 'chapter' && !editingEnemy ? { mode: 'stage', seed: 1, runs: 1, chapter } : null), [modeSection, editingEnemy, chapter]);
  const issues = useMemo(() => (loadout ? validateLoadout(loadout, roundBattle) : []), [loadout, roundBattle]);
  // Where pets' (and skins') spawned items land at the start of battle, to show over the bag.
  const spawned = useMemo(() => {
    if (!loadout) return [];
    try {
      const r = withPetSpawns(loadout);
      return [...r.loadout.layout.items.entries()]
        .filter(([id]) => id.startsWith('spawn:'))
        .map(([id, it]) => ({ id, name: String(it.def.name ?? ''), cells: it.cells, sprite: spriteOf(it.def as Parameters<typeof spriteOf>[0], it.placement.rotation), color: rarityColor('rarity' in it.def ? (it.def.rarity as string) : null) }));
    } catch {
      return [];
    }
  }, [loadout]);
  const value = useMemo(() => (loadout ? buildValue(loadout) : null), [loadout]);
  const stats = useMemo(() => (loadout ? aggregateStats(loadout) : null), [loadout]);
  const synergy = useMemo(() => (loadout ? buildSynergyReport(loadout) : new Map()), [loadout]);
  // Battle-start numbers for the side panel (against the layout's enemy, or a dummy).
  const startStats = useMemo(() => {
    if (!loadout || !data || editingEnemy) return null;
    try {
      return battleStartStats(loadout, resolveEnemy(data, layout.battle?.enemy));
    } catch {
      return null;
    }
  }, [loadout, data, editingEnemy, layout.battle?.enemy]);
  const supplyIds = useMemo(() => new Set(loadout ? availableSupplies(loadout).map((s) => s.item.id) : []), [loadout]);
  // Held items of the Build tab's bag and lists look like this under the pointer.
  useDragLook('build', (d) => (loadout ? lookOf(loadout, d) : null));
  // Dropped in another box of the page (or in the gap nearest to one): the item is removed (user, 2026-10-20).
  // Inside the Bag box (or nearest to it), off the bag and the storage: it goes back.
  const bagBoxRef = useRef<HTMLDivElement>(null);
  useDropTarget(bagBoxRef, { accepts: (d) => d.kind !== 'item' && d.scope === 'build', drop: () => {} });
  useDragOff('build', (d) => onTrashRef.current(d));
  const onTrashRef = useRef<(d: DragItem) => void>(() => {});
  /** An item on its own (in the storage box, or a row of the item list): its numbers without neighbours, cached per item and turn. */
  const statProfile = !editingEnemy && playerLoadout !== ownLoadout ? playerLoadout!.profile : bagProfile;
  const aloneCache = useMemo(() => new Map<string, { loadout: Loadout; stats: ReturnType<typeof aggregateStats>; synergy: ReturnType<typeof buildSynergyReport> }>(), [data, statProfile]);
  const alone = (item: string, rotation: 0 | 90 | 180 | 270, supply: boolean) => {
    const key = `${item}|${rotation}|${supply}`;
    let a = aloneCache.get(key);
    if (!a && data && statProfile) {
      const lo = buildLoadout(data, statProfile, { placements: [{ id: 'preview', item, x: 0, y: 0, rotation, supply }] });
      a = { loadout: lo, stats: aggregateStats(lo), synergy: buildSynergyReport(lo) };
      aloneCache.set(key, a);
    }
    return a;
  };
  /** A weapon's artifact for the Item box (user, 2026-12-12): stars from Profile, main stat, the 0★ and 4★ lines. */
  const artifactOf = (lo: Loadout, key: string): ArtifactInfo | undefined => {
    const def = lo.layout.items.get(key)?.def as { id: string; artifact?: Artifact } | undefined;
    const art = def?.artifact;
    if (!art || !bagProfile) return undefined;
    const cfg = lo.data.config!;
    const own = artifactStarsOf(bagProfile, def.id);
    const stars = own === null ? null : artifactStars(cfg, own);
    return { name: art.name, icon: art.icon, stars, maxStars: cfg.gear.artifact.max_stars, mainStat: art.main_stat.text, mainPct: artifactMainStat(cfg, art, stars ?? 0).amount, abilities: art.ability_text };
  };
  /** What the Item box shows for a key: a bag item with its neighbours, a stored item or a list row on its own. */
  const detailsOf = (key: string | null): ComponentProps<typeof ItemDrawer> | null => {
    if (!key || !loadout) return null;
    const stored = bagLayout.storage?.find((x) => x.id === key);
    const item = key.startsWith('item:') ? key.slice(5) : stored?.item;
    if (item) {
      const a = alone(item, stored?.rotation ?? 0, !!stored?.supply);
      const st = a?.stats.items.get('preview');
      if (!a || !st) return null;
      return {
        s: st,
        syn: a.synergy.get('preview'),
        start: undefined,
        names: (id) => a.stats.items.get(id)?.name ?? id,
        image: (a.loadout.layout.items.get('preview')?.def as { image?: string } | undefined)?.image,
        worth: itemWorth(a.loadout, 'preview'),
        look: itemLook(a.loadout, 'preview'),
        artifact: artifactOf(a.loadout, 'preview'),
        items: loadout.data.items,
        note: stored ? 'In the storage: its numbers on its own, without neighbours in the bag.' : 'Not in the bag: its numbers on its own.',
      };
    }
    const st = stats?.items.get(key);
    if (!st) return null;
    return {
      s: st,
      syn: synergy.get(key),
      start: startStats?.get(key),
      names: (id) => stats!.items.get(id)?.name ?? id,
      image: (loadout.layout.items.get(key)?.def as { image?: string } | undefined)?.image,
      worth: itemWorth(loadout, key),
      look: itemLook(loadout, key),
      artifact: artifactOf(loadout, key),
      items: loadout.data.items,
    };
  };
  const profileIssues = useMemo(
    () => (data && bagProfile ? loadProfile({ path: 'profile', text: stringify(bagProfile) }, data).issues : []),
    [data, bagProfile],
  );

  const defOf = (id: string): Item | Gear | undefined => data?.items.get(id) ?? data?.gear.get(id);

  // ---------------------------------------------------------------- layout edits
  /** Earlier versions of the open build, newest last, for Ctrl+Z (user, 2026-10-22). Battle settings aren't kept. */
  const history = useRef<UiLayout[]>([]);
  useEffect(() => void (history.current = []), [layoutName]);
  useEffect(() => setUnsureRarity(new Set()), [layoutName, editingEnemy]);
  /** markDirty false: not an edit of the build (opening a mode's Battle page switches its battle to that mode). */
  const editLayout = (fn: (l: UiLayout) => UiLayout, record = true, markDirty = true) => {
    // A warning about the bag as it was is out of date once it changes (user, 2026-10-22).
    setMessage((m) => (m?.error ? null : m));
    setLayout((l) => {
      const next = fn(l);
      if (record && next !== l && history.current.at(-1) !== l) {
        history.current.push(l);
        if (history.current.length > 100) history.current.shift();
      }
      return next;
    });
    if (markDirty) setLayoutDirty(true);
  };
  /** Back to the build as it was before the last change. */
  const undo = () => {
    const prev = history.current.pop();
    if (!prev) return say('Nothing to undo.');
    setLayout(prev);
    setLayoutDirty(true);
    setSelected(null);
    setPinned(null);
  };

  /** Edit the bag being shown: mine, or the enemy build's. */
  const editBag = (fn: (l: UiLayout) => UiLayout) => {
    if (!editingEnemy) return editLayout(fn);
    editLayout((l) => {
      const en = l.battle?.enemy;
      if (!en || typeof en !== 'object' || !en.build) return l;
      const b = en.build;
      const next = fn(withIds({ placements: b.placements, bag: b.bag, enhanced_cells: b.enhanced_cells, storage: b.storage }));
      const build: EnemyBuild = { ...b, placements: next.placements, bag: next.bag, enhanced_cells: next.enhanced_cells, storage: next.storage };
      return { ...l, battle: { ...l.battle!, enemy: { ...en, build } } };
    });
  };
  const setEnemyBuild = (fn: (b: EnemyBuild) => EnemyBuild) =>
    editLayout((l) => {
      const en = l.battle?.enemy;
      if (!en || typeof en !== 'object' || !en.build) return l;
      return { ...l, battle: { ...l.battle!, enemy: { ...en, build: fn(en.build) } } };
    });
  /**
   * An edit to my profile in the Build tab: the account-wide part (stars, blessings, HP / ATK / Block) goes to
   * the account (saved automatically), the rest (hero, gear, which pets and skins) to this build.
   */
  const editMyProfile = (edited: Profile) => {
    // Edits made on the maxed profile keep your own stars.
    const p = maxAll && realProfile ? unmaxProfile(data!, realProfile, edited) : edited;
    const acc = accountOf(withHeroSkins(withPetStars(p)));
    setAccount((cur) => (cur && writeAccount(cur, null) === writeAccount(acc, null) ? cur : acc));
    const heroId = p.active_hero ?? layout.hero ?? null;
    const setup = setupFromProfile(p, heroId);
    // A hero I don't own keeps whatever the build saved for it.
    if (heroId && !setup.hero) setup.hero = layout.setup?.hero?.id === heroId ? layout.setup.hero : { id: heroId, stars: 0, links: [], skin: null };
    const next: UiLayout = { ...layout, ...(heroId ? { hero: heroId } : {}), setup };
    if (writeBuild(next) !== writeBuild(layout)) editLayout((l) => ({ ...l, ...(heroId ? { hero: heroId } : {}), setup }));
  };
  const setBagProfile = (p: Profile) => {
    if (editingEnemy) setEnemyBuild((b) => ({ ...b, profile: p }));
    else editMyProfile(p);
  };
  /** Pick this build's hero: its blessings start empty unless the build already had them for that hero. */
  const setBuildHero = (heroId: string | null) =>
    editLayout((l) => {
      const keep = l.setup?.hero?.id === heroId ? l.setup.hero : heroId ? { id: heroId, stars: 0, links: [], skin: null } : undefined;
      const { hero: _old, ...rest } = l.setup ?? {};
      // The second hero of a double-up build can't also be the main hero.
      const second = l.partner_hero && l.partner_hero !== heroId ? l.partner_hero : undefined;
      // Nor one of the same class (user, 2026-12-29).
      const partner = second && heroId && data && !data.config?.dual_hero.same_class && data.heroes.get(second)?.class === data.heroes.get(heroId)?.class ? undefined : second;
      return { ...l, hero: heroId ?? undefined, partner_hero: partner, setup: { ...rest, ...(keep ? { hero: keep } : {}) } };
    });
  /** The second hero becomes the first one, whose skill link opens at 4★ instead of 8★ (user, 2026-12-29: "You can pick the order"). */
  const swapHeroes = () => {
    const [first, second] = [layout.hero, layout.partner_hero];
    if (!first || !second || !profile) return;
    // The skins the build brings stay: they're saved with the first hero.
    editMyProfile({ ...structuredClone(profile), active_hero: second });
    editLayout((l) => ({ ...l, partner_hero: first }), false);
  };
  /** My current build, as an enemy build (a starting point for the enemy). */
  const myBuild = (): EnemyBuild => ({
    profile: structuredClone({ ...(profile ?? DEFAULT_PROFILE), active_hero: layout.hero ?? profile?.active_hero ?? null }),
    placements: structuredClone(layout.placements),
    ...(layout.bag ? { bag: structuredClone(layout.bag) } : {}),
    ...(layout.enhanced_cells ? { enhanced_cells: structuredClone(layout.enhanced_cells) } : {}),
  });
  /** A saved build as an enemy build: its bag, and my account with the build's setup put in. */
  const layoutAsBuild = async (name: string): Promise<EnemyBuild> => {
    const l = (await loadBuild(name)).layout;
    return {
      source_layout: name,
      profile: applySetup(account ?? DEFAULT_PROFILE, l.setup),
      placements: l.placements,
      ...(l.bag ? { bag: l.bag } : {}),
      ...(l.enhanced_cells ? { enhanced_cells: l.enhanced_cells } : {}),
    };
  };

  /** Phones: the Item box is under the list, so it comes into view when something is bought (Discord suggestion, 2026-12-28). */
  const showDetails = () => setTimeout(() => document.querySelector<HTMLElement>('.item-panel')?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }), 0);
  const focusBag = () => setTimeout(() => document.querySelector<HTMLElement>('.bag')?.focus(), 0);

  /** An item or gear piece as it would be placed now (gear at the rarity it's equipped at). */
  const placeDef = (itemId: string) => (loadout && data?.gear.has(itemId) ? nextGearDef(loadout, itemId) : defOf(itemId));

  /** Clicked in a list (or Place on a gear piece): it goes straight into the first free spot, turned if it has to be. */
  const startPlacing = (itemId: string, supply = false) => {
    const def = placeDef(itemId);
    const fp = def ? footprintOf(def) : null;
    if (!fp || !loadout) {
      say(`${def?.name ?? itemId} has no shape yet. Enter it in the item editor.`, true);
      return;
    }
    setMaskEdit(false);
    setEnhanceEdit(false);
    // Pet spawns are shadows: the item goes over them and they move (user, 2026-12-14).
    const at = firstSpot(solidLayout(loadout.data, loadout.layout), fp);
    if (!at) {
      say(`No room for ${def!.name} in the bag, whichever way it's turned. Make room, or drag it in or to the storage.`, 'brief');
      return;
    }
    const { layout: next, id } = addPlacement(bagLayout, { item: itemId, ...at, supply });
    editBag(() => next);
    selectPlaced(id);
    if (mobile) showDetails();
    else focusBag();
  };

  /**
   * Ctrl+C / Ctrl+D: another of each selected item, in the free spot nearest the one it copies; with no room, right over the one it
   * copies (user, 2026-10-22: no warning, they can be moved apart). Gear isn't copied.
   */
  const duplicateSelected = () => {
    if (!data || !bagProfile) return;
    let l = bagLayout;
    const made: string[] = [];
    let gear = 0;
    for (const id of [selected, ...extra]) {
      const placedIt = l.placements.find((x) => x.id === id);
      const it = placedIt ?? l.storage?.find((x) => x.id === id);
      if (!it) continue;
      if (data.gear.has(it.item)) {
        gear++;
        continue;
      }
      const def = placeDef(it.item);
      const fp = def ? footprintOf(def) : null;
      if (!fp) continue;
      // The copy is turned like the one it copies (user, 2026-11-06).
      const rotation = it.rotation ?? 0;
      // Next to the one it copies (user, 2026-12-12); a stored item's copy just goes in the first free spot.
      const lay = solidLayout(data, buildLoadout(data, bagProfile, l).layout);
      const free = placedIt ? findNearestFit(lay, fp, rotation, placedIt) : findFirstFit(lay, fp, rotation);
      const at = free ? { ...free, rotation } : placedIt ? { x: placedIt.x, y: placedIt.y, rotation } : { x: 0, y: 0, rotation };
      const r = addPlacement(l, { item: it.item, x: at.x, y: at.y, rotation: at.rotation, supply: !!it.supply });
      l = r.layout;
      made.push(r.id);
    }
    if (gear && !made.length) return say("Gear can't be copied: equip another piece in the Gear box.", true);
    if (!made.length) return;
    editBag(() => l);
    setSelected(made[0]!);
    setExtra(made.slice(1));
  };
  /** Ctrl+click: add an item to the selection, or take it out. */
  const shiftSelect = (id: string) => {
    const all = [selected, ...extra].filter((x): x is string => !!x);
    if (all.includes(id)) {
      const rest = all.filter((x) => x !== id);
      setSelected(rest[0] ?? null);
      setExtra(rest.slice(1));
    } else {
      setSelected(id);
      setExtra(all);
    }
    setPinned(null);
    // Ctrl+click doesn't focus the bag on its own: without this, Escape, arrows and Delete went nowhere.
    focusBag();
  };
  /** Shift+drag a box: those items are selected. */
  const boxSelect = (ids: string[]) => {
    setSelected(ids[0] ?? null);
    setExtra(ids.slice(1));
    setPinned(null);
    focusBag();
  };
  /**
   * A gear piece picked in the Gear box goes in by itself (user, 2026-12-12): into the old piece's spot when it fits
   * there, else the nearest free spot, else the storage box (flashed there, like deleted pet items). `from` = the
   * old piece in the bag (taken out); `to` = the new piece to put in (null: only take the old one out).
   */
  const swapGear = (from: string | null, to: string | null) => {
    if (!data || !loadout) return;
    const old = from ? bagLayout.placements.find((x) => x.item === from) : undefined;
    const fp = to && placeDef(to) ? footprintOf(placeDef(to)!) : null;
    if (!old && !fp) return;
    // Decided on the bag as it is now (the old piece still in it); applied to the bag as it is by then, since the
    // Gear box's own change to the build came just before (user, 2026-11-06).
    const at = fp ? gearLanding(solidLayout(loadout.data, loadout.layout), fp, old && { id: old.id, x: old.x, y: old.y, rotation: old.rotation ?? 0 }) : null;
    const id = fp ? addPlacement(bagLayout, { item: to!, x: 0, y: 0, rotation: 0, supply: false }).id : null;
    editBag((l) => {
      const now = old ? l.placements.find((x) => x.id === old.id) : undefined;
      const rest = now ? removePlacement(l, now.id) : l;
      if (!id) return rest;
      if (at) return addPlacement(rest, { id, item: to!, x: at.x, y: at.y, rotation: at.rotation, supply: false }).layout;
      return { ...rest, storage: [...(rest.storage ?? []), { id, item: to!, x: 1, y: 1, rotation: 0, supply: false }] };
    });
    if (id && at) selectPlaced(id);
    if (id && !at) flashStashed([id]);
  };
  /** "Place all" in the Bag box (user, 2026-12-14): each equipped piece missing from the bag and storage goes in, or to storage if there's no room. */
  const placeAllGear = (ids: string[]) => {
    if (!data || !bagProfile) return;
    let l = bagLayout;
    const stashed: string[] = [];
    for (const item of ids) {
      const fp = placeDef(item) ? footprintOf(placeDef(item)!) : null;
      if (!fp) continue;
      const at = gearLanding(solidLayout(data, buildLoadout(data, bagProfile, l).layout), fp);
      if (at) l = addPlacement(l, { item, x: at.x, y: at.y, rotation: at.rotation, supply: false }).layout;
      else {
        const r = addStored(l, item, 1, 1);
        l = r.layout;
        stashed.push(r.id);
      }
    }
    editBag(() => l);
    flashStashed(stashed);
  };
  /** Put an item in the first free spot; with no room, over the first bag cell anyway (it shows red: move it). */
  const placeForced = (itemId: string, supply = false, fallback?: { x: number; y: number; rotation: 0 | 90 | 180 | 270 }) => {
    if (!loadout) return null;
    const def = placeDef(itemId);
    const fp = def ? footprintOf(def) : null;
    if (!fp) {
      say(`${def?.name ?? itemId} has no shape yet. Enter it in the item editor.`, true);
      return null;
    }
    const free = firstSpot(solidLayout(loadout.data, loadout.layout), fp);
    const first = (() => {
      for (let y = 0; y < loadout.bag.height; y++) for (let x = 0; x < loadout.bag.width; x++) if (isUsable(loadout.bag, x, y)) return { x, y, rotation: 0 as const };
      return { x: 0, y: 0, rotation: 0 as const };
    })();
    const at = free ?? fallback ?? first;
    const r = addPlacement(bagLayout, { item: itemId, x: at.x, y: at.y, rotation: at.rotation, supply });
    editBag(() => r.layout);
    selectPlaced(r.id);
    return r.id;
  };
  /** A hero of another class: a class bag (x26, x32, x38) becomes that class's bag of the same size. */
  const reclassBag = (heroId: string | null) => {
    const mask = data && reclassMask(data, bagLayout.bag?.mask, loadout?.hero?.id, heroId);
    if (mask) editBag((l) => ({ ...l, bag: { mask } }));
  };
  /** The Fight button: to the Battle tab, running the battle as set there (or asking for an opponent first). */
  const fightNow = () => {
    setRunRequest((n) => n + 1);
    if (mobile) goStep('fight');
    else setTab('battle');
  };

  /** Where a held item lands in the bag (its held cell over x, y), kept within reach. */
  const dropTarget = (drag: DragItem, x: number, y: number): Landing | null => {
    if (!loadout) return null;
    // One of several selected items held: the whole group moves (and turns) with it.
    const group = groupDragged(drag);
    if (group) return groupLanding(bagLayout, loadout, group, drag, x, y);
    return landing(loadout, drag, x, y);
  };
  /** Every selected item when the held one is one of several selected in the bag, else null. */
  const groupDragged = (drag: DragItem): string[] | null =>
    drag.kind === 'placed' && extra.length && selected && (drag.id === selected || extra.includes(drag.id)) ? [selected, ...extra] : null;
  const refuseGroup = (what: string) => say(`Can't ${what} the selected items there: they'd go off the bag or onto another item.`, true);

  const onKey = (action: KeyAction) => {
    if (!selected || !loadout) return;
    // Several selected: arrows and space move and turn them as one piece (refused when it wouldn't fit).
    if (extra.length && (moveBy(action) || action === 'rotate')) {
      const r = keyOnGroup(bagLayout, loadout, [selected, ...extra], action);
      if (!r) return;
      if (!r.valid) return refuseGroup(action === 'rotate' ? 'turn' : 'move');
      editBag(() => r.layout);
      return;
    }
    // Several selected: Delete removes them all.
    if (extra.length && action !== 'cancel' && action !== 'place') {
      let l = bagLayout;
      for (const id of [selected, ...extra]) {
        const r = keyOnSelected(l, loadout, id, action);
        if (r?.layout) l = r.layout;
      }
      editBag(() => l);
      if (action === 'remove') {
        flashStashed(stashedIds(l, [selected, ...extra]));
        setSelected(null);
        setPinned(null);
      }
      return;
    }
    const r = keyOnSelected(bagLayout, loadout, selected, action);
    if (!r) return;
    if (r.layout) {
      const next = r.layout;
      editBag(() => next);
      if (action === 'remove') flashStashed(stashedIds(next, [selected]));
    }
    setSelected(r.selected);
    if (!r.selected) setPinned(null);
  };

  // Ctrl+C / D copies the selected item, Ctrl+X removes it, Ctrl+Z undoes (user, 2026-10-22): the left hand stays
  // round Ctrl. Not while typing in a field (those keys are the field's own there).
  const shortcuts = useRef({ undo, duplicateSelected, onKey });
  shortcuts.current = { undo, duplicateSelected, onKey };
  useEffect(() => {
    if (tab !== 'bag') return;
    const onDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      // As set in Settings › Keybinds (user, 2026-12-13).
      if (matches('bag.undo', e)) {
        e.preventDefault();
        shortcuts.current.undo();
      } else if (matches('bag.copy', e) && selected) {
        // Copying text on the page stays a copy.
        if (comboOf(e) === 'Ctrl+C' && window.getSelection?.()?.toString()) return;
        e.preventDefault();
        shortcuts.current.duplicateSelected();
      } else if (matches('bag.cut', e) && selected) {
        e.preventDefault();
        shortcuts.current.onKey('remove');
      }
    };
    window.addEventListener('keydown', onDown);
    return () => window.removeEventListener('keydown', onDown);
  }, [tab, selected]);
  // Typing anywhere on the Build tab goes to the item search (user, 2026-10-22), replacing what's there; not
  // while typing in another field, and not keys that do something in the bag (space, arrows, Delete …).
  useEffect(() => {
    if (tab !== 'bag') return;
    const onType = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1 || e.key === ' ') return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('input, textarea, select, [contenteditable="true"]') || document.querySelector('.dialog-backdrop')) return;
      const box = document.querySelector<HTMLInputElement>('.main.build .items-box input[placeholder="Search by name…"]');
      if (!box) return;
      e.preventDefault();
      box.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, e.key);
      box.dispatchEvent(new Event('input', { bubbles: true }));
      box.setSelectionRange(1, 1);
    };
    window.addEventListener('keydown', onType);
    return () => window.removeEventListener('keydown', onType);
  }, [tab]);
  // App-wide shortcuts (Settings › Keybinds, user 2026-12-13). Not while typing in a field or with a dialog open.
  const hot = useRef<Record<string, () => void>>({});
  hot.current = {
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
  };
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || typing(e) || document.querySelector('.dialog-backdrop')) return;
      const id = Object.keys(hot.current).find((k) => matches(k, e));
      if (!id) return;
      e.preventDefault();
      hot.current[id]!();
    };
    window.addEventListener('keydown', onDown);
    return () => window.removeEventListener('keydown', onDown);
  }, []);
  // Escape lets go of the selection wherever the focus is on the Build tab (user, 2026-12-12: de-selecting felt
  // unreliable), not only with the bag focused; not in a field or a dialog, and a held item's Escape is its own.
  useEffect(() => {
    if (tab !== 'bag' || !selected) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('input, textarea, select, [contenteditable="true"], .bag, .storage') || document.querySelector('.dialog-backdrop')) return;
      setSelected(null);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [tab, selected]);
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
  useEffect(() => {
    if (!shownPick) return;
    const away = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t?.closest?.('.list-row, .item-dock, .item-float')) setShownPick(null);
    };
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [shownPick]);
  // A click anywhere off the selected item lets go of it (user, 2026-10-22): in the bag box or anywhere else,
  // except on its details, the bag's own controls and dialogs.
  useEffect(() => {
    if (tab !== 'bag' || !selected) return;
    const onClickAway = (e: MouseEvent) => {
      if (dragJustEnded() || e.shiftKey) return;
      const t = e.target as HTMLElement | null;
      if (!t?.closest || t.closest('.item-cell, .stored-item, .bag-actions, .list-row, button, select, input, label, [role="complementary"], .item-dock, .dialog-backdrop, .sidebar, .side-rail, .message-toast')) return;
      setSelected(null);
      setPinned(null);
    };
    window.addEventListener('click', onClickAway);
    return () => window.removeEventListener('click', onClickAway);
  }, [tab, selected]);

  /** Dropped on the bag with its held cell over (x, y). */
  const onDrop = (drag: DragItem, x: number, y: number) => {
    // Dragging one of several selected items moves (and turns) them all as one piece, or nothing if it won't fit.
    const group = groupDragged(drag);
    if (group && loadout) {
      const g = groupLanding(bagLayout, loadout, group, drag, x, y);
      if (g?.valid) editBag(() => g.layout);
      else if (g) refuseGroup('drop');
      focusBag();
      return;
    }
    const at = dropTarget(drag, x, y);
    if (!at) return;
    const r = dropInBag(bagLayout, drag, at);
    editBag(() => r.layout);
    if (drag.kind === 'item' && r.selected) selectPlaced(r.selected, true);
    else setSelected(r.selected);
    setExtra([]);
    focusBag();
  };
  /** Dropped in the storage box with its top-left corner at (fx, fy). */
  const onStore = (drag: DragItem, fx: number, fy: number) => {
    if (drag.kind === 'placed') editBag((l) => updateStored(toStorage(l, drag.id, fx, fy), drag.id, { rotation: drag.rotation }));
    else if (drag.kind === 'stored') editBag((l) => updateStored(l, drag.id, { x: fx, y: fy, rotation: drag.rotation }));
    else {
      const def = placeDef(drag.id);
      if (!def || !footprintOf(def)) return;
      const { layout: next, id } = addStored(bagLayout, drag.id, fx, fy);
      editBag(() => updateStored(next, id, { rotation: drag.rotation, supply: !!drag.supply }));
      selectPlaced(id, true);
      return;
    }
    setSelected(drag.id);
  };
  /** Dropped outside the Bag box: removed. */
  const onTrash = (drag: DragItem) => {
    const next = dropInBin(bagLayout, drag, loadout ?? undefined);
    editBag(() => next);
    flashStashed(stashedIds(next, [drag.id]));
    if (selected === drag.id) {
      setSelected(null);
      setPinned(null);
    }
  };
  onTrashRef.current = onTrash;
  /** How a held item looks (the Build tab's bag and lists; the Battle tab draws its own). */
  const lookBuild = (d: DragItem) => (loadout ? lookOf(loadout, d) : null);

  /** The storage box's items, drawn like the bag's. */
  const storedViews: StoredView[] = (bagLayout.storage ?? []).flatMap((st) => {
    if (noPets && data?.items.get(st.item)?.kind === 'pet_spawn') return [];
    const view = loadout ? storedView(loadout, st) : null;
    return view ? [view] : [];
  });

  const mask = bagLayout.bag?.mask ?? FULL_MASK();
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
  const setBuildMode = (name: string, mode: GameMode | undefined) =>
    setBuildModes(({ [name]: _, ...rest }) => (mode ? { ...rest, [name]: mode } : rest));
  const addBuildName = (name: string) => setBuilds((b) => (b.includes(name) ? b : [...b, name].sort()));

  /** Save the enemy's build as its own build (so it can be loaded for either side later). */
  const doSaveEnemyBuild = async (name: string, picked?: GameMode | null): Promise<boolean> => {
    if (!enemyBuild) return false;
    try {
      const mode = picked === undefined ? buildModes[name] : (picked ?? undefined);
      const file: LayoutData = { name, ...(mode ? { game_mode: mode } : {}), placements: enemyBuild.placements, bag: enemyBuild.bag, enhanced_cells: enemyBuild.enhanced_cells, setup: setupFromProfile(enemyBuild.profile) };
      await store.writeBuild(name, writeBuild(file));
      setEnemyBuild((b) => ({ ...b, source_layout: name }));
      addBuildName(name);
      setBuildMode(name, mode);
      say(`Saved ${enemyName}'s build to ${store.where(name)}`);
      return true;
    } catch (e) {
      say(`Couldn't save: ${(e as Error).message}`, true);
      return false;
    }
  };
  const doDeleteLayout = async (name: string) => {
    try {
      await store.deleteBuild(name);
      setBuilds((b) => b.filter((l) => l !== name));
      // Deleting the open build leaves its bag open as the temp build.
      if (layoutName === name) {
        setLayoutName('');
        setLayoutDirty(false);
        lastBuild.set(TEMP_BUILD);
      }
      say(`Deleted ${store.where(name)}`);
    } catch (e) {
      say(`Couldn't delete "${name}": ${(e as Error).message}`, true);
    }
  };

  /** `picked`: the game mode chosen while naming it (null = any); left out, the saved build keeps the one it has. */
  const doSaveLayout = async (name: string, picked?: GameMode | null): Promise<boolean> => {
    try {
      const mode = picked === undefined ? buildModes[name] : (picked ?? undefined);
      const next = { ...layout, name, game_mode: mode };
      await store.writeBuild(name, writeBuild(next));
      // Saving the temp build under a name moves it into the list.
      if (!layoutName) tempBuild.write(null);
      setLayout(next);
      setLayoutName(name);
      setLayoutDirty(false);
      lastBuild.set(name);
      addBuildName(name);
      setBuildMode(name, mode);
      say(`Saved ${store.where(name)}`);
      return true;
    } catch (e) {
      say(`Couldn't save: ${(e as Error).message}`, true);
      return false;
    }
  };

  /** Rename a saved build (the file is written under the new name, then the old one is deleted), and set its game mode. */
  const doRename = async (from: string, to: string, mode: GameMode | null) => {
    try {
      // The file is copied as it is (an older build keeps its own values until it's opened), with the new name.
      const raw: unknown = parseYaml(await store.readBuild(from));
      const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Raw) : {};
      const { game_mode: _old, ...kept } = obj;
      await store.writeBuild(to, stringify({ ...kept, name: to, ...(mode ? { game_mode: mode } : {}) }, { lineWidth: 0 }));
      if (to !== from) await store.deleteBuild(from);
      if (to !== from) setBuildMode(from, undefined);
      setBuildMode(to, mode ?? undefined);
      setBuilds((b) => [...b.filter((x) => x !== from && x !== to), to].sort());
      if (layoutName === from) {
        setLayoutName(to);
        setLayout((l) => ({ ...l, name: to, game_mode: mode ?? undefined }));
        lastBuild.set(to);
      }
      setPreviewTexts((t) => {
        const { [from]: text, ...rest } = t;
        return text ? { ...rest, [to]: text } : rest;
      });
      say(to === from ? `"${to}" is now for ${mode ? MODES.find((m) => m.id === mode)!.label : 'any game mode'}.` : `Renamed "${from}" to "${to}".`);
    } catch (e) {
      say(`Couldn't rename "${from}": ${(e as Error).message}`, true);
    }
  };
  const loadPreviews = async () => {
    const names = await store.listBuilds().catch(() => [] as string[]);
    const out: Record<string, string> = {};
    for (const n of names) {
      try {
        out[n] = await store.readBuild(n);
      } catch {
        /* no preview for it */
      }
    }
    if (previewOn) setPreviewTexts(out);
    if (data) setBuildContents(Object.fromEntries(Object.entries(out).map(([n, text]) => [n, buildContentNames(text, data)])));
    setBuildModes(Object.fromEntries(Object.entries(out).flatMap(([n, text]) => (gameModeOf(text) ? [[n, gameModeOf(text)!]] : []))));
  };

  /**
   * Build codes (user, 2026-11-24): the open build as a short code with the chosen parts (and the full profile),
   * and a pasted code opened in its place. They replace build files.
   */
  const fileOf = (l: LayoutData) => parseYaml(writeBuild(l)) as Record<string, unknown>;
  const makeMyCode = (parts: CodeParts, withAccount: boolean) =>
    encodeBuildCode(fileOf({ ...layout, ...(layoutName ? { name: layoutName } : {}) }), parts, withAccount && account ? (parseYaml(writeAccount(account, null)) as Record<string, unknown>) : null);
  /** A code's build read like a saved file, with the parts it doesn't have taken from `current`. */
  const readCode = (code: string, current: LayoutData) => {
    const d = decodeBuildCode(code);
    const read = readBuild(stringify(d.build), { v1Profile: v1Ref.current, data: dataRef.current }, 'The build code');
    const merged = mergeCodeParts(fileOf(current), fileOf(read.layout), d.parts);
    const again = readBuild(stringify(merged), { v1Profile: v1Ref.current, data: dataRef.current }, 'The build code');
    return { decoded: d, layout: again.layout, notes: [...read.notes, ...again.notes.filter((n) => !read.notes.some((m) => m.message === n.message))] };
  };
  const doImportCode = (code: string, useAccount: boolean) => {
    try {
      const notes: SaveNote[] = [];
      const { decoded, layout: l, notes: readNotes } = readCode(code, layout);
      if (useAccount && decoded.account) {
        const acc = readAccount(stringify(decoded.account));
        notes.push(...acc.notes);
        accountRef.current = acc.profile;
        setAccount(acc.profile);
      }
      const a = adopt(l, 'the build code');
      notes.push(...readNotes, ...a.notes);
      // Into the temp build: nothing saved is changed until it's saved under a name.
      setLayout(withIds(a.layout));
      setLayoutName('');
      setLayoutDirty(false);
      lastBuild.set(TEMP_BUILD);
      setSelected(null);
      setPinned(null);
      const name = typeof decoded.build.name === 'string' ? `"${decoded.build.name}"` : 'the build';
      showNotes(`Imported ${name}`, notes);
      say(`Opened ${name} from the code in the temp build${useAccount && decoded.account ? ', with its profile as yours' : ''}. Save it to keep it.`);
    } catch (e) {
      say(`Couldn't import the code: ${(e as Error).message}`, true);
    }
  };

  /** The enemy's build as a code, and a code as the enemy's build. */
  const enemyFile = (b: EnemyBuild): LayoutData => ({ name: b.source_layout || enemyName, placements: b.placements, bag: b.bag, enhanced_cells: b.enhanced_cells, setup: setupFromProfile(b.profile) });
  const makeEnemyCode = (parts: CodeParts) => (enemyBuild ? encodeBuildCode(fileOf(enemyFile(enemyBuild)), parts, null) : '');
  const doImportEnemyCode = (code: string) => {
    if (!enemyBuild) return;
    try {
      const r = readCode(code, enemyFile(enemyBuild));
      const l = r.layout;
      setEnemyBuild((b) => ({
        ...b,
        source_layout: undefined,
        profile: applySetup(b.profile, l.setup),
        placements: l.placements,
        bag: l.bag,
        enhanced_cells: l.enhanced_cells,
      }));
      showNotes('Imported the build code', r.notes);
      say(`Opened the code as ${enemyName}'s build.`);
    } catch (e) {
      say(`Couldn't import the code: ${(e as Error).message}`, true);
    }
  };

  /** A build code someone shared as my Arena opponent: with the profile in the code if it has one, else my account. */
  const doImportOpponent = (code: string) => {
    try {
      const d = decodeBuildCode(code);
      const r = readBuild(stringify(d.build), { v1Profile: v1Ref.current, data: dataRef.current }, 'The build code');
      const l = r.layout;
      const theirs = d.account ? readAccount(stringify(d.account)) : null;
      const name = (l.name || 'Imported build').slice(0, 64);
      const build: EnemyBuild = {
        profile: applySetup(theirs?.profile ?? account ?? DEFAULT_PROFILE, l.setup),
        placements: l.placements,
        ...(l.bag ? { bag: l.bag } : {}),
        ...(l.enhanced_cells ? { enhanced_cells: l.enhanced_cells } : {}),
      };
      editLayout((cur) => ({ ...cur, battle: { ...(cur.battle ?? { mode: 'arena', seed: 1, runs: 1 }), mode: 'arena', enemy: playerEnemy(name, build) } }));
      showNotes('Imported the build code', [...r.notes, ...(theirs?.notes ?? [])]);
      say(`${name} is your Arena opponent${theirs ? ', with the profile from the code' : ''}.`);
    } catch (e) {
      say(`Couldn't import the code: ${(e as Error).message}`, true);
    }
  };

  /** Everything (account and every saved build) as one .zip. */
  const doExportAccount = async () => {
    if (!account) return;
    try {
      const names = await store.listBuilds();
      const saved = await Promise.all(names.map(async (name) => ({ name, text: await store.readBuild(name) })));
      const { filename, bytes } = accountArchive(writeAccount(account, migratedFromV1), saved, new Date(), await store.listEdits());
      downloadBytes(filename, bytes);
      say(`Exported your account and ${saved.length} build${saved.length === 1 ? '' : 's'} as ${filename}.${layoutDirty ? ' Unsaved changes to the open build aren\'t in it.' : ''}`);
    } catch (e) {
      say(`Couldn't export: ${(e as Error).message}`, true);
    }
  };
  /** Read an account export (or a profile.yaml) and ask what to do with it. */
  const doPickAccountFile = async (file: File) => {
    try {
      let imp: AccountImport;
      if (/\.zip$/i.test(file.name)) imp = readAccountArchive(await unzipFiles(new Uint8Array(await file.arrayBuffer())));
      else {
        const text = await file.text();
        if (looksLikeBuild(text)) throw new Error('that is a build file: builds are shared as codes now (Import on the Build tab)');
        imp = { accountText: text, builds: [], edits: [], notes: [] };
      }
      if (!imp.accountText && imp.builds.length === 0 && imp.edits.length === 0) throw new Error('it has no profile.yaml, builds/ or edits/ folder');
      setImporting({ ...imp, file: file.name, replaceAccount: !!imp.accountText });
    } catch (e) {
      say(`Couldn't import ${file.name}: ${(e as Error).message}`, true);
    }
  };
  const doImportAccount = async (imp: NonNullable<typeof importing>) => {
    setImporting(null);
    const notes: SaveNote[] = imp.notes.map((message) => ({ level: 'info', message }));
    try {
      let v1 = v1Ref.current;
      if (imp.replaceAccount && imp.accountText) {
        const acc = readAccount(imp.accountText);
        notes.push(...acc.notes);
        const text = writeAccount(acc.profile, acc.migratedFromV1);
        await store.writeAccount(text);
        savedAccount.current = text;
        v1 = acc.migratedFromV1;
        v1Ref.current = v1;
        setMigratedFromV1(v1);
        accountRef.current = acc.profile;
        setAccount(acc.profile);
      }
      // Builds are stored in today's format, completed from the account they were exported with.
      const ctx = imp.accountText ? (readAccount(imp.accountText).migratedFromV1 ?? v1) : v1;
      for (const b of imp.builds) {
        const r = readBuild(b.text, { v1Profile: ctx, data: dataRef.current }, `"${b.name}"`);
        const a = adopt(r.layout, `"${b.name}"`);
        notes.push(...r.notes, ...a.notes);
        await store.writeBuild(b.name, writeBuild(a.layout));
      }
      // Item editor edits (exported from the hosted site): kept in the browser; a local project keeps them in data/.
      for (const e of imp.edits) {
        if (store.writeEdits) await store.writeEdits(e.category, e.text);
        else notes.push({ level: 'warning', message: `Item edits for ${e.category} weren't applied: in the local project, enter them in data/${e.category}.yaml (or with the item editor) to use them.` });
      }
      if (imp.edits.length && store.writeEdits) await refresh();
      setBuilds(await store.listBuilds());
      showNotes(`Imported ${imp.file}`, notes);
      say(`Imported ${imp.replaceAccount && imp.accountText ? 'your account and ' : ''}${imp.builds.length} build${imp.builds.length === 1 ? '' : 's'} from ${imp.file}.`);
      if (layoutName && imp.builds.some((b) => b.name === layoutName) && !layoutDirty) void openLayout(layoutName);
    } catch (e) {
      say(`Import stopped: ${(e as Error).message}`, true);
    }
  };

  // ---------------------------------------------------------------- render
  const overPage = mobile || small;
  const [sidebarShown, sidebarLeaving] = useMenuLeaving(overPage ? menuOpen : !settings.sidebarHidden, overPage);
  if (loadError) {
    return (
      <div className="panel" style={{ margin: 24 }}>
        <h2>Couldn't load the game data</h2>
        <p>{loadError}</p>
        <p className="muted">{store.kind === 'files' ? 'Start the app with `npm run dev` from the project folder.' : 'Reload the page; if it keeps happening, the site may be updating.'}</p>
      </div>
    );
  }
  // Phones and small windows: bag cells shrink so the bag (with its border) fits its box, no sideways scrolling (tester,
  // 2026-12-12). Wide windows: they grow into the room the window has, so the bag keeps up with the item list instead of
  // leaving the space under it empty (tester, 2026-12-25). Only the window decides, never what's in the bag.
  const SIZE_NOW = useCellSize();
  const bagCellsAcross = loadout ? loadout.bag.width + 2 * MARGIN : 0;
  const bagCellsDown = loadout ? bagCellsAcross - loadout.bag.width + loadout.bag.height : 0;
  useLayoutEffect(() => {
    const el = bagBoxRef.current;
    if (!el || !bagCellsAcross) {
      setCellSize(null);
      return;
    }
    const page = el.closest<HTMLElement>('.main.build');
    let frame: HTMLElement | null = null;
    const fit = () => {
      // Folding the Bag box away and opening it again makes a new frame: measuring the old one left the bag tiny
      // (Discord report, 2026-12-28).
      const now = el.querySelector<HTMLElement>('.bag-and-storage');
      if (now !== frame) {
        if (frame) ro?.unobserve(frame);
        if (now) ro?.observe(now);
        frame = now;
      }
      if (!wideBuild || mobile || !frame || !page) return setCellSize(fitCellSize(el.clientWidth, bagCellsAcross + (mobile ? 0 : STORAGE_CELLS)));
      if (settings.arrangement) return setCellSize(boxCellSize(frame.clientWidth, frame.clientHeight, bagCellsAcross, bagCellsDown), undefined, BIG_SIZE);
      const left = page.querySelector<HTMLElement>('.build-setup')?.offsetWidth ?? 0;
      setCellSize(growCellSize(page.clientWidth - left, frame.clientHeight, bagCellsDown, settings.itemsWidth ? frame.clientWidth : undefined), undefined, BIG_SIZE);
    };
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    fit();
    ro?.observe(el);
    if (page) ro?.observe(page);
    return () => ro?.disconnect();
  }, [mobile, wideBuild, bagCellsAcross, bagCellsDown, tab, step, settings.itemsWidth, settings.arrangement]);
  if (!snap || !loaded || !data || !profile || !bagProfile || !loadout || !playerLoadout || !stats) return <div style={{ padding: 24 }}>Loading game data…</div>;

  const dataErrors = loaded.errors.length;
  const enemyName = inlineEnemy?.name ?? 'Enemy';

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
                    <div className={`item-dock${pin && shown ? ' compare' : ''}`} onMouseEnter={() => clearTimeout(peekTimer.current)} onMouseLeave={() => setPeek(null)}>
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
  const cell = SIZE_NOW;
  // Phones: a wide, low strip under the bag instead of a tall box beside it (tester, 2026-12-12).
  const storageH = (mobile ? Math.min(4, loadout.bag.height) : loadout.bag.height) * cell;
  // 3 cells wide beside the bag (user, 2026-12-13: less dead space, so the Items box gets the room).
  const storageW = (mobile ? loadout.bag.width : STORAGE_CELLS) * cell;
  // The Items box: beside the bag on wide screens; on phones right under the bag (tester, 2026-12-12).
  const itemsPanel = (
    <Panel id="battle.items" title="Items" tools={<CostToggle />}>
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
          clearTimeout(peekTimer.current);
          quietRow.current = `item:${e.id}`;
          if (peek === quietRow.current) setPeekNow(null);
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
  // The mode and page lists on the page (Settings): in the Build box on the Build page, in a bar of their own elsewhere.
  const navOnPage = settings.navOnPage && !mobile;
  const pageNav = <ModeAndPage section={section} mode={modeSection} page={tab} onGo={goPage} across />;
  const navInBox = navOnPage && tab === 'bag' && !editingEnemy;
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
        tempHasItems={!layoutName && layout.placements.length > 0}
        what={editingEnemy ? `${enemyName}'s build` : 'your build'}
        previews={previewOn}
        // Line 1: Build, the build list, its list / bag-pictures toggle; line 2: Save / New build / Import / Export (user, 2026-12-13).
        hotkeys={tab === 'bag'}
        label={editingEnemy ? `${enemyName}'s build` : 'Build'}
        headButtons={<>
          {/* The build list: names only, or each build's bag too (user, 2026-12-13: the list / grid toggle, not a button). */}
          <ViewToggle
            label="Build list view"
            names={['Build names only', 'Build bag pictures']}
            titles={['Build list: names', "Build list: each build's bag too"]}
            view={previewOn ? 'compact' : 'list'}
            onChange={(v) => (v === 'compact') !== previewOn && togglePreview()}
          />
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
        nav={navInBox ? pageNav : undefined}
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
            editBag(() => ({ placements: [] }));
            setSelected(null);
            return;
          }
          // A new build starts in the temp build, with this build's hero, blessings, gear, pets and skins, and an empty bag.
          setLayout((l) => ({ placements: [], ...(l.hero ? { hero: l.hero } : {}), ...(l.setup ? { setup: l.setup } : {}), ...(l.battle ? { battle: l.battle } : {}) }));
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
              <PetsEditor data={data} profile={bagProfile} update={updateBag} account={!editingEnemy} dual={!!partnerId} compact={petsView === 'compact'} off={noPets} />
            </Panel>
            </div>
  );
  const skinsBox = (
    <div className={`setup-skins${slimBox('skins')}`} style={placeOf('skins') ?? showIf(['skins'])}>
            <Panel id="battle.skins" title="Skins" aside={`${(bagProfile.equipped_skins ?? []).length} / 2`}>
              <SkinsEditor data={data} profile={bagProfile} update={updateBag} account={!editingEnemy} partnerId={partnerId} compact={skinsView === 'compact'} />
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
      {rail && <SideRail section={section} mode={modeSection} lists={!navOnPage} page={tab} onGo={goPage} tools={sideTools} onShow={() => (small ? setMenuOpen(true) : setSettings({ sidebarHidden: false }))} />}
      {sidebarShown && (
        <Sidebar
          section={section}
          mode={modeSection}
          lists={!navOnPage}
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
      {navOnPage && !navInBox && <div className="page-nav panel">{pageNav}</div>}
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
          onTab={(t) => setTab(t as Tab)}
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
          section={isOwnPage(section) ? lastMode.current : section}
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

function GearIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path
        fill="currentColor"
        d="M19.14 12.94a7.07 7.07 0 000-1.88l2.03-1.58a.5.5 0 00.12-.64l-1.92-3.32a.5.5 0 00-.6-.22l-2.39.96a7.03 7.03 0 00-1.63-.94l-.36-2.54a.5.5 0 00-.5-.42h-3.84a.5.5 0 00-.49.42l-.36 2.54c-.58.24-1.13.55-1.63.94l-2.39-.96a.5.5 0 00-.6.22L2.66 8.84a.5.5 0 00.12.64l2.03 1.58a7.07 7.07 0 000 1.88l-2.03 1.58a.5.5 0 00-.12.64l1.92 3.32c.13.22.39.3.6.22l2.39-.96c.5.39 1.05.7 1.63.94l.36 2.54c.04.24.25.42.49.42h3.84c.25 0 .45-.18.49-.42l.36-2.54c.58-.24 1.13-.55 1.63-.94l2.39.96c.22.08.47 0 .6-.22l1.92-3.32a.5.5 0 00-.12-.64l-2.03-1.58zM12 15.5A3.5 3.5 0 1112 8.5a3.5 3.5 0 010 7z"
      />
    </svg>
  );
}

/** Settings: items turning smoothly (and how fast), and what a held item turns around. */
function SettingsDialog({ settings, onClose }: { settings: Settings; onClose: () => void }) {
  const NAMES: Record<string, string> = {
    cursor: 'around the cursor',
    center: 'around its centre',
    'top-left': 'keep top-left corner',
    'top-right': 'keep top-right corner',
    'bottom-left': 'keep bottom-left corner',
    'bottom-right': 'keep bottom-right corner',
  };
  const pivot = (key: 'squarePivot' | 'otherPivot' | 'placedSquarePivot' | 'placedOtherPivot', label: string) => (
    <label className="row small settings-pivot">
      <span className="muted">{label}</span>
      <select aria-label={label} value={settings[key]} onChange={(e) => setSettings({ [key]: e.target.value } as Partial<Settings>)}>
        {['cursor', ...ANCHORS].map((v) => (
          <option key={v} value={v}>
            {v === 'cursor' && key.startsWith('placed') ? 'around the tile you click' : NAMES[v]}
          </option>
        ))}
      </select>
    </label>
  );
  const LOOKS: Record<RarityLook, string> = { full: 'full background', ring: 'ring', none: 'nothing' };
  const percent = (key: keyof Settings, label: string, disabled: boolean, shown = label) => (
    <label className="row small">
      <span className="muted">{shown}</span>
      <NumInput
        min={0}
        max={100}
        step={5}
        aria-label={label}
        disabled={disabled}
        value={settings[key] as number}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (e.target.value !== '' && Number.isFinite(v)) setSettings({ [key]: Math.max(0, Math.min(100, Math.round(v))) } as Partial<Settings>);
        }}
        style={{ width: 56 }}
      />
      %
    </label>
  );
  const rarity = (kind: 'item' | 'gear', label: string) => {
    const look = settings[`${kind}Look`];
    return (
      <div className="settings-rarity">
        <label className="row small settings-pivot">
          <span className="muted">{label}</span>
          <select aria-label={`${label}: rarity colour`} value={look} onChange={(e) => setSettings({ [`${kind}Look`]: e.target.value } as Partial<Settings>)}>
            {RARITY_LOOKS.map((v) => (
              <option key={v} value={v}>
                {LOOKS[v]}
              </option>
            ))}
          </select>
        </label>
        <div className="row" style={{ gap: 12 }}>
          {percent(`${kind}Opacity`, `${label}: opacity`, look === 'none', 'opacity')}
          {percent(`${kind}SelectedOpacity`, `${label}: opacity when selected`, look === 'none', 'selected')}
        </div>
      </div>
    );
  };
  const theme = settings.themeColors ? 'custom' : settings.lightTheme ? 'light' : 'dark';
  const colors = settings.themeColors ?? DEFAULT_THEME_COLORS;
  const color = (key: 'base' | 'accent', label: string) => <ColorField label={label} value={colors[key]} onChange={(v) => setSettings({ themeColors: { ...colors, [key]: v } })} />;
  const warnDefaults = DEFAULT_WARN_COLORS[theme === 'light' || (theme === 'custom' && luminance(colors.base) > 0.45) ? 'light' : 'dark'];
  const warns = settings.warnColors ?? warnDefaults;
  const warnColor = (key: 'warn' | 'error', label: string) => <ColorField label={label} value={warns[key]} onChange={(v) => setSettings({ warnColors: { ...warns, [key]: v } })} />;
  return (
    <Dialog title="Settings" onCancel={onClose} actions={[]} className="settings-dialog" cancelLabel="Close">
      <div className="settings-grid">
        <section className="settings-card" aria-label="Look">
          <h3>Look</h3>
          <div className="seg" role="radiogroup" aria-label="Theme">
            {(['dark', 'light', 'custom'] as const).map((t) => (
              <button
                key={t}
                role="radio"
                aria-checked={theme === t}
                className={theme === t ? 'active' : ''}
                onClick={() => setSettings(t === 'dark' ? { lightTheme: false, themeColors: null } : t === 'light' ? { lightTheme: true, themeColors: null } : { themeColors: colors })}
              >
                {t === 'dark' ? 'Dark' : t === 'light' ? 'Light' : 'My colours'}
              </button>
            ))}
          </div>
          {theme === 'custom' && (
            <div className="row" style={{ gap: 14, marginTop: 8 }}>
              {color('base', 'Background')}
              {color('accent', 'Highlight')}
              <button className="small" onClick={() => setSettings({ themeColors: { ...DEFAULT_THEME_COLORS } })}>
                Reset
              </button>
            </div>
          )}
          {/* Discord suggestion, 2026-12-27: the two lists where the page is, for those who fold the sidebar away. */}
          <label className="check-line small" style={{ marginTop: 8 }}>
            <input type="checkbox" checked={settings.navOnPage} onChange={(e) => setSettings({ navOnPage: e.target.checked })} />
            Game modes and pages at the top of the page instead of in the sidebar
          </label>
          {/* The owner, 2026-12-28: top right unless changed. */}
          <div className="row small" style={{ marginTop: 8, gap: 8 }}>
            <span className="muted">Messages</span>
            <div className="seg" role="radiogroup" aria-label="Where messages show">
              {MESSAGE_PLACES.map((v) => (
                <button key={v} role="radio" aria-checked={settings.messagePlace === v} className={settings.messagePlace === v ? 'active' : ''} onClick={() => setSettings({ messagePlace: v })}>
                  {{ 'top-right': 'Top right', 'bottom-right': 'Bottom right', bottom: 'Bottom middle' }[v]}
                </button>
              ))}
            </div>
          </div>
          {/* Warning colours (user, 2026-12-12). */}
          <div className="row warn-colors" style={{ gap: 14, marginTop: 8 }}>
            {warnColor('warn', 'Warnings')}
            {warnColor('error', 'Errors')}
            {settings.warnColors && (
              <button className="small" onClick={() => setSettings({ warnColors: null })}>
                Reset
              </button>
            )}
          </div>
          {/* Advanced colours (user, 2026-12-13): recolour any part of the site, behind a warning. */}
          <div className="advanced-colors" style={{ marginTop: 8 }}>
            <div className="small warn">
              ⚠ Advanced colours let you recolour any part of the site. It goes deep: it's easy to make text hard to read. Undo and Reset all are always on the colour bar.
            </div>
            <div className="row" style={{ gap: 8, marginTop: 4 }}>
              <button
                className="small"
                onClick={() => {
                  setSettings({ colorEdit: true });
                  onClose();
                }}
              >
                Start colour mode
              </button>
              {settings.colorRules.length > 0 && (
                <>
                  <span className="small muted">{settings.colorRules.length} change{settings.colorRules.length === 1 ? '' : 's'}</span>
                  <button className="small" onClick={() => setSettings({ colorRules: [] })}>
                    Reset all
                  </button>
                </>
              )}
            </div>
          </div>
          {/* Third colour: skill-link slots (user, 2026-12-13). */}
          <div className="row" style={{ gap: 14, marginTop: 8 }}>
            <ColorField label="Skill links" value={settings.linkColor ?? DEFAULT_LINK_COLOR} onChange={(v) => setSettings({ linkColor: v })} />
            {settings.linkColor && (
              <button className="small" onClick={() => setSettings({ linkColor: null })}>
                Reset
              </button>
            )}
          </div>
        </section>
        <section className="settings-card" aria-label="Text size">
          <h3 title="The whole app, then the sidebar, item details and the Battle page on top of it">
            Text size
            {FONT_AREAS.some((k) => settings.fontScale[k] !== 100) && (
              <button className="link small" style={{ marginLeft: 8 }} onClick={() => setSettings({ fontScale: { ...DEFAULT_SETTINGS.fontScale } })}>
                Reset
              </button>
            )}
          </h3>
          <div className="font-sliders small">
            {FONT_AREAS.map((k) => (
              <Fragment key={k}>
                <span className="muted">{FONT_LABEL[k]}</span>
                <input
                  type="range"
                  min={FONT_MIN}
                  max={FONT_MAX}
                  step={5}
                  aria-label={`Text size: ${FONT_LABEL[k]}`}
                  value={settings.fontScale[k]}
                  onChange={(e) => setSettings({ fontScale: { ...settings.fontScale, [k]: Number(e.target.value) } })}
                />
                <span className="fs-val">{settings.fontScale[k]}%</span>
              </Fragment>
            ))}
          </div>
        </section>
        <section className="settings-card" aria-label="Item list">
          <h3>Item list</h3>
          {/* Tester, 2026-12-14: a click can place the item, put it on the cursor, or do nothing; Ctrl / Shift do the other two. */}
          <div className="small muted settings-sub">A click on an item</div>
          <div className="seg" role="radiogroup" aria-label="Click on an item">
            {ITEM_CLICKS.map((m) => (
              <button key={m} role="radio" aria-checked={settings.itemClick === m} className={settings.itemClick === m ? 'active' : ''} onClick={() => setSettings({ itemClick: m })}>
                {ITEM_CLICK_LABEL[m]}
              </button>
            ))}
          </div>
          <div className="small muted" style={{ marginTop: 4 }}>
            Ctrl+click: {ITEM_CLICK_LABEL[otherClicks(settings.itemClick)[0]].toLowerCase()} · Shift+click: {ITEM_CLICK_LABEL[otherClicks(settings.itemClick)[1]].toLowerCase()}
          </div>
          <div className="small muted settings-sub">Item details show</div>
          <div className="seg" role="radiogroup" aria-label="Item details show">
            {(['hover', 'click'] as const).map((m) => (
              <button key={m} role="radio" aria-checked={settings.itemDetails === m} className={settings.itemDetails === m ? 'active' : ''} onClick={() => setSettings({ itemDetails: m })}>
                {m === 'hover' ? 'On hover' : 'Only on click'}
              </button>
            ))}
          </div>
          <label className="check-line small" style={{ marginTop: 8 }} title='Abbreviations like "hb" for Hunter&apos;s Bow, and nicknames like "BBB" or "Zerk"'>
            <input type="checkbox" checked={settings.abbrevSearch} onChange={(e) => setSettings({ abbrevSearch: e.target.checked })} />
            <span>Abbreviations and nicknames</span>
          </label>
          <label className="check-line small" style={{ marginTop: 8 }}>
            <input
              type="checkbox"
              checked={settings.compactCols === COMPACT_FIT}
              onChange={(e) => setSettings({ compactCols: e.target.checked ? COMPACT_FIT : 10 })}
            />
            <span>Compact view: fit every item on one screen</span>
          </label>
          {settings.compactCols !== COMPACT_FIT && (
            <label className="row small compact-cols" style={{ marginTop: 8 }}>
              <span className="muted">Pictures per row</span>
              <input
                type="range"
                aria-label="Pictures per row"
                min={COMPACT_MIN}
                max={COMPACT_MAX}
                value={settings.compactCols}
                onChange={(e) => setSettings({ compactCols: Number(e.target.value) })}
              />
              <span>{settings.compactCols}</span>
            </label>
          )}
        </section>
        <section className="settings-card" aria-label="Animations">
          <h3>Animations</h3>
          <label className="check-line small">
            <input type="checkbox" checked={settings.animateRotation} onChange={(e) => setSettings({ animateRotation: e.target.checked })} />
            <span>Show items turning</span>
          </label>
          <label className="row small" style={{ marginTop: 4 }}>
              <span className="muted">Turn time</span>
              <NumInput
                min={0}
                max={2000}
                step={25}
                aria-label="Turn time (ms)"
                disabled={!settings.animateRotation}
                value={settings.rotationMs}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (e.target.value !== '' && Number.isFinite(v)) setSettings({ rotationMs: Math.max(0, Math.min(2000, Math.round(v))) });
                }}
              />
              ms
            </label>
          <label className="check-line small" style={{ marginTop: 8 }}>
            <input type="checkbox" checked={settings.animatePlacing} onChange={(e) => setSettings({ animatePlacing: e.target.checked })} />
            <span>Dropped items slide into place</span>
          </label>
          <label className="row small" style={{ marginTop: 4 }}>
              <span className="muted">Slide time</span>
              <NumInput
                min={0}
                max={2000}
                step={25}
                aria-label="Slide time (ms)"
                disabled={!settings.animatePlacing}
                value={settings.placeMs}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (e.target.value !== '' && Number.isFinite(v)) setSettings({ placeMs: Math.max(0, Math.min(2000, Math.round(v))) });
                }}
              />
              ms
            </label>
          <label className="row small linger-slider" style={{ marginTop: 8 }} title="How long an item's details stay in the Item box after the pointer leaves it">
              <span className="muted">Details linger</span>
              <input
                type="range"
                min={0}
                max={1000}
                step={5}
                aria-label="Details linger (ms)"
                value={settings.peekLingerMs}
                onChange={(e) => setSettings({ peekLingerMs: Math.max(0, Math.min(1000, Math.round(Number(e.target.value)))) })}
              />
              <span>{settings.peekLingerMs} ms</span>
            </label>
        </section>
        <section className="settings-card" aria-label="Rarity colour">
          <h3 title="For items with a picture; one without a picture always has its full colour.">Rarity colour behind items</h3>
          {rarity('item', 'Items')}
          {rarity('gear', 'Gear')}
        </section>
        <section className="settings-card" aria-label="Turning items">
          <h3>Turning items</h3>
          <div className="small muted settings-sub">In the bag (space or a click)</div>
          {pivot('placedSquarePivot', 'Square items')}
          {pivot('placedOtherPivot', 'Other items')}
          <div className="small muted settings-sub">While dragging (space)</div>
          {pivot('squarePivot', 'Square items, held')}
          {pivot('otherPivot', 'Other items, held')}
        </section>
        <section className="settings-card" aria-label="Selecting">
          <h3>Selecting items</h3>
          <div className="small muted settings-sub">A Shift+drag box or Shift+click rectangle takes</div>
          <div className="seg" role="radiogroup" aria-label="Box selects">
            {(['touch', 'inside'] as const).map((m) => (
              <button key={m} role="radio" aria-checked={settings.boxSelect === m} className={settings.boxSelect === m ? 'active' : ''} onClick={() => setSettings({ boxSelect: m })}>
                {m === 'touch' ? 'Items with a tile in it' : 'Only items fully in it'}
              </button>
            ))}
          </div>
          <div className="small muted" style={{ marginTop: 6 }}>Hold Ctrl+Shift instead of Shift for the other one.</div>
          <label className="check-line small" style={{ marginTop: 8 }}>
            <input type="checkbox" checked={settings.showSelectedName} onChange={(e) => setSettings({ showSelectedName: e.target.checked })} />
            <span>Show the selected item's name in the Bag box</span>
          </label>
        </section>
        <ShareSettingsCard settings={settings} />
        <KeybindsCard settings={settings} />
      </div>
      <div className="small muted" style={{ marginTop: 8 }}>Changes apply at once and are kept in this browser.</div>
    </Dialog>
  );
}

/** My settings and page layout as a code, and somebody else's in place of mine (Discord suggestion, 2026-12-29). */
function ShareSettingsCard({ settings }: { settings: Settings }) {
  const [text, setText] = useState('');
  const [note, setNote] = useState<{ text: string; undo?: string } | null>(null);
  const read = text.trim() ? readSettingsCode(text) : null;
  return (
    <section className="settings-card" aria-label="Share settings">
      <h3 title="Colours, text size, keybinds, where the Build page's boxes are and which are folded. No builds, nothing of your account.">Share settings and layout</h3>
      <div className="row">
        <button
          className="small"
          onClick={() => {
            const code = settingsCode(settings);
            void copyText(code).then((ok) => {
              if (!ok) setText(code);
              setNote({ text: ok ? 'Copied: send the code to anyone.' : "Copying isn't allowed here: copy the code below." });
            });
          }}
        >
          Copy mine
        </button>
        {note && (
          <span className="small muted" role="status">
            {note.text}
          </span>
        )}
        {note?.undo && (
          <button
            className="small"
            onClick={() => {
              applySettings(readSettingsCode(note.undo!)!);
              setNote({ text: 'Your own settings are back.' });
            }}
          >
            Undo
          </button>
        )}
      </div>
      <div className="row share-paste">
        <input type="text" aria-label="Settings code" placeholder="Paste a settings code" value={text} onChange={(e) => setText(e.target.value)} />
        <button
          className="small primary"
          disabled={!read}
          onClick={() => {
            const undo = settingsCode(settings);
            applySettings(read!);
            setText('');
            setNote({ text: 'Now using these settings.', undo });
          }}
        >
          Use it
        </button>
      </div>
      {text.trim() && !read && <div className="field-error small">That isn't a settings code.</div>}
    </section>
  );
}

/**
 * Settings › Keybinds (user, 2026-12-13; redone 2026-12-14 like game / VS Code keybinds): click a key to change it,
 * hover a key for its ×, the row's + adds another key, ↺ puts the default back. Escape or a click away stops
 * listening. A shortcut given to two actions is flagged.
 */
function KeybindsCard({ settings }: { settings: Settings }) {
  const binds = settings.keybinds;
  /** What's listening for a key: an action, and the key being changed (null = adding one). */
  const [listening, setListening] = useState<{ id: string; old: string | null } | null>(null);
  const clash = conflicts(binds);
  const set = (id: string, keys: string[]) => setSettings({ keybinds: { ...getSettings().keybinds, [id]: keys } });
  const reset = (id: string) => setSettings({ keybinds: Object.fromEntries(Object.entries(getSettings().keybinds).filter(([k]) => k !== id)) });
  const label = (id: string) => KEY_ACTIONS.find((d) => d.id === id)?.label ?? id;
  useEffect(() => {
    if (!listening) return;
    const onDown = (e: KeyboardEvent) => {
      const c = comboOf(e);
      if (!c) return;
      e.preventDefault();
      e.stopPropagation();
      if (c !== 'Escape') set(listening.id, rebindKeys(keysFor(listening.id, getSettings().keybinds), listening.old, c));
      setListening(null);
    };
    const onClick = (e: MouseEvent) => {
      if (!(e.target as HTMLElement | null)?.closest?.('.kb-listening')) setListening(null);
    };
    window.addEventListener('keydown', onDown, true);
    window.addEventListener('mousedown', onClick, true);
    return () => {
      window.removeEventListener('keydown', onDown, true);
      window.removeEventListener('mousedown', onClick, true);
    };
  }, [listening]);
  const isListening = (id: string, old: string | null) => listening?.id === id && listening.old === old;
  const groups = [...new Set(KEY_ACTIONS.map((a) => a.group))];
  return (
    <section className="settings-card keybinds" aria-label="Keybinds">
      <h3 className="kb-head">
        Keybinds
        {Object.keys(binds).length > 0 && (
          <button className="small" onClick={() => setSettings({ keybinds: {} })}>
            Reset all
          </button>
        )}
      </h3>
      {groups.map((g) => (
        <div key={g} className="kb-group">
          <div className="small muted settings-sub">{g}</div>
          {KEY_ACTIONS.filter((a) => a.group === g).map((a) => {
            const keys = keysFor(a.id, binds);
            const adding = isListening(a.id, null);
            return (
              <div key={a.id} className={`kb-row small${listening?.id === a.id ? ' active' : ''}`} role="group" aria-label={a.label}>
                <span className="kb-label">{a.label}</span>
                <span className="kb-keys">
                  {keys.map((k) => {
                    const on = isListening(a.id, k);
                    const also = clash.get(k)?.filter((x) => x !== a.id).map(label);
                    return (
                      <span key={k} className={`kb-key${also ? ' clash' : ''}`}>
                        <button
                          className={`kb-chip${on ? ' kb-listening' : ''}`}
                          aria-label={`Change ${k} for ${a.label}`}
                          title={also ? `Also used by: ${also.join(', ')}` : 'Click to change'}
                          onClick={() => setListening(on ? null : { id: a.id, old: k })}
                        >
                          {on ? 'Press a key…' : showCombo(k)}
                        </button>
                        {!on && (
                          <button className="kb-x" aria-label={`Remove ${k} from ${a.label}`} title="Remove this key" onClick={() => set(a.id, keys.filter((x) => x !== k))}>
                            ×
                          </button>
                        )}
                      </span>
                    );
                  })}
                  {adding && <span className="kb-chip kb-listening kb-new">Press a key…</span>}
                  {keys.length === 0 && !adding && <span className="muted kb-none">none</span>}
                </span>
                <span className="kb-tools">
                  <button className={`kb-add${adding ? ' kb-listening' : ''}`} aria-label={`Add a key for ${a.label}`} title="Add another key" onClick={() => setListening(adding ? null : { id: a.id, old: null })}>
                    +
                  </button>
                  {binds[a.id] ? (
                    <button className="kb-reset" aria-label={`Reset ${a.label}`} title={`Back to the default: ${(KEY_ACTIONS.find((d) => d.id === a.id)?.keys ?? []).map(showCombo).join(', ') || 'none'}`} onClick={() => reset(a.id)}>
                      ↺
                    </button>
                  ) : (
                    <span className="kb-reset-gap" />
                  )}
                </span>
              </div>
            );
          })}
        </div>
      ))}
      <div className="kb-group">
        <div className="small muted settings-sub">Mouse and fixed keys</div>
        {FIXED_SHORTCUTS.map(([k, what]) => (
          <div key={k} className="kb-row small fixed">
            <span className="kb-label">{what}</span>
            <span className="kb-keys">
              <kbd>{k}</kbd>
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

/**
 * A colour: the swatch opens the browser's picker, and the hex code beside it can be typed or pasted
 * (hex by default, user 2026-12-12; the browser's own picker keeps whatever mode it last used).
 */
/** Cell size (px) that fits a bag `cells` wide into a box `width` px wide (less the panel's padding), at most the normal 40. */
export function fitCellSize(width: number, cells: number): number {
  if (!(width > 0) || cells <= 0) return BASE_SIZE;
  return Math.max(16, Math.min(BASE_SIZE, Math.floor((width - 34) / cells)));
}

/** Cell size (px) for a bag box a player sized: as big as shows the bag and its storage whole. */
export function boxCellSize(w: number, h: number, across: number, down: number): number {
  if (!(w > 0) || !(h > 0) || across <= 0 || down <= 0) return BASE_SIZE;
  return Math.max(14, Math.min(BIG_SIZE, Math.floor(Math.min((w - 20) / (across + STORAGE_CELLS), h / down))));
}

/** The Build page's boxes that fold. */
const FOLDABLE = ['build', 'hero', 'pets', 'skins', 'links', 'gear', 'bag', 'items'].map((x) => `battle.${x}`);

/** The storage box beside the bag is this many cells wide. */
const STORAGE_CELLS = 3;

/**
 * Cell size (px) for the Build page on a wide window: as big as fits a frame `height` px tall and `down` cells, while
 * the bag and its storage take a bit over half of `room` (what the left column leaves); the item list keeps the rest.
 */
export function growCellSize(room: number, height: number, down: number, frame?: number): number {
  if (!(room > 0) || !(height > 0) || down <= 0) return BASE_SIZE;
  // `frame`: the bag's own width, once its border with the item list was dragged somewhere.
  const across = (frame ? frame - 24 : room * 0.55 - 70) / (8 + 2 + STORAGE_CELLS);
  return Math.max(BASE_SIZE, Math.min(BIG_SIZE, Math.floor(Math.min(across, height / down))));
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <span className="theme-color small">
      <input type="color" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} />
      <input
        className="hex-input"
        aria-label={`${label} (hex)`}
        value={text}
        spellCheck={false}
        maxLength={7}
        onChange={(e) => {
          const v = e.target.value.trim();
          setText(v);
          const hex = v.startsWith('#') ? v : `#${v}`;
          if (/^#[0-9a-f]{6}$/i.test(hex)) onChange(hex.toLowerCase());
        }}
        onBlur={() => setText(value)}
      />
      <span>{label}</span>
    </span>
  );
}

