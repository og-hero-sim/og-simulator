/** The item list's search, filters and Sort menu. */
import { useEffect, useRef, useState } from 'react';
import type { GameData } from '../../engine/loader';
import { CLASSES, RARITIES } from '../../engine/model';
import { type BrowserFilter, type BrowserSort, NO_EXCLUSIVES } from '../state/browser';
import { rarityColor } from './BagGrid';
import { SearchInput } from './SearchInput';
import { PicSelect } from './PicSelect';
import { useHoverClose } from '../hoverClose';

const ITEM_RARITIES = RARITIES.slice(0, 5);

/** The list's order and rarity filter (rarity sorts common → legendary; hovering it offers one rarity only). */
export interface Order {
  sort: BrowserSort;
  rarity: string;
}

const orderLabel = (o: Order) =>
  o.rarity ? `${o.rarity[0]!.toUpperCase()}${o.rarity.slice(1)} only` : o.sort === 'value' ? 'Value' : o.sort === 'rarity' ? 'Rarity' : 'Alphabetical';

/** Sort menu: Alphabetical, Value, Rarity (click: all, common → legendary; hover or ▸: one rarity only). */
function SortMenu({ value, onChange }: { value: Order; onChange: (o: Order) => void }) {
  const [open, setOpen] = useState(false);
  const hover = useHoverClose(open, () => {
    setOpen(false);
    setSub(false);
  });
  const [sub, setSub] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);
  const pick = (o: Order) => {
    onChange(o);
    setOpen(false);
    setSub(false);
  };
  const isOn = (o: Order) => o.sort === value.sort && o.rarity === value.rarity;
  return (
    <div className="sort-menu" ref={box} {...hover}>
      <button
        className="sort-button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Sort: ${orderLabel(value)}`}
        onClick={() => {
          setOpen((x) => !x);
          setSub(false);
        }}
      >
        <span className="muted">Sort:</span> {orderLabel(value)} <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="menu" role="menu" aria-label="Sort">
          <button role="menuitemradio" aria-checked={isOn({ sort: 'name', rarity: '' })} onMouseEnter={() => setSub(false)} onClick={() => pick({ sort: 'name', rarity: '' })}>
            Alphabetical
          </button>
          <button role="menuitemradio" aria-checked={isOn({ sort: 'value', rarity: '' })} onMouseEnter={() => setSub(false)} onClick={() => pick({ sort: 'value', rarity: '' })}>
            Value
          </button>
          <div className="menu-row" onMouseEnter={() => setSub(true)}>
            <button role="menuitemradio" aria-checked={value.sort === 'rarity'} onClick={() => pick({ sort: 'rarity', rarity: '' })}>
              Rarity
            </button>
            <button className="sub-arrow" aria-label="One rarity only" aria-haspopup="menu" aria-expanded={sub} onClick={() => setSub((x) => !x)}>
              ▸
            </button>
            {sub && (
              <div className="menu submenu" role="menu" aria-label="Rarity">
                <button role="menuitemradio" aria-checked={isOn({ sort: 'rarity', rarity: '' })} onClick={() => pick({ sort: 'rarity', rarity: '' })}>
                  All
                </button>
                {ITEM_RARITIES.map((r) => (
                  <button key={r} role="menuitemradio" aria-checked={value.rarity === r} onClick={() => pick({ sort: 'rarity', rarity: r })}>
                    <span className="swatch" style={{ background: rarityColor(r) }} /> {r[0]!.toUpperCase() + r.slice(1)} only
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** A hero in the hero filter, with its portrait. */
export interface HeroOption {
  id: string;
  name: string;
  src?: string;
  tag?: string;
  /** A hero you aren't playing lists just the exclusives your stars unlock as starting equipment (user, 2026-12-13). */
  only?: string[];
}

/** Search, kind, class, tag and hero filters with the Sort menu (the starting equipment tab leaves some out). */
export function Filters({ f, set, tags, data, kinds = true, heroes = true, classLocked = false, heroOptions }: { f: BrowserFilter & Order; set: (patch: Partial<BrowserFilter & Order> & { clsByHand?: boolean }) => void; tags: string[]; data: GameData; kinds?: boolean; heroes?: boolean; classLocked?: boolean; heroOptions?: HeroOption[] }) {
  const heroList: HeroOption[] = heroOptions ?? [...data.heroes.values()].map((h) => ({ id: h.id, name: h.name }));
  return (
    // No Kind filter any more: the list only has shop items (pet and skin spawns left it, user 2026-12-14).
    <div className={`filters${kinds && !classLocked ? ' three' : ''}`}>
      <SearchInput
        placeholder="Search by name…"
        value={f.text}
        onChange={(e) => set({ text: e.target.value })}
        aria-label={kinds ? 'Search items' : 'Search starting equipment'}
        // Entering the box selects what's there, so typing replaces it (user, 2026-10-22).
        onFocus={(e) => {
          e.currentTarget.select();
          e.currentTarget.dataset.justFocused = '1';
        }}
        onMouseUp={(e) => {
          // The click that focused it would put the caret down and drop the selection.
          if (e.currentTarget.dataset.justFocused) e.preventDefault();
          delete e.currentTarget.dataset.justFocused;
        }}
      />
      {!classLocked && (
      <select value={f.cls} onChange={(e) => set({ cls: e.target.value, clsByHand: true })} aria-label="Class">
        <option value="">Any class</option>
        {f.cls.includes('+') && <option value={f.cls}>{f.cls.split('+').join(' + ')}</option>}
        {CLASSES.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
      )}
      <select value={f.tag} onChange={(e) => set({ tag: e.target.value })} aria-label="Tag">
        <option value="">Any tag</option>
        {tags.map((t) => (
          <option key={t} value={t}>
            {t}
          </option>
        ))}
      </select>
      <SortMenu value={{ sort: f.sort, rarity: f.rarity }} onChange={(o) => set(o)} />
      {heroes && (
        <div style={{ gridColumn: '1 / -1' }}>
          <PicSelect
            label="Hero"
            value={f.hero === NO_EXCLUSIVES || heroList.some((h) => h.id === f.hero) ? f.hero : ''}
            placeholder="All items (no hero filter)"
            picSize={22}
            options={[
              { value: NO_EXCLUSIVES, label: 'Shared items (no hero exclusives)' },
              ...heroList.map((h) => ({ value: h.id, label: `${h.name} exclusives`, src: h.src, tag: h.tag })),
            ]}
            onChange={(v) => set({ hero: v })}
          />
        </div>
      )}
    </div>
  );
}
