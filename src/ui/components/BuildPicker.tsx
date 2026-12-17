/**
 * Saved builds: one dropdown, with a search box. The temp build is always first: a scratch build that isn't
 * in the list, kept as it's edited until it's saved under a name. Each saved build's row opens it; its white
 * pencil renames it, its green arrow saves the build being edited over it and its red bin deletes it (all ask
 * first). With "Preview bag" on, the list shows each build's bag under its name, 3 to a row.
 * Beside it: Save (to the open build, or under a new name), New build, Import and Export (build codes, 2026-11-24).
 */
import { matches, typing } from '../keybinds';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { BUILD_NAME_RE, BUILD_NAME_RULE } from '../../engine/saves/names';
import { nameMatches } from '../state/browser';
import type { CodeParts } from '../../engine/saves/buildCode';
import { ExportCodeDialog, ImportCodeDialog } from './CodeDialogs';
import { Dialog } from './Dialog';
import { SearchInput } from './SearchInput';
import { useHoverClose } from '../hoverClose';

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
  /** Buttons after the build list, on its line (Preview bag). */
  headButtons?: ReactNode;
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
  /** Save what's being edited as this name (new or over an existing build); false = it couldn't be saved. */
  onSave: (name: string) => void | boolean | Promise<void | boolean>;
  onRename?: (from: string, to: string) => void;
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

export const DownloadIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
    <path d="M5 20h14v-2H5v2zM19 9h-4V3H9v6H5l7 7 7-7z" fill="currentColor" />
  </svg>
);
export const TrashIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
    <path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z" fill="currentColor" />
  </svg>
);
export const PencilIcon = () => (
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

export function BuildPicker(p: Props) {
  const { builds, active, dirty, saveEnabled = false, what = 'your build', previews = false } = p;
  const [open, setOpen] = useState(false);
  const hover = useHoverClose(open, () => setOpen(false));
  const [ask, setAsk] = useState<Ask | null>(null);
  const [newName, setNewName] = useState('');
  const [query, setQuery] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const isTemp = !active && !p.noTemp;
  /** A copy needs a build to copy (the temp build would only copy itself). */
  const canCopy = !!p.onCopy && !!active && !p.noTemp;

  // Save / New build / Import / Export from the keyboard (Settings › Keybinds, user 2026-12-13).
  const hot = useRef<() => Record<string, () => void>>(() => ({}));
  hot.current = () => ({
    'build.save': () => (active && !dirty && !saveEnabled ? undefined : setAsk(active ? { kind: 'save' } : { kind: 'name' })),
    'build.new': () => (dirty || (isTemp && p.tempHasItems) || canCopy ? setAsk({ kind: 'new' }) : p.onNew()),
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
    if (!open) return;
    p.onOpenList?.();
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', esc);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const done = () => {
    setAsk(null);
    setNewName('');
  };
  const lost = dirty ? ` Your unsaved changes${active ? ` to "${active}"` : ''} will be lost.` : '';
  const taken = (name: string, except?: string) => builds.some((b) => b !== except && b.toLowerCase() === name.trim().toLowerCase());
  const nameOk = BUILD_NAME_RE.test(newName.trim());

  /**
   * Save what's being edited first, then go on (user, 2026-10-20: the main choice when changes would be lost):
   * a saved build is saved over, the temp build asks for a name. Nothing goes on if saving fails.
   */
  const saveThen = async (then: () => void) => {
    if (!active) {
      setNewName('');
      setAsk({ kind: 'name', then });
      return;
    }
    done();
    if ((await p.onSave(active)) !== false) then();
  };
  const saveAs = async (name: string, then?: () => void) => {
    done();
    if ((await p.onSave(name)) !== false) then?.();
  };
  /** The main choice and the one that loses the changes, for a question about going somewhere else. */
  const leaveActions = (go: () => void, verb: string) => [
    { label: active ? `Save "${active}" and ${verb}` : `Save and ${verb}…`, kind: 'primary' as const, onClick: () => void saveThen(go) },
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
  const shown = builds.filter((b) => nameMatches(b, q));
  const showTemp = !p.noTemp && nameMatches('Temp build', q);

  const icons = (b: string) => (
    <span className="picker-icons">
      {p.onRename && (
        <button
          className="icon-button rename"
          aria-label={`Rename ${b}`}
          title={`Rename "${b}"`}
          onClick={() => {
            setOpen(false);
            setNewName(b);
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

  return (
    <div className="build-picker" ref={box} {...hover}>
      {/* Line 1: the box's name, the build list, then its own buttons (Preview bag); line 2: Save, New, Import, Export (user, 2026-12-13). */}
      <div className="row picker-bar picker-line">
        {p.label && <h2 className="picker-label">{p.label}</h2>}
        <button className="picker-button" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)} title="Open, rename, save over or delete a saved build">
          <span className="name">{active || (p.noTemp ? 'Not saved' : 'Temp build')}</span>
          {isTemp && <span className="small muted">not in your list</span>}
          {dirty && <span className="unsaved" title="Unsaved changes (kept in this browser until you save)">● unsaved</span>}
          <span aria-hidden="true">▾</span>
        </button>
        {p.headButtons}
      </div>
      <div className="row picker-bar picker-actions">
        <button
          className="primary"
          disabled={!!active && !dirty && !saveEnabled}
          onClick={() => setAsk(active ? { kind: 'save' } : { kind: 'name' })}
          title={active ? `Save the changes to "${active}"` : 'Save the temp build under a name (it joins your list)'}
        >
          Save
        </button>
        <button
          onClick={() => (dirty || (isTemp && p.tempHasItems) || canCopy ? setAsk({ kind: 'new' }) : p.onNew())}
          title={canCopy ? 'Start over in the temp build (same hero, gear, pets and skins, empty bag), or copy this build into it' : 'Start over in the temp build: same hero, gear, pets and skins, empty bag'}
        >
          New build
        </button>
        <button onClick={() => setAsk({ kind: 'import' })} title="Open a build code someone shared">
          Import
        </button>
        <button onClick={() => setAsk({ kind: 'export' })} title="This build as a short code to copy and share">
          Export
        </button>
        {p.extraButtons}
      </div>
      {open && (
        <div className={`picker-list${previews ? ' previews' : ''}`} role="listbox" aria-label="Saved builds">
          <SearchInput className="picker-search" placeholder="Search builds…" aria-label="Search builds" value={query} autoFocus onChange={(e) => setQuery(e.target.value)} />
          <div className="picker-items">
            {showTemp &&
              (previews ? (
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
              ) : (
                <div className={`picker-row temp${isTemp ? ' current' : ''}`} role="option" aria-selected={isTemp}>
                  <button className="picker-name" onClick={() => pick(null)} title="A scratch build for trying things out: not in your list, kept until you save it or start over">
                    Temp build <span className="small muted">not in your list</span>
                  </button>
                </div>
              ))}
            {builds.length === 0 && <div className="small muted" style={{ padding: 8 }}>No saved builds yet: save the temp build to start your list.</div>}
            {builds.length > 0 && shown.length === 0 && <div className="small muted" style={{ padding: 8 }}>No build matches "{query}".</div>}
            {shown.map((b) =>
              previews ? (
                <div key={b} className={`picker-card${b === active ? ' current' : ''}`} role="option" aria-selected={b === active}>
                  <div className="picker-caption">
                    <button className="picker-name" onClick={() => pick(b)} title={`Open "${b}"`}>
                      {b}
                    </button>
                    {icons(b)}
                  </div>
                  <button className="picker-preview" onClick={() => pick(b)} aria-label={`Open ${b}`} tabIndex={-1}>
                    {p.renderPreview?.(b)}
                  </button>
                </div>
              ) : (
                <div key={b} className={`picker-row${b === active ? ' current' : ''}`} role="option" aria-selected={b === active}>
                  <button className="picker-name" onClick={() => pick(b)} title={`Open "${b}"`}>
                    {b}
                  </button>
                  {icons(b)}
                </div>
              ),
            )}
          </div>
        </div>
      )}

      {ask?.kind === 'load' && (
        <Dialog
          title={ask.name === null ? 'Open the temp build?' : `Open "${ask.name}"?`}
          onCancel={done}
          actions={leaveActions(() => (ask.name === null ? p.onOpenTemp?.() : p.onLoad(ask.name)), 'open it')}
        >
          <p>{lost.trim()}</p>
        </Dialog>
      )}
      {ask?.kind === 'new' && (
        <Dialog
          title="Start a new build?"
          onCancel={done}
          actions={[
            ...(canCopy ? [{ label: 'Copy this build', kind: 'primary' as const, onClick: () => (p.onCopy!(), done()) }] : []),
            ...(dirty
              ? leaveActions(() => p.onNew(), 'start one').map((a) => (canCopy && a.kind === 'primary' ? { ...a, kind: undefined } : a))
              : [{ label: canCopy ? 'Empty bag' : 'New build', kind: canCopy ? undefined : ('primary' as const), onClick: () => (p.onNew(), done()) }]),
          ]}
        >
          <p>
            It starts in the temp build with an empty bag (same hero, gear, pets and skins).
            {isTemp && p.tempHasItems ? ' What the temp build has now is replaced.' : ''}
            {canCopy ? ` Or copy this build into it, bag${dirty ? ' and unsaved changes' : ''} included${active ? `: "${active}" stays as it was saved` : ''}.` : ''}
            {canCopy ? '' : lost}
          </p>
        </Dialog>
      )}
      {ask?.kind === 'import' && (
        <ImportCodeDialog
          title="Import a build code"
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
        <Dialog title="Import the build code?" onCancel={done} actions={leaveActions(() => p.onImportCode(ask.code, ask.useAccount), 'import it')}>
          <p>{lost.trim()}</p>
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
              label: 'Rename',
              kind: 'primary',
              disabled: !nameOk || newName.trim() === ask.name || taken(newName, ask.name),
              onClick: () => (p.onRename?.(ask.name, newName.trim()), done()),
            },
          ]}
        >
          <NameField value={newName} onChange={setNewName} taken={false} onEnter={() => newName.trim() !== ask.name && !taken(newName, ask.name) && (p.onRename?.(ask.name, newName.trim()), done())} />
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
          {isTemp && <div className="small muted">It joins your saved builds; the temp build starts empty again.</div>}
        </Dialog>
      )}
    </div>
  );
}
