/**
 * A picker with a picture and a rarity colour on each row (user, 2026-12-12: the plain dropdowns were hard to read).
 * A hidden native select keeps the value, the label and keyboard-free tests working; the visible button opens the list.
 */
import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useHoverClose } from '../hoverClose';
import { dragJustEnded } from '../drag';

export interface PicOption {
  value: string;
  label: string;
  /** Picture URL (already resolved). */
  src?: string;
  /** Rarity colour for the small square, if any. */
  color?: string;
  /** Short muted note after the name ("shop only"). */
  tag?: string;
  /** Group heading the option sits under ("Mythic", "Warrior"). */
  group?: string;
  disabled?: boolean;
}

/** What "fixed" counts from: the window, or a box round it that was moved (a popout that didn't fit where it opened). */
function fixedFrom(el: HTMLElement): { left: number; top: number; bottom: number } {
  for (let box = el.parentElement; box; box = box.parentElement) {
    const { translate, transform } = getComputedStyle(box);
    if (![translate, transform].some((x) => x && x !== 'none')) continue;
    const r = box.getBoundingClientRect();
    return { left: r.left + box.clientLeft, top: r.top + box.clientTop, bottom: r.top + box.clientTop + box.clientHeight };
  }
  return { left: 0, top: 0, bottom: window.innerHeight };
}

export function PicSelect({ label, value, options, placeholder, onChange, picSize = 24, className, onPicPointerDown, note }: { /** Shown at the end of the open list, e.g. why there is nothing to pick. */ note?: ReactNode; label: string; value: string; options: PicOption[]; placeholder?: string; onChange: (v: string) => void; picSize?: number; className?: string; /** The closed button pressed (its picture can be dragged out, e.g. gear into the bag). */ onPicPointerDown?: (e: React.PointerEvent) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const hover = useHoverClose(open, () => setOpen(false));
  const [active, setActive] = useState(-1);
  const root = useRef<HTMLDivElement>(null);
  const current = options.find((o) => o.value === value);
  const all = useMemo(() => (placeholder !== undefined ? [{ value: '', label: placeholder } as PicOption, ...options] : options), [options, placeholder]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? all.filter((o) => o.value !== '' && o.label.toLowerCase().includes(q)) : all;
  }, [all, query]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  useEffect(() => {
    if (open) {
      setQuery('');
      setActive(Math.max(0, all.findIndex((o) => o.value === value)));
    }
  }, [open, all, value]);
  // The list floats over the page (fixed), so a box that scrolls or clips (the Gear box) never scrolls or cuts it;
  // it opens upwards when there's more room there, and only the list scrolls (tester, 2026-12-14).
  const [pos, setPos] = useState<{ style: CSSProperties; listMax: number } | null>(null);
  useLayoutEffect(() => {
    if (!open) return setPos(null);
    const place = () => {
      const r = root.current?.querySelector('.ps-button')?.getBoundingClientRect();
      if (!r) return;
      const below = window.innerHeight - r.bottom - 10;
      const above = r.top - 10;
      const up = below < 240 && above > below;
      const room = (up ? above : below) - 4;
      const search = all.length > 12 ? 40 : 0;
      // As wide as the list really is: a long name ran past a phone's edge.
      const wide = Math.max(r.width, root.current?.querySelector<HTMLElement>('.ps-pop')?.offsetWidth || Math.min(260, window.innerWidth * 0.9));
      const left = Math.max(8, Math.min(r.left, window.innerWidth - 8 - wide));
      const from = fixedFrom(root.current!);
      setPos({
        style: { position: 'fixed', left: left - from.left, minWidth: r.width, ...(up ? { top: 'auto', bottom: from.bottom - r.top + 4 } : { top: r.bottom + 4 - from.top }) },
        listMax: Math.max(120, Math.min(320, room - search - 10)),
      });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, all.length]);
  useEffect(() => {
    if (!open || active < 0) return;
    root.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active]);

  const pick = (o: PicOption) => {
    if (o.disabled) return;
    setOpen(false);
    if (o.value !== value) onChange(o.value);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (!open && (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ')) {
      if (e.target instanceof HTMLButtonElement) {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (!open) return;
    const step = (d: number) => {
      e.preventDefault();
      let i = active;
      for (let n = 0; n < shown.length; n++) {
        i = (i + d + shown.length) % shown.length;
        if (!shown[i]!.disabled) break;
      }
      setActive(i);
    };
    if (e.key === 'ArrowDown') step(1);
    else if (e.key === 'ArrowUp') step(-1);
    else if (e.key === 'Enter' && shown[active]) {
      e.preventDefault();
      pick(shown[active]!);
    }
  };

  const row = (o: PicOption | undefined, big = false): ReactNode => (
    <>
      {picSize > 0 && o && o.value !== '' && (
        <span className="ps-pic" style={{ width: picSize, height: picSize }}>
          {o?.src ? <img src={o.src} alt="" width={picSize} height={picSize} draggable={false} /> : null}
        </span>
      )}
      {o?.color && <span className="swatch" style={{ background: o.color }} />}
      {/* Its own colour (--oc) for pickers that colour names by it, e.g. a rarity in each option (user, 2026-12-12). */}
      <span className="ps-name" style={o?.color ? { ['--oc' as string]: o.color } : undefined}>{o ? o.label : (placeholder ?? '')}</span>
      {o?.tag && <span className="ps-tag">{o.tag}</span>}
      {big && <span className="ps-caret">▾</span>}
    </>
  );

  let lastGroup: string | undefined;
  return (
    <div className={`pic-select${open ? ' open' : ''}${className ? ` ${className}` : ''}`} ref={root} onKeyDown={onKey} {...hover}>
      <select className="sr-only" aria-label={label} tabIndex={-1} aria-hidden="true" value={value} onChange={(e) => onChange(e.target.value)}>
        {all.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
      <button type="button" className="ps-button" aria-haspopup="listbox" aria-expanded={open} title={label} onPointerDown={onPicPointerDown} onClick={() => !dragJustEnded() && setOpen((x) => !x)}>
        {row(current ?? (value === '' ? undefined : { value, label: value }), true)}
      </button>
      {open && (
        <div className="ps-pop" role="listbox" aria-label={`${label} choices`} style={pos?.style}>
          {all.length > 12 && <input className="ps-search" autoFocus placeholder="Search…" aria-label={`Search ${label}`} value={query} onChange={(e) => (setQuery(e.target.value), setActive(0))} />}
          <div className="ps-list" style={pos ? { maxHeight: pos.listMax } : undefined}>
            {shown.map((o, i) => {
              const head = o.group && o.group !== lastGroup ? o.group : null;
              lastGroup = o.group;
              return (
                <div key={o.value || '_none'}>
                  {head && !query && <div className="ps-group">{head}</div>}
                  <div
                    role="option"
                    data-idx={i}
                    aria-selected={o.value === value}
                    aria-disabled={o.disabled || undefined}
                    className={`ps-option${i === active ? ' active' : ''}${o.value === value ? ' selected' : ''}${o.disabled ? ' disabled' : ''}`}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => pick(o)}
                  >
                    {row(o.value === '' ? { ...o, label: o.label } : o)}
                  </div>
                </div>
              );
            })}
            {shown.length === 0 && <div className="ps-empty">Nothing matches.</div>}
          </div>
          {note && <div className="ps-note">{note}</div>}
        </div>
      )}
    </div>
  );
}
