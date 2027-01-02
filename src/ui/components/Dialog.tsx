/**
 * A modal dialog: confirmations (overwrite, delete, import) and short questions. Escape or the backdrop cancels.
 * With `anchor` it opens right at the button that asked, its main button next to it (tester, 2026-12-14).
 */
import { type ReactNode, useEffect, useLayoutEffect, useRef } from 'react';

interface Props {
  title: string;
  children?: ReactNode;
  /** Buttons, the main one first. `go` is a green main one: it keeps your work and goes on. */
  actions: { label: string; onClick: () => void; kind?: 'primary' | 'go' | 'danger'; disabled?: boolean }[];
  onCancel: () => void;
  /** Extra class on the box ("wide"). */
  className?: string;
  /** The close button's text (Settings apply at once, so it says Close). */
  cancelLabel?: string;
  /** The button that asked: the question opens right under it (over it with no room below), without dimming the page. */
  anchor?: HTMLElement | null;
}

/** Room between the button and its question, and kept to the window's edges. */
const GAP = 6;

/** Puts an anchored question under its button, or over it when it doesn't fit there. */
export function placeAt(box: HTMLElement, anchor: HTMLElement, viewportW: number, viewportH: number): void {
  const a = anchor.getBoundingClientRect();
  const b = box.getBoundingClientRect();
  // A bar that stays at the bottom of the window (phones) isn't free room.
  const floor = Math.min(viewportH, document.querySelector('.step-nav')?.getBoundingClientRect().top || viewportH);
  const above = a.bottom + GAP + b.height > floor - GAP;
  box.classList.toggle('above', above);
  const left = Math.max(GAP, Math.min(a.left, viewportW - GAP - b.width));
  box.classList.toggle('from-right', a.left + a.width / 2 > left + b.width / 2);
  box.style.left = `${left}px`;
  box.style.top = `${above ? Math.max(GAP, a.top - GAP - b.height) : a.bottom + GAP}px`;
}

export function Dialog({ title, children, actions, onCancel, className, cancelLabel = 'Cancel', anchor }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const cancel = useRef(onCancel);
  cancel.current = onCancel;
  useEffect(() => {
    box.current?.querySelector<HTMLElement>('input:not([type=checkbox]), button.primary, button.danger, button')?.focus({ preventScroll: true }); // a tall one opens at its top, not at its button
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && cancel.current();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useLayoutEffect(() => {
    if (!anchor) return;
    const place = () => box.current && placeAt(box.current, anchor, document.documentElement.clientWidth || window.innerWidth, window.innerHeight);
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [anchor]);
  const even = !anchor && actions.length > 1;
  return (
    <div className={`dialog-backdrop${anchor ? ' at-button' : ''}`} onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div ref={box} className={`dialog panel${className ? ` ${className}` : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        {!anchor && <h2>{title}</h2>}
        {children}
        {/* Three buttons or more: equal ones in one line, the main one last (owner, 2026-12-27). */}
        <div className={`row dialog-actions${even ? ` even n${actions.length + 1}` : ''}`}>
          <button onClick={onCancel}>{cancelLabel}</button>
          {(even ? [...actions].reverse() : actions).map((a) => (
            <button key={a.label} className={a.kind === 'go' ? 'primary go' : (a.kind ?? '')} disabled={a.disabled} onClick={a.onClick}>
              {a.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
