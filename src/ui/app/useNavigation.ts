/** Where in the app you are: the page, the game mode, the sidebar, the phone's step, and how wide the window is. */
import { useEffect, useRef, useState } from 'react';
import { puzzleSeedFromHash } from '../../engine/placement/code';
import { monsterCodeFromHash } from '../../engine/saves/monsterCode';
import type { Section } from '../state/battleKinds';
import { MODES, type NavSection, type Page } from '../components/Sidebar';
import { useLeaving } from '../leaving';
import type { Settings } from '../settings';
import { PHONE, useMedia } from '../useMedia';
import { STEPS, type StepId } from './steps';
import { remember, remembered } from '../remember';

/** Sidebar entries that aren't a game mode (Profile, Puzzle, Developer). */
const isOwnPage = (s: NavSection): s is 'profile' | 'puzzle' | 'dev' => s === 'profile' || s === 'puzzle' || s === 'dev';

const SECTION_KEY = 'og-sim/section';
const PAGE_KEY = 'og-sim/page';
const PAGES: readonly Page[] = ['bag', 'battle', 'optimize', 'profile', 'puzzle', 'editor', 'data', 'monster'];

/** A reload opens the page you were on (Discord suggestion, 2027-01-02); the first visit, the Build page. */
const lastPage = (): Page => PAGES.find((p) => p === remembered(PAGE_KEY)) ?? 'bag';

/** The menu over the page slides out before it goes; the sidebar beside the page makes room at once. */
function useMenuLeaving(shown: boolean, overPage: boolean): [boolean, boolean] {
  const [there, leaving] = useLeaving(shown);
  return overPage ? [!!there, leaving] : [shown, false];
}

export function useNavigation(settings: Settings) {
  /** A monster test link (#monster=…, posted by the Discord bot) opens the Monster builder with it. */
  const [monsterLink] = useState(() => (typeof window !== 'undefined' ? monsterCodeFromHash(window.location.hash) : null));
  /** Opened from a puzzle link (the bot's daily post): which puzzle. */
  const [puzzleLink] = useState(() => (typeof window !== 'undefined' ? puzzleSeedFromHash(window.location.hash) : null));
  const [tab, setTab] = useState<Page>(() => (monsterLink ? 'monster' : puzzleLink ? 'puzzle' : lastPage()));
  useEffect(() => remember(PAGE_KEY, tab), [tab]);
  useEffect(() => {
    // Read once: a reload shouldn't load the link over the changes made since.
    if (monsterLink || puzzleLink) window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }, [monsterLink, puzzleLink]);
  /** The sidebar's mode (or Profile / Developer) the page belongs to (user, 2026-12-12). Remembered in this browser. */
  const [section, setSectionState] = useState<NavSection>(() => {
    const v = remembered(SECTION_KEY) as NavSection | null;
    return v && [...MODES.map((m) => m.id), 'profile', 'dev'].includes(v) ? v : 'chapter';
  });
  const setSection = (v: NavSection) => {
    setSectionState(v);
    remember(SECTION_KEY, v);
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
  /** The Data tab opened from the Build tab's note: only what this build uses. */
  const [dataFocus, setDataFocus] = useState(false);
  const mobile = useMedia(PHONE);
  // Small windows (a page zoomed in): the sidebar is the thin strip, and ☰ opens it over the page.
  const small = useMedia('(max-width: 1100px)') && !mobile;
  // Three columns on the Build page (styles.css: wider than 1480px).
  const wideBuild = useMedia('(min-width: 1481px)');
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
    setTab(STEPS.find((x) => x.id === id)!.tab as Page);
    document.documentElement.scrollTop = 0;
  };
  const openProfile = () => goStep('profile');
  /** The open game mode; on Profile, Puzzle and Developer pages, the last one that was. */
  const modeSection = isOwnPage(section) ? lastMode.current : section;
  const overPage = mobile || small;
  const [sidebarShown, sidebarLeaving] = useMenuLeaving(overPage ? menuOpen : !settings.sidebarHidden, overPage);
  return {
    monsterLink, puzzleLink, tab, setTab, section, setSection, modeSection, dataFocus, setDataFocus,
    menuOpen, setMenuOpen, sidebarShown, sidebarLeaving, mobile, small, wideBuild, step, showIf, goStep, openProfile,
  };
}
export type Navigation = ReturnType<typeof useNavigation>;
