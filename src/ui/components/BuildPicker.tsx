/**
 * Saved builds: one dropdown, with a search box. The temp build is always first: a scratch build that isn't
 * in the list, kept as it's edited until it's saved under a name. Each saved build's row opens it; its white
 * pencil renames it, its green arrow saves the build being edited over it and its red bin deletes it (all ask
 * first). With "Preview bag" on, the list shows each build's bag under its name. The list opens right under its button.
 * Beside it: New build and Save (to the open build, or under a new name); under it Import and Export (build codes, 2026-11-24).
 * On a phone the name has the line to itself and every button is on the one under it (owner, 2026-12-31, about what hid the
 * name: "I'd rather just move the stuff covering it").
 */
import { matches, typing } from '../keybinds';
import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BUILD_NAME_RE, BUILD_NAME_RULE } from '../../engine/saves/names';
import { nameMatches } from '../state/browser';
import type { CodeParts } from '../../engine/saves/buildCode';
import { ExportCodeDialog, ImportCodeDialog } from './CodeDialogs';
import { Dialog } from './Dialog';
import { SearchInput } from './SearchInput';
import { useHoverClose } from '../hoverClose';
import { PHONE, useMedia } from '../useMedia';
import type { GameMode } from '../../engine/model';
import { navIcon } from '../assets';
import { MODES } from './Sidebar';
import { useCloseOutside } from '../closeOutside';

interface Props {
  builds: string[];
  /** The open build ('' = the temp build). */
  active: string;
  dirty: boolean;
  /** Save stays on even without unsaved changes (an enemy's build, which isn't tracked). */
  saveEnabled?: boolean;
  /** What's being edited, for the questions ("your build", "Raven's build"). */
  what?: string;
  /** Show each build's bag in the list. */
  previews?: boolean;
  /** More buttons at the end of the row (the Preview bag toggle, user 2026-12-13: beside the bar, not far right). */
  extraButtons?: ReactNode;
  /** The box's name, before the build list on its line. */
  label?: ReactNode;
  /** Beside Export: the bag as a picture. */
  shareButtons?: ReactNode;
  /** Buttons at the end of the second line (Arrange). */
  headButtons?: ReactNode;
  /** What changes how the list looks (names or bag pictures), beside its search box. */
  listButtons?: ReactNode;
  /** What each build has in it (gear, items, pets), for the search box. */
  contents?: Record<string, string[]>;
  /** Its keyboard shortcuts work (only the picker on screen). */
  hotkeys?: boolean;
  /** The bag picture for a build (null = the temp build). */
  renderPreview?: (name: string | null) => ReactNode;
  /** The list was opened (previews can be loaded). */
  onOpenList?: () => void;
  /** The temp build has items in it (starting over would lose them). */
  tempHasItems?: boolean;
  /** No temp build here (editing an enemy's build). */
  noTemp?: boolean;
  onLoad: (name: string) => void;
  onOpenTemp?: () => void;
  /** The game mode each build was made for (none = any mode), and the mode that's open: its builds come first. */
  modes?: Record<string, GameMode>;
  mode?: GameMode;
  /** Save what's being edited as this name (new or over an existing build); false = it couldn't be saved. */
  onSave: (name: string, mode?: GameMode | null) => void | boolean | Promise<void | boolean>;
  onRename?: (from: string, to: string, mode: GameMode | null) => void;
  onDelete: (name: string) => void;
  onNew: () => void;
  /** New build as a copy of this one, unsaved changes included (user, 2026-11-06); it goes in the temp build. */
  onCopy?: () => void;
  /** Open a pasted build code (useAccount: also make its full profile mine). */
  onImportCode: (code: string, useAccount: boolean) => void;
  /** Read the bag from a screenshot (a picture already pasted, or none yet). */
  onScreenshot?: (picture: Blob | null) => void;
  /** The open build as a code with these parts (and the full profile). */
  makeCode: (parts: CodeParts, withAccount: boolean) => string;
  /** The bag as a PNG, for Export's "Picture of the bag". */
  bagImage?: () => Promise<Blob>;
  /** Export can add the full profile (my own build, not an enemy's). */
  allowAccount?: boolean;
}

type Ask =
  | { kind: 'load'; name: string | null }
  | { kind: 'overwrite'; name: string }
  | { kind: 'delete'; name: string }
  | { kind: 'rename'; name: string }
  | { kind: 'save' }
  /** Save under a new name; `then` runs once it's saved (opening another build after saving this one). */
  | { kind: 'name'; then?: () => void }
  | { kind: 'new' }
  | { kind: 'import' }
  /** A code to open once unsaved changes are dealt with. */
  | { kind: 'import-leave'; code: string; useAccount: boolean }
  | { kind: 'export' };

const DownloadIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
    <path d="M5 20h14v-2H5v2zM19 9h-4V3H9v6H5l7 7 7-7z" fill="currentColor" />
  </svg>
);
/** Into the tray (Import) or out of it (Export). */
const TrayIcon = ({ dir }: { dir: 'in' | 'out' }) => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" />
    <path d={dir === 'in' ? 'M12 3.5v11.5M7.5 10.8L12 15l4.5-4.2' : 'M12 15V3.5M7.5 7.7L12 3.5l4.5 4.2'} />
  </svg>
);
const PlusIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round">
    <path d="M12 5v14M5 12h14" />
  </svg>
);
export const TrashIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
    <path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z" fill="currentColor" />
  </svg>
);
const PencilIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
    <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 000-1.41l-2.34-2.34a1 1 0 00-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z" fill="currentColor" />
  </svg>
);

/** A name typed in a dialog: allowed characters, and whether another build has it. */
function NameField({ value, onChange, onEnter, taken }: { value: string; onChange: (v: string) => void; onEnter: () => void; taken: boolean }) {
  const ok = BUILD_NAME_RE.test(value.trim());
  return (
    <>
      <label className="small">
        Name{' '}
        <input
          aria-label="Build name"
          value={value}
          autoFocus
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && ok && onEnter()}
          placeholder="e.g. trixie burn"
          style={{ width: '100%' }}
        />
      </label>
      {!ok && value.trim() !== '' && <div className="field-error">Use {BUILD_NAME_RULE}.</div>}
      {taken && <div className="field-warn">A build called "{value.trim()}" exists: saving replaces it.</div>}
    </>
  );
}

/** Which game mode a build is for: its builds come first in the list while that mode is open (Discord suggestion, 2026-12-27). */
function ModeField({ value, onChange }: { value: GameMode | null; onChange: (m: GameMode | null) => void }) {
  return (
    <div className="build-mode">
      <div className="small">Made for</div>
      <div className="build-mode-picks" role="radiogroup" aria-label="Made for">
        <button className={`small${value === null ? ' active' : ''}`} role="radio" aria-checked={value === null} onClick={() => onChange(null)}>
          Any mode
        </button>
        {MODES.map((m) => (
          <button key={m.id} className={`small${value === m.id ? ' active' : ''}`} role="radio" aria-checked={value === m.id} onClick={() => onChange(m.id)}>
            <img src={navIcon(m.id)} alt="" aria-hidden="true" />
            {m.label}
          </button>
        ))}
      </div>
      <div className="small muted">In that mode it comes first in your build list.</div>
    </div>
  );
}

/** Room left between the list and the window's edge, and how wide one bag picture is with the space beside it. */
const EDGE = 12;
const CARD = 210;

/**
 * The open list stays inside the window: under its button, as wide as `cards` bag pictures need (0: names only, sized by the
 * styles), ending before the window's right edge and bottom. On a phone the page behind it stands still (Discord suggestions, 2026-12-31).
 */
function useListPlace(open: boolean, line: { current: HTMLElement | null }, cards: number, phone: boolean): CSSProperties | undefined {
  const [style, setStyle] = useState<CSSProperties>();
  useLayoutEffect(() => {
    const el = line.current;
    if (!open || !el) return;
    const bottom = () => (phone ? (document.querySelector('.step-nav')?.getBoundingClientRect().top ?? innerHeight) : innerHeight) - EDGE;
    if (phone && bottom() - el.getBoundingClientRect().bottom < 260) el.scrollIntoView?.({ block: 'start' });
    const place = () => {
      const at = el.getBoundingClientRect();
      const full = document.documentElement.clientWidth || innerWidth;
      const field = el.querySelector('.picker-button')!.getBoundingClientRect();
      const width = Math.min(cards * CARD + 2 * EDGE, 1600, Math.max(full - EDGE - field.left, Math.min(560, full - 2 * EDGE)));
      const under = (w: number) => ({ width: w, left: Math.min(field.left, full - EDGE - w) - at.left });
      setStyle({
        maxHeight: Math.max(200, Math.min(bottom() - at.bottom, cards ? 0.8 * innerHeight : 460)),
        // Right under the field: as wide as it, or wider for the bag pictures (Discord suggestion, 2027-01-02). Phones: the whole line.
        ...(phone ? {} : under(Math.max(cards ? width : 320, field.width))),
      });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open, cards, phone, line]);
  useEffect(() => {
    if (!open || !phone) return;
    const root = document.documentElement;
    const was = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => void (root.style.overflow = was);
  }, [open, phone]);
  return style;
}

export function BuildPicker(p: Props) {
  const { builds, active, dirty, saveEnabled = false, what = 'your build', previews = false } = p;
  const [open, setOpen] = useState(false);
  const hover = useHoverClose(open, () => setOpen(false));
  const [ask, setAsk] = useState<Ask | null>(null);
  const [newName, setNewName] = useState('');
  const [query, setQuery] = useState('');
  /** The game mode chosen in the name question. */
  const [newMode, setNewMode] = useState<GameMode | null>(null);
  const modeOf = (b: string) => p.modes?.[b] ?? null;
  const askName = (then?: () => void) => {
    setNewMode(p.mode ?? null);
    setAsk({ kind: 'name', ...(then ? { then } : {}) });
  };
  const box = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const phone = useMedia(PHONE);
  const listStyle = useListPlace(open, line, previews ? builds.length + 1 : 0, phone);
  const isTemp = !active && !p.noTemp;
  /** A copy needs a build to copy (the temp build would only copy itself). */
  const canCopy = !!p.onCopy && !!active && !p.noTemp;
  const askNew = () => {
    setAsk({ kind: 'new' });
  };

  // Save / New build / Import / Export from the keyboard (Settings › Keybinds, user 2026-12-13).
  const hot = useRef<() => Record<string, () => void>>(() => ({}));
  hot.current = () => ({
    'build.save': () => (active && !dirty && !saveEnabled ? undefined : (active ? setAsk({ kind: 'save' }) : askName())),
    'build.new': () => (dirty || (isTemp && p.tempHasItems) || canCopy ? askNew() : p.onNew()),
    'build.import': () => setAsk({ kind: 'import' }),
    'build.export': () => setAsk({ kind: 'export' }),
  });
  useEffect(() => {
    if (!p.hotkeys) return;
    const onDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || typing(e) || document.querySelector('.dialog-backdrop')) return;
      const acts = hot.current();
      const id = Object.keys(acts).find((k) => matches(k, e));
      if (!id) return;
      e.preventDefault();
      acts[id]!();
    };
    window.addEventListener('keydown', onDown);
    return () => window.removeEventListener('keydown', onDown);
  }, [p.hotkeys]);

  useEffect(() => {
    if (open) p.onOpenList?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useCloseOutside(open, box, setOpen);

  const done = () => {
    setAsk(null);
    setNewName('');
  };
  const unsaved = active ? `"${active}" has unsaved changes.` : 'The temp build has changes you haven\'t saved.';
  const taken = (name: string, except?: string) => builds.some((b) => b !== except && b.toLowerCase() === name.trim().toLowerCase());
  const nameOk = BUILD_NAME_RE.test(newName.trim());
  const canRename = (from: string) => nameOk && (newName.trim() !== from || newMode !== modeOf(from)) && !taken(newName, from);
  const rename = (from: string) => {
    p.onRename?.(from, newName.trim(), newMode);
    done();
  };

  /**
   * Save what's being edited first, then go on (user, 2026-10-20: the main choice when changes would be lost):
   * a saved build is saved over, the temp build asks for a name. Nothing goes on if saving fails.
   */
  const saveThen = async (then: () => void) => {
    if (!active) {
      setNewName('');
      askName(then);
      return;
    }
    done();
    if ((await p.onSave(active)) !== false) then();
  };
  const saveAs = async (name: string, then?: () => void) => {
    done();
    if ((await p.onSave(name, newMode)) !== false) then?.();
  };
  /** The main choice and the one that loses the changes, for a question about going somewhere else ("open", "start"). */
  const leaveActions = (go: () => void, verb: string) => [
    { label: `Save and ${verb}${active ? '' : '…'}`, kind: 'go' as const, onClick: () => void saveThen(go) },
    { label: `${verb[0]!.toUpperCase()}${verb.slice(1)} without saving`, kind: 'danger' as const, onClick: () => (go(), done()) },
  ];

  /** Open a saved build (name) or the temp build (null), asking first if unsaved changes would be lost. */
  const pick = (name: string | null) => {
    setOpen(false);
    if (name === (active || null)) return;
    if (dirty) setAsk({ kind: 'load', name });
    else if (name === null) p.onOpenTemp?.();
    else p.onLoad(name);
  };
  const q = query.trim().toLowerCase();
  // By its name, or by the gear, items and pets in it (Discord suggestion, 2026-12-28); short names work ("pf").
  const holds = (b: string) => (q.length < 2 ? undefined : p.contents?.[b]?.find((x) => nameMatches(x, q)));
  const found = builds.filter((b) => nameMatches(b, q) || holds(b));
  /** What a build was found by, when it isn't its name. */
  const foundBy = (b: string) => (q && !nameMatches(b, q) ? <span className="picker-has small muted">{holds(b)}</span> : null);
  // This mode's builds first (Discord suggestion, 2026-12-27), then each other mode's under its own heading (2026-12-31), then the rest.
  const groups = [...[...MODES].sort((a, b) => Number(b.id === p.mode) - Number(a.id === p.mode)).map((m) => m.id), null]
    .map((mode) => ({ mode, names: found.filter((b) => modeOf(b) === mode) }))
    .filter((g) => g.names.length > 0);
  const modeMark = (b: string) => {
    const m = MODES.find((x) => x.id === modeOf(b));
    return m && <img className="picker-mode" src={navIcon(m.id)} alt={m.label} title={`Made for ${m.label}`} />;
  };
  const showTemp = !p.noTemp && nameMatches('Temp build', q);

  const icons = (b: string) => (
    <span className="picker-icons">
      {p.onRename && (
        <button
          className="icon-button rename"
          aria-label={`Rename ${b}`}
          title={`Rename "${b}" or change its game mode`}
          onClick={() => {
            setOpen(false);
            setNewName(b);
            setNewMode(modeOf(b));
            setAsk({ kind: 'rename', name: b });
          }}
        >
          <PencilIcon />
        </button>
      )}
      <button
        className="icon-button save-over"
        aria-label={`Save over ${b}`}
        title={`Save ${what} over "${b}"`}
        onClick={() => {
          setOpen(false);
          setAsk({ kind: 'overwrite', name: b });
        }}
      >
        <DownloadIcon />
      </button>
      <button
        className="icon-button delete"
        aria-label={`Delete ${b}`}
        title={`Delete "${b}"`}
        onClick={() => {
          setOpen(false);
          setAsk({ kind: 'delete', name: b });
        }}
      >
        <TrashIcon />
      </button>
    </span>
  );

  const headed = (g: (typeof groups)[number]) => groups.length > 1 || !!g.mode;
  const list = (
    <div className={`picker-list${previews ? ' previews' : ''}`} role="listbox" aria-label="Saved builds" style={listStyle}>
      <div className="picker-top">
        <SearchInput className="picker-search" placeholder="Name, gear or item…" title="Finds builds by their name, hero, gear, items and pets" aria-label="Search builds" value={query} autoFocus onChange={(e) => setQuery(e.target.value)} />
        {p.listButtons}
      </div>
      <div className="picker-items">
        {showTemp &&
          (previews ? (
            <div className="picker-group">
              {/* Level with the cards that have a heading. */}
              {groups.some(headed) && <div className="picker-heading small blank" aria-hidden="true">&nbsp;</div>}
              <div className={`picker-card temp${isTemp ? ' current' : ''}`} role="option" aria-selected={isTemp}>
                <div className="picker-caption">
                  <button className="picker-name" onClick={() => pick(null)} title="Open the temp build">
                    Temp build
                  </button>
                </div>
                <button className="picker-preview" onClick={() => pick(null)} aria-label="Open the temp build" tabIndex={-1}>
                  {p.renderPreview?.(null)}
                </button>
              </div>
            </div>
          ) : (
            <div className={`picker-row temp${isTemp ? ' current' : ''}`} role="option" aria-selected={isTemp}>
              <button className="picker-name" onClick={() => pick(null)} title="A scratch build for trying things out: not in your list, kept until you save it or start over">
                Temp build <span className="small muted">not in your list</span>
              </button>
            </div>
          ))}
        {builds.length === 0 && <div className="small muted" style={{ padding: 8 }}>No saved builds yet: save the temp build to start your list.</div>}
        {builds.length > 0 && found.length === 0 && <div className="small muted" style={{ padding: 8 }}>No build matches "{query}".</div>}
        {groups.map((g) => (
          <div className="picker-group" key={g.mode ?? 'any'}>
            {headed(g) && <div className="picker-heading small muted">{g.mode ? `Made for ${MODES.find((m) => m.id === g.mode)!.label}` : 'Any mode'}</div>}
            {g.names.map((b) =>
              previews ? (
                <div key={b} className={`picker-card${b === active ? ' current' : ''}`} role="option" aria-selected={b === active}>
                  <button className="picker-name" onClick={() => pick(b)} title={`Open "${b}"`}>
                    {b}
                  </button>
                  <div className="picker-caption">
                    {modeMark(b)}
                    {icons(b)}
                  </div>
                  <button className="picker-preview" onClick={() => pick(b)} aria-label={`Open ${b}`} tabIndex={-1}>
                    {p.renderPreview?.(b)}
                  </button>
                </div>
              ) : (
                <div key={b} className={`picker-row${b === active ? ' current' : ''}`} role="option" aria-selected={b === active}>
                  {modeMark(b)}
                  <button className="picker-name" onClick={() => pick(b)} title={`Open "${b}"`}>
                    {b}
                    {foundBy(b)}
                  </button>
                  {icons(b)}
                </div>
              ),
            )}
          </div>
        ))}
      </div>
    </div>
  );
  /* New build and Save beside the list; pictures for New build, Import and Export (Discord suggestion, 2026-12-29). */
  const newButton = (
    <button
      className="bar-icon"
      aria-label="New build"
      onClick={() => (dirty || (isTemp && p.tempHasItems) || canCopy ? askNew() : p.onNew())}
      title="New build: start over in the temp build, with the same hero, gear, pets and skins"
    >
      <PlusIcon />
    </button>
  );
  const saveButton = (
    <button
      className="primary picker-save"
      disabled={!!active && !dirty && !saveEnabled}
      onClick={() => (active ? setAsk({ kind: 'save' }) : askName())}
      title={active ? `Save the changes to "${active}"` : 'Save the temp build under a name (it joins your list)'}
    >
      Save
    </button>
  );

  return (
    <div className="build-picker" ref={box} {...hover}>
      {/* Line 1: the box's name, the build list, New and Save; line 2: Import, Export, the bag as a picture, then the box's own buttons.
          Phones: New and Save are on line 2. */}
      <div className="row picker-bar picker-line" ref={line}>
        {p.label && <h2 className={`picker-label${p.noTemp ? ' whose' : ''}`} title={typeof p.label === 'string' ? p.label : undefined}>{p.label}</h2>}
        <button className="picker-button" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)} title="Open, rename, save over or delete a saved build">
          <span className="name">{active || (p.noTemp ? 'Not saved' : 'Temp build')}</span>
          {/* Only the dot: words beside the name hid it (Discord suggestion, 2026-12-31). */}
          {dirty && <span className="unsaved" role="img" aria-label="Unsaved changes" title="Unsaved changes (kept in this browser until you save)">●</span>}
          <span aria-hidden="true">▾</span>
        </button>
        {!phone && newButton}
        {!phone && saveButton}
        {open && list}
      </div>
      <div className="row picker-bar picker-actions">
        {phone && newButton}
        <button className="bar-icon" aria-label="Import" onClick={() => setAsk({ kind: 'import' })} title={`Import: ${p.onScreenshot ? 'a build code someone shared, or a game screenshot' : 'a build code someone shared'}`}>
          <TrayIcon dir="in" />
        </button>
        <button className="bar-icon" aria-label="Export" onClick={() => setAsk({ kind: 'export' })} title="Export: this build as a short code to copy and share">
          <TrayIcon dir="out" />
        </button>
        {p.shareButtons}
        {phone && saveButton}
        {p.headButtons}
        {p.extraButtons}
      </div>
      {ask?.kind === 'load' && (
        <Dialog
          title={ask.name === null ? 'Open the temp build?' : `Open "${ask.name}"?`}
          onCancel={done}
          actions={leaveActions(() => (ask.name === null ? p.onOpenTemp?.() : p.onLoad(ask.name)), 'open')}
        >
          <p>{unsaved}</p>
        </Dialog>
      )}
      {ask?.kind === 'new' && (
        <Dialog
          title="Start a new build?"
          onCancel={done}
          // Cancel, copy, red, green (owner, 2026-12-28); a copy loses nothing: the saved build stays as it was saved.
          actions={[
            ...(dirty ? leaveActions(p.onNew, 'start') : [{ label: 'Start new build', kind: 'go' as const, onClick: () => (p.onNew(), done()) }]),
            ...(canCopy ? [{ label: 'Copy this build', onClick: () => (p.onCopy!(), done()) }] : []),
          ]}
        >
          <p>
            Your hero, gear, pets and skins stay as they are. The bag starts with your gear{canCopy ? ', or as a copy of this one' : ''}.
            {dirty ? ` ${unsaved}` : isTemp && p.tempHasItems ? ' What the temp build has now is replaced.' : ''}
          </p>
        </Dialog>
      )}
      {ask?.kind === 'import' && (
        <ImportCodeDialog
          title="Import a build"
          allowAccount={!!p.allowAccount}
          note={dirty ? `It opens in place of ${active ? `"${active}"` : 'the temp build'}; you'll be asked about your unsaved changes first.` : `It opens in place of ${active ? `"${active}"` : 'the temp build'} (save it to keep it).`}
          onClose={done}
          onScreenshot={
            p.onScreenshot &&
            ((picture) => {
              done();
              p.onScreenshot!(picture);
            })
          }
          onImport={(code, useAccount) => (dirty ? setAsk({ kind: 'import-leave', code, useAccount }) : (p.onImportCode(code, useAccount), done()))}
        />
      )}
      {ask?.kind === 'import-leave' && (
        <Dialog title="Import the build code?" onCancel={done} actions={leaveActions(() => p.onImportCode(ask.code, ask.useAccount), 'import')}>
          <p>{unsaved}</p>
        </Dialog>
      )}
      {ask?.kind === 'export' && <ExportCodeDialog title={`Export ${active ? `"${active}"` : 'the temp build'}`} makeCode={p.makeCode} allowAccount={!!p.allowAccount} onClose={done} {...(p.bagImage ? { bagImage: { make: p.bagImage, filename: `${(active || 'temp-build').replace(/[^\w-]+/g, '_')}-bag.png` } } : {})} />}
      {ask?.kind === 'save' && (
        <Dialog title={`Save "${active}"?`} onCancel={done} actions={[{ label: 'Save', kind: 'primary', onClick: () => (p.onSave(active), done()) }]}>
          <p>This replaces the saved "{active}" with {what} as it is now.</p>
        </Dialog>
      )}
      {ask?.kind === 'overwrite' && (
        <Dialog title={`Save over "${ask.name}"?`} onCancel={done} actions={[{ label: 'Save over it', kind: 'primary', onClick: () => (p.onSave(ask.name), done()) }]}>
          <p>
            The saved build "{ask.name}" is replaced by {what}
            {active && active !== ask.name ? ` ("${active}")` : isTemp ? ' (the temp build)' : ''}. This can't be undone.
          </p>
        </Dialog>
      )}
      {ask?.kind === 'delete' && (
        <Dialog title={`Delete "${ask.name}"?`} onCancel={done} actions={[{ label: 'Delete', kind: 'danger', onClick: () => (p.onDelete(ask.name), done()) }]}>
          <p>The saved build "{ask.name}" is deleted. This can't be undone (an account export keeps a copy).</p>
        </Dialog>
      )}
      {ask?.kind === 'rename' && (
        <Dialog
          title={`Rename "${ask.name}"`}
          onCancel={done}
          actions={[
            {
              label: newName.trim() === ask.name && newMode !== modeOf(ask.name) ? 'Save' : 'Rename',
              kind: 'primary',
              disabled: !canRename(ask.name),
              onClick: () => rename(ask.name),
            },
          ]}
        >
          <NameField value={newName} onChange={setNewName} taken={false} onEnter={() => canRename(ask.name) && rename(ask.name)} />
          <ModeField value={newMode} onChange={setNewMode} />
          {taken(newName, ask.name) && <div className="field-error">A build called "{newName.trim()}" exists already.</div>}
        </Dialog>
      )}
      {ask?.kind === 'name' && (
        <Dialog
          title={isTemp ? 'Save the temp build' : 'Save as a new build'}
          onCancel={done}
          actions={[{ label: taken(newName) ? 'Save over it' : 'Save', kind: 'primary', disabled: !nameOk, onClick: () => void saveAs(newName.trim(), ask.then) }]}
        >
          <NameField value={newName} onChange={setNewName} taken={taken(newName)} onEnter={() => void saveAs(newName.trim(), ask.then)} />
          <ModeField value={newMode} onChange={setNewMode} />
          {isTemp && <div className="small muted">It joins your saved builds; the temp build starts empty again.</div>}
        </Dialog>
      )}
    </div>
  );
}
