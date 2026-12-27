/**
 * The sidebar (user, 2026-12-12), in place of the old top tabs: Profile, then one entry per game mode, each
 * opening into its own Build, Battle and Optimize pages, and a Developer entry (Item editor, Data) at the bottom.
 * The chevron on a mode turns when it's open; clicking anywhere on the row opens or closes it.
 * It also has what the top bar had (tester, 2026-12-15): the name, Tutorial, Export / Import account and Settings.
 */
import { useEffect, useState } from 'react';
import { menuIcon, navIcon } from '../assets';
import type { Section } from './BattleTab';

export type Page = 'bag' | 'battle' | 'optimize' | 'profile' | 'editor' | 'data' | 'monster';
/** Where the app is: the mode (or Profile / Developer) and the page in it. */
export type NavSection = Section | 'profile' | 'dev';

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
  page: Page;
  onGo: (section: NavSection, page: Page) => void;
  /** Shown next to Data (problems in the game data). */
  dataErrors?: number;
  tools: SideTools;
  /** Folds the sidebar away (phones: closes the menu). */
  onHide: () => void;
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

const NavIcon = ({ name }: { name: Parameters<typeof navIcon>[0] }) => <img className={`side-icon${name === 'profile' || name === 'optimize' ? ' white' : ''}`} src={navIcon(name)} alt="" aria-hidden="true" />;

/**
 * The sidebar folded away: a thin strip of its own that covers nothing, with ☰ to bring it back and the same tools.
 * Profile and every mode are one click away here too (tester, 2026-12-25: changing mode meant opening the sidebar
 * first). A mode opens on the page you're on, so Arena's Build goes to Raid's Build; its pages are under its icon.
 */
export function SideRail({ section, page, onGo, tools, onShow }: { section: NavSection; page: Page; onGo: (section: NavSection, page: Page) => void; tools: SideTools; onShow: () => void }) {
  const same = MODE_PAGES.some((p) => p.page === page) ? page : 'bag';
  return (
    <div className="side-rail" role="toolbar" aria-label="Quick controls" aria-orientation="vertical">
      <button className="menu-button" aria-label="Show sidebar" title="Show sidebar" aria-expanded={false} onClick={onShow}>
        ☰
      </button>
      <nav className="rail-nav" aria-label="Sections">
        <button className={`rail-item${section === 'profile' ? ' active' : ''}`} aria-label="Profile" title="Profile" aria-current={section === 'profile' ? 'page' : undefined} onClick={() => onGo('profile', 'profile')}>
          <NavIcon name="profile" />
        </button>
        {MODES.map((m) => {
          const here = section === m.id;
          return (
            <div key={m.id} className={`rail-mode${here ? ' current' : ''}`}>
              <button className="rail-item" aria-label={m.label} title={m.label} aria-current={here ? 'true' : undefined} onClick={() => onGo(m.id, same)}>
                <NavIcon name={m.id} />
              </button>
              {here &&
                MODE_PAGES.map((p) => (
                  <button key={p.page} className={`rail-item rail-page${page === p.page ? ' active' : ''}`} aria-label={`${m.label}: ${p.label}`} title={`${m.label}: ${p.label}`} aria-current={page === p.page ? 'page' : undefined} onClick={() => onGo(m.id, p.page)}>
                    <NavIcon name={p.page} />
                  </button>
                ))}
            </div>
          );
        })}
      </nav>
      <SideToolButtons tools={tools} small />
    </div>
  );
}

const Chevron = ({ open }: { open: boolean }) => (
  <svg className={`side-chevron${open ? ' open' : ''}`} viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
    <path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export function Sidebar({ section, page, onGo, dataErrors = 0, tools, onHide }: Props) {
  // Open groups: the current one starts open; each row toggles its own.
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
          {id !== 'dev' && id !== 'profile' && <NavIcon name={id} />}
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
    <nav className="sidebar" aria-label="Sections" data-tour="sidebar">
      <div className="side-head">
        <h1>OG Backpack Simulator</h1>
        <button className="menu-button" aria-label="Hide sidebar" title="Hide sidebar" aria-expanded onClick={onHide}>
          ☰
        </button>
      </div>
      <ul className="side-main">
        <li>
          <button className={`side-item side-profile${section === 'profile' ? ' current active' : ''}`} aria-current={section === 'profile' ? 'page' : undefined} onClick={() => onGo('profile', 'profile')}>
            <NavIcon name="profile" />
            <span className="side-label">Profile</span>
          </button>
        </li>
        {MODES.map((m) => group(m.id, m.label, MODE_PAGES))}
      </ul>
      <div className="side-bottom">
        <ul>{group('dev', 'Developer', DEV_PAGES)}</ul>
        <SideToolButtons tools={tools} />
      </div>
    </nav>
  );
}
