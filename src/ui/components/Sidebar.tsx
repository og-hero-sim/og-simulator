/**
 * The sidebar (user, 2026-12-12), in place of the old top tabs: the pages (Profile, Build, Battle, Optimize), under them
 * the game modes (Discord suggestion, 2026-12-28: the pages change what's on screen, so they go together at the top), and a Developer entry (Item editor, Data) at the bottom, which opens and closes.
 * It also has what the top bar had (tester, 2026-12-15): the name, Tutorial, Export / Import account and Settings.
 */
import { type ReactNode, useEffect, useState } from 'react';
import { menuIcon, navIcon } from '../assets';
import type { Section } from './BattleTab';
import { SlideList } from './SlideList';

export type Page = 'bag' | 'battle' | 'optimize' | 'profile' | 'puzzle' | 'editor' | 'data' | 'monster';
/** Where the app is: the mode (or Profile / Puzzle / Developer) and the page in it. */
export type NavSection = Section | 'profile' | 'puzzle' | 'dev';

export const MODES: { id: Section; label: string }[] = [
  { id: 'chapter', label: 'Chapters' },
  { id: 'arena', label: 'Arena' },
  { id: 'raid', label: 'Raid' },
  { id: 'endless', label: 'Endless Tower' },
  { id: 'double_up', label: 'Double Up' },
  { id: 'testing', label: 'Testing' },
];
const MODE_PAGES: { page: 'bag' | 'battle' | 'optimize'; label: string }[] = [
  { page: 'bag', label: 'Build' },
  { page: 'battle', label: 'Battle' },
  { page: 'optimize', label: 'Optimize' },
];
const DEV_PAGES: { page: Page; label: string }[] = [
  { page: 'editor', label: 'Item editor' },
  // A dev tool for now (user, 2026-12-12): monsters mostly come in as screenshots; this builds one and reads codes.
  { page: 'monster', label: 'Monster builder' },
  { page: 'data', label: 'Data' },
];

interface Props {
  section: NavSection;
  /** The mode that is open, or the last one from Profile and Developer. */
  mode: Section;
  /** Off: the mode and page lists are on the page instead (Settings). */
  lists?: boolean;
  page: Page;
  onGo: (section: NavSection, page: Page) => void;
  /** Shown next to Data (problems in the game data). */
  dataErrors?: number;
  tools: SideTools;
  /** The day of the last update ("2026-12-28"). */
  version?: string | null;
  /** The number of this version (47), the same as in its patch notes. */
  versionNumber?: number | null;
  /** Folds the sidebar away (phones: closes the menu). */
  onHide: () => void;
  /** The name: what this site is (the landing page). */
  onAbout?: () => void;
  /** On its way out (the menu over the page). */
  leaving?: boolean;
}

export interface SideTools {
  /** Left out while the welcome box offers the tour itself. */
  onTutorial?: () => void;
  onExport: () => void;
  exportTitle: string;
  onImport: (file: File) => void;
  onSettings: () => void;
}

const ToolIcon = ({ name }: { name: Parameters<typeof menuIcon>[0] }) => <img className="side-icon" src={menuIcon(name)} alt="" aria-hidden="true" />;

/** Tutorial, Export / Import account and Settings: with their names in the sidebar, pictures only in the thin strip. */
export function SideToolButtons({ tools: t, small = false }: { tools: SideTools; small?: boolean }) {
  const label = (text: string) => (small ? null : <span className="side-label">{text}</span>);
  return (
    <div className={`side-tools${small ? ' small' : ''}`}>
      {t.onTutorial && (
        <button className="side-item side-tool" data-tour="sidebar.tutorial" aria-label="Tutorial" title="A guided tour of every part of the simulator" onClick={t.onTutorial}>
          <ToolIcon name="Collection" />
          {label('Tutorial')}
        </button>
      )}
      <div className="side-account" data-tour="sidebar.account">
        <button className="side-item side-tool" aria-label="Export account" title={t.exportTitle} onClick={t.onExport}>
          <ToolIcon name="MailBig(Close)" />
          {label('Export account')}
        </button>
        <label className="side-item side-tool" title="Import account: load an account export (.zip) or a profile.yaml">
          <input
            type="file"
            accept=".zip,.yaml,.yml"
            aria-label="Import account"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) t.onImport(f);
              e.target.value = '';
            }}
          />
          <ToolIcon name="MailBig(Open)" />
          {label('Import account')}
        </label>
      </div>
      {/* The tour's settings step looks for this name. */}
      <button className="side-item side-tool" data-tour="topbar.settings" aria-label="Settings" title="Settings" onClick={t.onSettings}>
        <ToolIcon name="Setting" />
        {label('Settings')}
      </button>
    </div>
  );
}

/** `white`: drawn in white only; `dark-on`: black on the gold pill, where its own gold can't be seen. */
const NavIcon = ({ name }: { name: Parameters<typeof navIcon>[0] }) => <img className={`side-icon${name === 'profile' || name === 'optimize' ? ' white' : name === 'battle' ? ' dark-on' : name === 'double_up' ? ' pale' : ''}`} src={navIcon(name)} alt="" aria-hidden="true" />;

const MODE_ITEMS = MODES.map((m) => ({ ...m, icon: <NavIcon name={m.id} /> }));
type ListedPage = 'profile' | 'bag' | 'battle' | 'optimize' | 'puzzle';
const PAGE_ITEMS: { id: ListedPage; label: string; icon: ReactNode }[] = MODE_PAGES.map((p) => ({ id: p.page, label: p.label, icon: <NavIcon name={p.page} /> }));
const PROFILE_ITEM = [{ id: 'profile' as ListedPage, label: 'Profile', icon: <NavIcon name="profile" /> }];
/** Placement puzzles: a page of its own, for no mode (players' idea, 2026-12-29). */
const PUZZLE_ITEM = [{ id: 'puzzle' as ListedPage, label: 'Puzzle', icon: <NavIcon name="puzzle" /> }];
const ALL_PAGES = [...PROFILE_ITEM, ...PAGE_ITEMS, ...PUZZLE_ITEM];
const OWN_PAGES = [...PROFILE_ITEM, ...PUZZLE_ITEM];
const isMode = (s: NavSection): s is Section => s !== 'profile' && s !== 'puzzle' && s !== 'dev';

/** Profile, the open mode's pages and Puzzle, one list; `profileOnly`: the others are on the page itself (Settings). */
function PageList({ section, mode, page, onGo, small = false, profileOnly = false }: { section: NavSection; mode: Section; page: Page; onGo: (section: NavSection, page: Page) => void; small?: boolean; profileOnly?: boolean }) {
  const here: ListedPage | null = section === 'profile' || section === 'puzzle' ? section : isMode(section) && !profileOnly ? (page as ListedPage) : null;
  return <SlideList label="Pages" className="page-list" items={profileOnly ? OWN_PAGES : ALL_PAGES} value={here} current="page" onPick={(p) => (p === 'profile' || p === 'puzzle' ? onGo(p, p) : onGo(isMode(section) ? section : mode, p))} small={small} />;
}

/**
 * Two lists: which mode, and which page of it (Discord suggestion, 2026-12-27: Build, Battle and Optimize were listed
 * again under every mode). A mode opens on the page you're on, so Arena's Build goes to Raid's Build. In the sidebar,
 * in the thin strip, and with a setting on the page itself (`across`).
 */
export function ModeAndPage({ section, mode, page, onGo, small = false, across = false }: { section: NavSection; mode: Section; page: Page; onGo: (section: NavSection, page: Page) => void; small?: boolean; across?: boolean }) {
  const open = isMode(section);
  const here = open ? (page as 'bag' | 'battle' | 'optimize') : null;
  const modes = <SlideList label="Game mode" className="mode-list" items={MODE_ITEMS} value={open ? section : mode} idle={!open} onPick={(m) => onGo(m, here ?? 'bag')} small={small} across={across} />;
  // On the page itself, Profile stays in the sidebar.
  if (across)
    return (
      <>
        {modes}
        <SlideList label="Pages" className="page-list" items={PAGE_ITEMS} value={here} current="page" onPick={(p) => onGo(open ? section : mode, p)} across />
      </>
    );
  return (
    <>
      <PageList section={section} mode={mode} page={page} onGo={onGo} small={small} />
      {modes}
    </>
  );
}

/** The sidebar folded away: a thin strip of its own that covers nothing, with ☰ to bring it back, the same lists and the same tools. */
export function SideRail({ section, mode, page, onGo, tools, onShow, lists = true }: { section: NavSection; mode: Section; page: Page; onGo: (section: NavSection, page: Page) => void; tools: SideTools; onShow: () => void; lists?: boolean }) {
  return (
    <div className="side-rail" role="toolbar" aria-label="Quick controls" aria-orientation="vertical">
      <button className="menu-button" aria-label="Show sidebar" title="Show sidebar" aria-expanded={false} onClick={onShow}>
        ☰
      </button>
      <nav className="rail-nav" aria-label="Sections">
        {lists ? <ModeAndPage section={section} mode={mode} page={page} onGo={onGo} small /> : <PageList section={section} mode={mode} page={page} onGo={onGo} small profileOnly />}
      </nav>
      <SideToolButtons tools={tools} small />
    </div>
  );
}

declare const __LAST_CHANGE__: string | undefined;
/** The day this version is from, filled in when the site is built ("2026-12-28"); tests have none. */
const LAST_CHANGE = typeof __LAST_CHANGE__ === 'string' ? __LAST_CHANGE__ : null;
declare const __VERSION_NUMBER__: number | null | undefined;
/** This version's number, the same as in its patch notes (tools/discord-patch-notes.ts); null when the build couldn't count it. */
const VERSION_NUMBER = typeof __VERSION_NUMBER__ === 'number' ? __VERSION_NUMBER__ : null;
/** "28 Dec 2026", the same for everyone (no time zone moves it to another day). */
export const versionText = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

const Chevron = ({ open }: { open: boolean }) => (
  <svg className={`side-chevron${open ? ' open' : ''}`} viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
    <path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export function Sidebar({ section, mode, page, onGo, dataErrors = 0, tools, onHide, onAbout, leaving = false, lists = true, version = LAST_CHANGE, versionNumber = VERSION_NUMBER }: Props) {
  // Developer opens into its pages; it starts open when one of them is shown.
  const [open, setOpen] = useState<Set<NavSection>>(() => new Set([section]));
  // A page opened some other way (the tour, a link to the Data page) opens its group.
  useEffect(() => setOpen((o) => (o.has(section) ? o : new Set([...o, section]))), [section]);
  const toggle = (s: NavSection) =>
    setOpen((o) => {
      const n = new Set(o);
      if (n.has(s)) n.delete(s);
      else n.add(s);
      return n;
    });
  const group = (id: NavSection, label: string, pages: { page: Page; label: string }[]) => {
    const isOpen = open.has(id);
    return (
      <li key={id}>
        <button className={`side-item${section === id ? ' current' : ''}`} aria-expanded={isOpen} onClick={() => toggle(id)}>
          <span className="side-label">{label}</span>
          <Chevron open={isOpen} />
        </button>
        {isOpen && (
          <ul className="side-pages" aria-label={`${label} pages`}>
            {pages.map((p) => {
              const here = section === id && page === p.page;
              return (
                <li key={p.page}>
                  <button className={`side-page${here ? ' active' : ''}`} aria-current={here ? 'page' : undefined} onClick={() => onGo(id, p.page)}>
                    {p.label}
                    {p.page === 'data' && dataErrors > 0 && <span className="badge err">{dataErrors}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </li>
    );
  };
  return (
    <nav className={`sidebar${leaving ? ' leaving' : ''}`} aria-label="Sections" data-tour="sidebar">
      <div className="side-head">
        <h1>
          <button className="side-name" title="What this is" onClick={onAbout}>
            OG Backpack Simulator
          </button>
        </h1>
        <button className="menu-button" aria-label="Hide sidebar" title="Hide sidebar" aria-expanded onClick={onHide}>
          ☰
        </button>
      </div>
      <div className="side-lists">
        {lists ? <ModeAndPage section={section} mode={mode} page={page} onGo={onGo} /> : <PageList section={section} mode={mode} page={page} onGo={onGo} profileOnly />}
      </div>
      <div className="side-bottom">
        <ul>{group('dev', 'Developer', DEV_PAGES)}</ul>
        <SideToolButtons tools={tools} />
        {version && (
          <div className="side-version small muted" title={`${versionNumber ? 'The version and the day' : 'The day'} of the simulator's last update. If it's older than the newest patch notes, reload the page.`}>
            {versionNumber ? `v${versionNumber} · ` : ''}Updated {versionText(version)}
          </div>
        )}
      </div>
    </nav>
  );
}
