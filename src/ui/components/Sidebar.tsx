/**
 * The sidebar (user, 2026-12-12), in place of the old top tabs: Profile, then one entry per game mode, each
 * opening into its own Build, Battle and Optimize pages, and a Developer entry (Item editor, Data) at the bottom.
 * The chevron on a mode turns when it's open; clicking anywhere on the row opens or closes it.
 */
import { useEffect, useState } from 'react';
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
const MODE_PAGES: { page: Page; label: string }[] = [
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
}

const Chevron = ({ open }: { open: boolean }) => (
  <svg className={`side-chevron${open ? ' open' : ''}`} viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
    <path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export function Sidebar({ section, page, onGo, dataErrors = 0 }: Props) {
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
      <ul>
        <li>
          <button className={`side-item side-profile${section === 'profile' ? ' current active' : ''}`} aria-current={section === 'profile' ? 'page' : undefined} onClick={() => onGo('profile', 'profile')}>
            <span className="side-label">Profile</span>
          </button>
        </li>
        {MODES.map((m) => group(m.id, m.label, MODE_PAGES))}
      </ul>
      <ul className="side-bottom">{group('dev', 'Developer', DEV_PAGES)}</ul>
    </nav>
  );
}
