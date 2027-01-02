/**
 * One picker for every compact slot box (Gear, Pets, Skins, Skill links; user, 2026-12-13: "they're all horribly
 * inconsistent"). Clicking a slot opens a popout box beside it: every choice as a picture, then the picked one's
 * details as clickable chips (no dropdowns). It closes a moment after the mouse leaves the slots and the box (a
 * margin round the box counts as inside), on Escape, on ✕, or at once on a click anywhere else (tester, 2026-12-15).
 */
import { type MouseEvent as ReactMouseEvent, useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { Lock } from './Pic';

/**
 * How long the popout waits after the mouse leaves before it closes (user, 2026-12-14: it closed unless the mouse
 * went perfectly straight to it). Coming back in time keeps it open.
 */
export const POPOUT_CLOSE_MS = 600;

export type PicOption = { value: string; label: string; src?: string; color?: string; badge?: string; corner?: string; disabled?: boolean; locked?: boolean; title?: string };

/** Pictures in even rows: one row up to 14, else two rows of (nearly) the same length (user, 2026-12-13). */
const evenCols = (n: number) => (n > 14 ? Math.ceil(n / 2) : Math.max(1, n));

export function PicGrid({ label, options, value, onPick, onNone, noneLabel = 'None', className = '' }: { label: string; options: PicOption[]; value: string | null; onPick: (v: string) => void; onNone?: () => void; noneLabel?: string; className?: string }) {
  const n = options.length + (onNone ? 1 : 0);
  return (
    <div className={`pic-grid gear-pics ${className}`} role="listbox" aria-label={label} style={{ ['--cols' as string]: evenCols(n) } as CSSProperties}>
      {options.map((o) => (
        <button
          key={o.value}
          role="option"
          aria-selected={o.value === value}
          aria-label={o.label}
          disabled={o.disabled || o.locked}
          className={`gear-pic${o.value === value ? ' picked' : ''}${o.locked ? ' locked' : ''}`}
          style={o.color ? ({ ['--rc' as string]: o.color } as CSSProperties) : undefined}
          title={o.title ?? o.label}
          onClick={() => onPick(o.value)}
        >
          {o.src ? <img src={o.src} alt="" /> : <span className="gear-pic-name">{o.label}</span>}
          {o.corner && <span className="gear-pic-s" aria-hidden="true">{o.corner}</span>}
          {o.badge && <span className="pic-badge" aria-hidden="true">{o.badge}</span>}
          {o.locked && (
            <Lock className="pic-lock" />
          )}
        </button>
      ))}
      {onNone && (
        <button className="gear-pic gear-pic-none" title={noneLabel} aria-label={noneLabel} onClick={onNone}>
          ✕
        </button>
      )}
    </div>
  );
}

/** Room kept between a popout and the screen's edges. */
const EDGE = 8;

/**
 * Keeps an open popout on screen and joined to its slots (user, 2026-12-14: the Gear box sits at the bottom of the
 * screen, so its popout ran off the bottom, out of reach, and the mouse "left" it on the way there). The box moves
 * up until it fits; the invisible bridge beside it then reaches up or down to the slots' rows, so the mouse never
 * crosses empty space between them. With no room on the right (windows under 1481px have the slots on the right
 * side) it opens on the left of the slots, or as far left as it needs when neither side has room.
 */
export function fitPopout(pop: HTMLElement, host: HTMLElement, viewportH: number, viewportW: number): void {
  pop.style.translate = '';
  pop.classList.remove('to-left');
  if (getComputedStyle(pop).position === 'fixed') return; // phones: a sheet at the bottom
  const r = pop.getBoundingClientRect();
  const dy = r.bottom > viewportH - EDGE ? Math.min(0, Math.max(EDGE - r.top, viewportH - EDGE - r.bottom)) : 0;
  const h = host.getBoundingClientRect();
  let dx = 0;
  if (r.right > viewportW - EDGE) {
    const left = h.left - (r.left - h.right) - r.width;
    const fits = left >= EDGE;
    pop.classList.toggle('to-left', fits);
    dx = fits ? left - r.left : Math.max(EDGE - r.left, viewportW - EDGE - r.right);
  }
  // The unseen margin round the box stops at the window's edge, or the page could be scrolled sideways.
  pop.style.setProperty('--margin-right', `${-Math.max(0, Math.min(24, viewportW - (r.right + dx)))}px`);
  if (dx || dy) pop.style.translate = `${dx ? `${dx}px` : '0'} ${dy}px`;
  pop.style.setProperty('--bridge-top', `${Math.min(0, h.top - (r.top + dy))}px`);
  pop.style.setProperty('--bridge-bottom', `${Math.min(0, r.bottom + dy - h.bottom)}px`);
}

/** A row of small buttons for a short choice (rarity, tier, stars): replaces the native dropdowns. */
export function Chips<T extends string | number>({ label, options, value, onPick, className = '' }: { label: string; options: { value: T; label: string; color?: string; disabled?: boolean; muted?: boolean; title?: string }[]; value: T; onPick: (v: T) => void; className?: string }) {
  return (
    <span className={`chips ${className}`} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          role="radio"
          aria-checked={o.value === value}
          disabled={o.disabled}
          className={`chip${o.value === value ? ' on' : ''}${o.muted ? ' chip-none' : ''}`}
          title={o.title}
          style={o.color ? ({ ['--rc' as string]: o.color } as CSSProperties) : undefined}
          onClick={() => onPick(o.value)}
        >
          {o.label}
        </button>
      ))}
    </span>
  );
}

/** An on/off chip (active, quest done, …). */
export function ToggleChip({ on, onChange, children, title, disabled }: { on: boolean; onChange: (v: boolean) => void; children: ReactNode; title?: string; disabled?: boolean }) {
  return (
    <button role="switch" aria-checked={on} disabled={disabled} title={title} className={`chip toggle${on ? ' on' : ''}`} onClick={() => onChange(!on)}>
      {children}
    </button>
  );
}

/** Stars as chips, 0★ … max★. */
export function StarChips({ label, max, value, onPick }: { label: string; max: number; value: number; onPick: (v: number) => void }) {
  return <Chips label={label} className="star-chips" options={Array.from({ length: max + 1 }, (_, s) => ({ value: s, label: `${s}★` }))} value={value} onPick={onPick} />;
}

/**
 * The slots plus their popout. `open` = the popout's content (null: closed). Leaving the slots and the box with
 * the mouse closes it, unless a text box in it has focus (then it closes when that loses focus away from it).
 */
export function SlotHost({ className = '', tiles, open, title, onClose, children }: { className?: string; tiles: ReactNode; open: boolean; title: ReactNode; onClose: () => void; children?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) clearTimeout(timer.current);
    return () => clearTimeout(timer.current);
  }, [open]);
  const popRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => popRef.current && ref.current && fitPopout(popRef.current, ref.current, window.innerHeight, document.documentElement.clientWidth || window.innerWidth);
    place();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    if (popRef.current) ro?.observe(popRef.current);
    window.addEventListener('resize', place);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [open]);
  // A press outside the box closes it at once. The unseen margin round it is outside too; the slots, their switches
  // and anything opened on top (a dialog, a dropdown's list) aren't.
  useEffect(() => {
    if (!open) return;
    const press = (e: PointerEvent) => {
      const t = e.target as Element | null;
      const pop = popRef.current;
      if (!t || !pop) return;
      if (t === pop) {
        const r = pop.getBoundingClientRect();
        if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) return;
      } else if (pop.contains(t) || (ref.current?.contains(t) && t.closest('button'))) return;
      const over = t.closest('.dialog-backdrop');
      if (over && !over.contains(pop)) return;
      closeRef.current();
    };
    document.addEventListener('pointerdown', press, true);
    return () => document.removeEventListener('pointerdown', press, true);
  }, [open]);
  const onMouseEnter = () => clearTimeout(timer.current);
  const onMouseLeave = (e: ReactMouseEvent) => {
    if (!open) return;
    const a = document.activeElement as HTMLElement | null;
    const slider = a?.matches('input[type="range"]');
    // A slider held past the edge of the box: it waits until the button is let go.
    if (slider && e.buttons) {
      window.addEventListener('pointerup', () => !ref.current?.matches(':hover') && closeRef.current(), { once: true });
      return;
    }
    if (a && !slider && ref.current?.contains(a) && a.tagName === 'INPUT') {
      const done = () => {
        a.removeEventListener('blur', done);
        if (!ref.current?.matches(':hover')) closeRef.current();
      };
      a.addEventListener('blur', done);
      return;
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => closeRef.current(), POPOUT_CLOSE_MS);
  };
  return (
    <div ref={ref} className={`slot-host ${className}`} onMouseEnter={onMouseEnter} onMouseLeave={onMouseLeave}>
      {tiles}
      {open && (
        <div ref={popRef} className="slot-popout" role="dialog" aria-label={typeof title === 'string' ? title : undefined}>
          <div className="slot-popout-head">
            <b>{title}</b>
            <button className="icon-button" aria-label="Close" onClick={onClose}>
              ✕
            </button>
          </div>
          {children}
        </div>
      )}
    </div>
  );
}

/** Pictures split into labelled groups (a pet's rarity, a link's hero), each group in even rows. */
export function PicGroups({ label, groups, value, onPick, onNone, noneLabel = 'None' }: { label: string; groups: { name: string; color?: string; options: PicOption[] }[]; value: string | null; onPick: (v: string) => void; onNone?: () => void; noneLabel?: string }) {
  const shown = groups.filter((g) => g.options.length);
  return (
    <div className="pic-groups" aria-label={label}>
      {shown.map((g, i) => (
        <div key={g.name} className="pic-group">
          <div className="pic-group-name" style={g.color ? ({ ['--rc' as string]: g.color } as CSSProperties) : undefined}>
            {g.name}
          </div>
          <PicGrid label={`${label}: ${g.name}`} options={g.options} value={value} onPick={onPick} onNone={i === shown.length - 1 ? onNone : undefined} noneLabel={noneLabel} />
        </div>
      ))}
    </div>
  );
}
