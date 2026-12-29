/** A box with a title and a chevron in its top-right corner to fold it away (remembered in this browser). */
import { type CSSProperties, type ReactNode, useState, useSyncExternalStore } from 'react';

const KEY = 'og-sim/folded/';

function readFolded(id: string, byDefault: boolean): boolean {
  try {
    const v = localStorage.getItem(KEY + id);
    return v === null ? byDefault : v === '1';
  } catch {
    return byDefault;
  }
}

const folds = new Set<() => void>();
/** The folded ones of these boxes, as a comma list (a string, so it only changes when they do). */
export function useFolded(ids: readonly string[]): string {
  return useSyncExternalStore(
    (f) => {
      folds.add(f);
      return () => folds.delete(f);
    },
    () => ids.filter((id) => readFolded(id, false)).join(','),
    () => '',
  );
}

interface Props {
  /** Remembers whether it's folded; no id = can't be folded. */
  id?: string;
  title: ReactNode;
  /** Shown next to the title (counts, a short status). */
  aside?: ReactNode;
  /** Buttons at the right of the title bar, before the chevron. */
  tools?: ReactNode;
  className?: string;
  /** Folded until opened once (the Checks box, user 2026-12-13). */
  defaultFolded?: boolean;
  /** A click anywhere on the title bar (not its tools) folds or opens it too. */
  clickHead?: boolean;
  /** For the tour. */
  tourId?: string;
  /** CSS variables for the box (the Item box's rarity colour). */
  style?: CSSProperties;
  children: ReactNode;
}

export function Panel({ id, title, aside, tools, className = '', defaultFolded = false, clickHead = false, tourId, style, children }: Props) {
  const [folded, setFolded] = useState(() => (id ? readFolded(id, defaultFolded) : false));
  const toggle = () => {
    try {
      if (id) localStorage.setItem(KEY + id, folded ? '0' : '1');
    } catch {
      /* a convenience only */
    }
    setFolded(!folded);
    for (const f of folds) f();
  };
  const label = typeof title === 'string' ? title : (id ?? 'box');
  return (
    <section className={`panel${folded ? ' folded' : ''} ${className}`} style={style} aria-label={typeof title === 'string' ? title : undefined} data-tour={tourId ?? id}>
      <div className={`panel-head${clickHead && id ? ' click-head' : ''}`} onClick={clickHead && id ? (e) => !(e.target as HTMLElement).closest('.panel-tools') && toggle() : undefined}>
        <h2>
          {title}
          {aside && <span className="small muted"> {aside}</span>}
        </h2>
        <span className="panel-tools">
          {!folded && tools}
          {id && (
            <button className="chevron" aria-expanded={!folded} aria-label={`${folded ? 'Show' : 'Hide'} ${label}`} title={folded ? 'Show' : 'Hide'} onClick={toggle}>
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                <path d="M7 10l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}
        </span>
      </div>
      {!folded && <div className="panel-body">{children}</div>}
    </section>
  );
}
