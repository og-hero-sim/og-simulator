/**
 * Item browser (SPEC §8): shop items and pet spawns with search, filters and a Sort menu, and a tab with the
 * starting equipment the build's hero can bring (against its Supply Ability), with the same filters. Gear
 * isn't listed: it's put in the bag from the Gear box. Click an item to put it in the bag, or drag it.
 */
import { COMPACT_FIT, COMPACT_MAX, COMPACT_MIN, type ItemClick, clickAction, getSettings, otherClicks, setSettings, useSettings } from '../settings';
import { coinIcon } from '../assets';
import { PHONE, useMedia } from '../useMedia';
import { keysFor, matches, showCombo } from '../keybinds';
import { mostPerClass, useFitCols } from '../fitCols';
import { plainDots } from '../keywordIcons';
import { type PointerEvent, type ReactNode, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { footprintOf, placeFootprint } from '../../engine/bag';
import type { GameData, Item } from '../../engine/loader';
import { CLASSES, RARITIES } from '../../engine/model';
import type { AvailableSupply } from '../../engine/validate';
import { type BrowserEntry, type BrowserFilter, type BrowserSort, EMPTY_FILTER, NO_EXCLUSIVES, allTags, shopEntries, directFirst, filterEntries, searchMatches, sortEntries } from '../state/browser';
import { rarityColor } from './BagGrid';
import { type DragItem, beginDrag, dragJustEnded, holdItem } from '../drag';
import { imageUrl } from '../staticData';
import { SearchInput } from './SearchInput';
import { PicSelect } from './PicSelect';
import { useHoverClose } from '../hoverClose';

export interface StartingEquipment {
  heroName: string | null;
  used: number;
  capacity: number;
  available: AvailableSupply[];
  /** Ids already in the bag (one of each). */
  inBag: ReadonlySet<string>;
  onAdd: (s: AvailableSupply) => void;
  /** Take it out of the bag. */
  onRemove?: (itemId: string) => void;
}

interface Props {
  data: GameData;
  /** Ids of starting equipment available to the build's hero. */
  supplyIds: ReadonlySet<string>;
  onPick: (entry: BrowserEntry) => void;
  onEdit: (entry: BrowserEntry) => void;
  /** The pointer is over a list row (null: left it), for the item details beside the bag. */
  onHover?: (entry: BrowserEntry | null, row?: HTMLElement) => void;
  /**
   * Given: a click does what Settings › Item list says (put it in the bag, on the cursor, or nothing), Ctrl+click
   * and Shift+click the other two (tester, 2026-12-14); "nothing" shows the item's details with this.
   */
  onShow?: (itemId: string) => void;
  /** Show the monster items made in the enemy item editor (only while building an enemy). */
  showEnemyItems?: boolean;
  /** The starting equipment tab (left out: no tab). */
  starting?: StartingEquipment;
  /** The build's hero's class: the class filter follows it until it's changed by hand (user, 2026-10-20). */
  heroClass?: string | null;
  /** Pictures as big as the box allows, whatever number per row Settings has (the arena puzzle's narrow box). */
  alwaysFit?: boolean;
  /** The class filter is fixed to the mode's hero class(es) and hidden (user, 2026-12-12: only Testing lets you pick). */
  classLocked?: boolean;
  /** Heroes offered in the hero filter (left out: every hero), with their portraits. */
  heroOptions?: { id: string; name: string; src?: string; tag?: string; only?: string[] }[];
  // only: a hero you aren't playing lists just the exclusives your stars unlock as starting equipment (user, 2026-12-13).
  /** Number keys 1 … 9, 0 put the list's first ten items on the cursor (user, 2026-11-24): only where it's on screen. */
  numberKeys?: boolean;
  /** The Stats tab (left out: no tab); `changed` marks it while stats are typed over. */
  stats?: { changed: boolean; body: ReactNode };
}

/** The key that picks row i (1 … 9, then 0), or null past the tenth. */
export const hotkeyOf = (i: number): string | null => (i < 10 ? (keysFor(`list.pick${i + 1}`).map(showCombo)[0] ?? null) : null);

/** The number column: the key that picks this row, kept in its own column on the left so it's easy to scan. */
const Hotkey = ({ i, on }: { i: number; on: boolean }) => {
  const k = on ? hotkeyOf(i) : null;
  return (
    <span className={`hotkey${k ? '' : ' none'}`} aria-hidden={!k} title={k ? `Press ${k} to pick it up` : undefined}>
      {k ?? '0'}
    </span>
  );
};

/**
 * Number keys pick up the list's rows (1 … 9, 0 = the tenth) onto the cursor; the next click puts the item down
 * (drag.holdItem). Not while typing in another box (the item search is fine) or with a dialog open.
 */
function useNumberKeys(on: boolean, rows: { current: (DragItem | null)[] }) {
  useEffect(() => {
    if (!on) return;
    const down = (e: KeyboardEvent) => {
      // Keys as set in Settings › Keybinds (1 … 9, 0 by default).
      const n = Array.from({ length: 10 }, (_, i) => i).find((i) => matches(`list.pick${i + 1}`, e));
      if (n === undefined) return;
      const t = e.target as HTMLElement | null;
      const inSearch = !!t?.closest?.('.filters');
      if ((!inSearch && t?.closest?.('input, textarea, select, [contenteditable="true"]')) || document.querySelector('.dialog-backdrop')) return;
      const item = rows.current[n];
      e.preventDefault();
      e.stopPropagation();
      if (!item) return;
      if (t instanceof HTMLElement) t.blur();
      holdItem(item);
    };
    window.addEventListener('keydown', down, true);
    return () => window.removeEventListener('keydown', down, true);
  }, [on, rows]);
}
const CLICK_WORDS: Record<ItemClick, string> = { place: 'into the bag', hold: 'onto the cursor', none: 'details only' };
/** What clicks do, as set (Settings › Item list). */
function ClickHint() {
  const c = useSettings().itemClick;
  const [ctrl, shift] = otherClicks(c);
  return (
    <span title="Change it in Settings › Item list">
      Click: {CLICK_WORDS[c]} · Ctrl+click: {CLICK_WORDS[ctrl]} · Shift+click: {CLICK_WORDS[shift]}
    </span>
  );
}

/** Shift+click shouldn't select the page's text. */
const noTextSelect = (e: React.MouseEvent) => e.shiftKey && e.preventDefault();

/** A list row clicked: as set in Settings, or with Ctrl / Shift one of the other two (clickAction). */
function clickRow(ev: React.MouseEvent, id: string, supply: boolean, place: () => void, show?: (itemId: string) => void) {
  if (!show) return place();
  const a = clickAction(getSettings().itemClick, { ctrl: ev.ctrlKey || ev.metaKey, shift: ev.shiftKey });
  if (a === 'place') place();
  else if (a === 'hold') holdItem(listItem(id, supply));
  else show(id);
}
const listItem = (id: string, supply = false): DragItem => ({ kind: 'item', id, item: id, rotation: 0, grab: 0, inCell: { x: 0.5, y: 0.5 }, scope: 'build', ...(supply ? { supply: true } : {}) });

const ITEM_RARITIES = RARITIES.slice(0, 5);

function Icon({ def, kind }: { def: BrowserEntry['def']; kind: string }) {
  const src = kind === 'gear' && 'icon' in def && def.icon ? def.icon : 'image' in def && def.image ? def.image : null;
  return <span className="icon">{src ? <img src={imageUrl(src)} alt="" draggable={false} /> : null}</span>;
}

/** Pick an item up from a list (held by its first cell); a press that doesn't move is a click. */
const dragFromList = (ev: PointerEvent, item: { id: string }, supply = false) =>
  beginDrag(ev, { kind: 'item', id: item.id, item: item.id, rotation: 0, grab: 0, inCell: { x: 0.5, y: 0.5 }, scope: 'build', ...(supply ? { supply: true } : {}) });

/** The list's order and rarity filter (rarity sorts common → legendary; hovering it offers one rarity only). */
interface Order {
  sort: BrowserSort;
  rarity: string;
}

const orderLabel = (o: Order) =>
  o.rarity ? `${o.rarity[0]!.toUpperCase()}${o.rarity.slice(1)} only` : o.sort === 'value' ? 'Value' : o.sort === 'rarity' ? 'Rarity' : 'Alphabetical';

/** Sort menu: Alphabetical, Value, Rarity (click: all, common → legendary; hover or ▸: one rarity only). */
export function SortMenu({ value, onChange }: { value: Order; onChange: (o: Order) => void }) {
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

/** Search, kind, class, tag and hero filters with the Sort menu (the starting equipment tab leaves some out). */
function Filters({ f, set, tags, data, kinds = true, heroes = true, classLocked = false, heroOptions }: { f: BrowserFilter & Order; set: (patch: Partial<BrowserFilter & Order> & { clsByHand?: boolean }) => void; tags: string[]; data: GameData; kinds?: boolean; heroes?: boolean; classLocked?: boolean; heroOptions?: Props['heroOptions'] }) {
  const heroList: NonNullable<Props['heroOptions']> = heroOptions ?? [...data.heroes.values()].map((h) => ({ id: h.id, name: h.name }));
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

const START: BrowserFilter & Order = { ...EMPTY_FILTER, sort: 'name' };
/** A search saved while the list still had a "Pet-spawned" kind would now show nothing. */
const noSpawnKind = <T extends BrowserFilter>(x: T): T => (x.kind === 'pet_spawn' ? { ...x, kind: '' } : x);

/** List (picture and text) or Compact (pictures only, like the codex), kept in this browser (user, 2026-12-12). */
const VIEW_KEY = 'og-sim/item-view';
type View = 'list' | 'compact';
const loadView = (): View => {
  try {
    const saved = localStorage.getItem(VIEW_KEY);
    if (saved === 'compact' || saved === 'list') return saved;
    // New users start on the pictures-only view everywhere (user, 2026-12-13; phones since 2026-12-12);
    // a saved choice is kept and the toggle still switches.
    return 'compact';
  } catch {
    return 'compact';
  }
};
/** The view that's on, for the list and for the slider in the box's title. */
const viewListeners = new Set<() => void>();
const useItemView = (): View =>
  useSyncExternalStore((f) => {
    viewListeners.add(f);
    return () => void viewListeners.delete(f);
  }, loadView);
function setItemView(v: View) {
  try {
    localStorage.setItem(VIEW_KEY, v);
  } catch {
    /* a convenience only */
  }
  viewListeners.forEach((f) => f());
}
export function ViewToggle({ view, onChange, label = 'View', titles = ['List: pictures and names', 'Compact: pictures only'], names = ['List view', 'Compact view'] }: { view: View; onChange: (v: View) => void; label?: string; titles?: [string, string]; names?: [string, string] }) {
  return (
    <span className="view-toggle" role="radiogroup" aria-label={label}>
      <button role="radio" aria-checked={view === 'list'} aria-label={names[0]} title={titles[0]} className={view === 'list' ? 'active' : ''} onClick={() => onChange('list')}>
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M1 2.5h12M1 7h12M1 11.5h12" stroke="currentColor" strokeWidth="1.6" /></svg>
      </button>
      <button role="radio" aria-checked={view === 'compact'} aria-label={names[1]} title={titles[1]} className={view === 'compact' ? 'active' : ''} onClick={() => onChange('compact')}>
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" fill="currentColor"><rect x="1" y="1" width="5" height="5" rx="1" /><rect x="8" y="1" width="5" height="5" rx="1" /><rect x="1" y="8" width="5" height="5" rx="1" /><rect x="8" y="8" width="5" height="5" rx="1" /></svg>
      </button>
    </span>
  );
}

/** The searches and filters, kept in this browser over reloads and tab changes (user, 2026-10-20). */
const SEARCH_KEY = 'og-sim/item-search';
interface SavedSearch {
  tab: 'items' | 'starting' | 'stats';
  f: BrowserFilter & Order;
  sf: BrowserFilter & Order;
  /** The class was picked by hand (else it follows the hero's). */
  manual: boolean;
}
function loadSearch(): SavedSearch | null {
  try {
    const s = JSON.parse(localStorage.getItem(SEARCH_KEY) ?? 'null') as SavedSearch | null;
    return s && typeof s === 'object' && s.f && s.sf ? { tab: s.tab === 'starting' ? 'starting' : 'items', f: noSpawnKind({ ...START, ...s.f }), sf: noSpawnKind({ ...START, ...s.sf }), manual: !!s.manual } : null;
  } catch {
    return null;
  }
}

/** The coin that shows or hides what each shop item costs: grey while off (owner, 2026-12-28). */
export function CostToggle() {
  const { shopCosts } = useSettings();
  return (
    <button className={`cost-toggle${shopCosts ? ' on' : ''}`} role="switch" aria-checked={shopCosts} aria-label="Show costs" title={shopCosts ? 'Hide what items cost' : 'Show what items cost'} onClick={() => setSettings({ shopCosts: !shopCosts })}>
      <img src={coinIcon()} alt="" />
    </button>
  );
}

/**
 * How many pictures are in a row, in the title of the Items box (Discord suggestion, 2026-12-31; it was in Settings). All the way
 * left = as many as it takes to show every item. Only for the pictures-only view.
 */
export function RowsSlider() {
  const { compactCols } = useSettings();
  if (useItemView() !== 'compact') return null;
  const fit = compactCols === COMPACT_FIT;
  return (
    <label className="rows-slider small muted" title={fit ? 'Pictures per row: every item fits on one screen' : `Pictures per row: ${compactCols}. All the way left fits every item on one screen.`}>
      <input
        type="range"
        aria-label="Pictures per row"
        aria-valuetext={fit ? 'Every item on one screen' : String(compactCols)}
        min={COMPACT_MIN - 1}
        max={COMPACT_MAX}
        value={fit ? COMPACT_MIN - 1 : compactCols}
        onChange={(e) => setSettings({ compactCols: Number(e.target.value) < COMPACT_MIN ? COMPACT_FIT : Number(e.target.value) })}
      />
      <span className="rows-n">{fit ? 'Fit' : compactCols}</span>
    </label>
  );
}

/** The box with the items: rows, or pictures sized so that `most` of them fit. */
function ItemRows({ compact, most, label, costs = false, fit = false, children }: { fit?: boolean; compact: boolean; most: number; label?: string; /** Each picture leaves room for its cost under it. */ costs?: boolean; children: ReactNode }) {
  return (
    <div className={`list${compact ? ' compact' : ''}${costs ? ' costs' : ''}`} aria-label={label} {...useFitCols(most, compact, costs, fit)}>
      {children}
    </div>
  );
}

export function ItemBrowser({ data, supplyIds, onPick, onEdit, onHover, onShow, showEnemyItems = false, starting, heroClass = null, numberKeys = false, classLocked = false, heroOptions, stats, alwaysFit = false }: Props) {
  const saved = useMemo(loadSearch, []);
  const [tab, setTab] = useState<SavedSearch['tab']>(saved?.tab ?? 'items');
  const view = useItemView();
  const setView = setItemView;
  const [f, setF] = useState<BrowserFilter & Order>(() => ({ ...(saved?.f ?? START), ...(saved?.manual ? {} : { cls: heroClass ?? '' }) }));
  const [sf, setSf] = useState<BrowserFilter & Order>(() => ({ ...(saved?.sf ?? START), ...(saved?.manual ? {} : { cls: heroClass ?? '' }) }));
  // The class filter follows the hero's class (items for any class always show) until it's picked by hand.
  const manualCls = useRef(saved?.manual ?? false);
  useEffect(() => {
    try {
      localStorage.setItem(SEARCH_KEY, JSON.stringify({ tab, f, sf, manual: manualCls.current } satisfies SavedSearch));
    } catch {
      /* a convenience only */
    }
  }, [tab, f, sf]);
  useEffect(() => {
    if (manualCls.current) return;
    setF((x) => ({ ...x, cls: heroClass ?? '' }));
    setSf((x) => ({ ...x, cls: heroClass ?? '' }));
  }, [heroClass]);
  // Gear isn't listed: the Gear box puts it in the bag.
  const entries = useMemo(
    () => shopEntries(data).filter((e) => showEnemyItems || !data.items.get(e.id)?.enemy_item),
    [data, showEnemyItems],
  );
  const tags = useMemo(() => allTags(entries), [entries]);
  // Outside Testing the class is the mode's hero class(es), whatever was picked before; a hero no longer
  // offered in the hero filter drops out of it.
  const lockCls = (x: BrowserFilter & Order) => (classLocked ? { ...x, cls: heroClass ?? '' } : x);
  const fx = useMemo(() => {
    const x = lockCls(f);
    return heroOptions && x.hero && x.hero !== NO_EXCLUSIVES && !heroOptions.some((h) => h.id === x.hero) ? { ...x, hero: '' } : x;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f, classLocked, heroClass, heroOptions]);
  const sfx = lockCls(sf);
  const { abbrevSearch: abbrev, shopCosts } = useSettings();
  const phone = useMedia(PHONE);
  const shown = useMemo(() => {
    const only = fx.hero ? heroOptions?.find((h) => h.id === fx.hero)?.only : undefined;
    const list = filterEntries(entries, fx, supplyIds, abbrev).filter((e) => !only || only.includes(e.id));
    return directFirst(sortEntries(list, fx.sort), fx.text);
  }, [entries, fx, supplyIds, abbrev, heroOptions]);
  const set = ({ clsByHand, ...patch }: Partial<BrowserFilter & Order> & { clsByHand?: boolean }) => {
    if (clsByHand) manualCls.current = true;
    setF((x) => ({ ...x, ...patch }));
  };
  const heroName = (id: string) => data.heroes.get(id)?.name ?? id;
  const most = useMemo(() => mostPerClass(entries.filter((e) => !data.items.get(e.id)?.enemy_item)), [data, entries]);
  const onStats = tab === 'stats' && !!stats;
  const onStart = tab === 'starting' && !!starting;
  const shopRows = useRef<(DragItem | null)[]>([]);
  shopRows.current = shown.slice(0, 10).map((e) => (e.needsShape ? null : listItem(e.id)));
  useNumberKeys(numberKeys && !onStart && !onStats, shopRows);

  return (
    <>
      {starting && (
        <div className="tabs item-tabs" role="tablist" aria-label="Which items" style={{ marginBottom: 6 }}>
          <button role="tab" aria-selected={!onStart && !onStats} className={!onStart && !onStats ? 'active' : ''} onClick={() => setTab('items')}>
            Shop <span className="tab-items">items</span>
          </button>
          <button role="tab" aria-selected={onStart} className={onStart ? 'active' : ''} onClick={() => setTab('starting')} aria-label={`Starting equipment${starting.heroName ? ` ${starting.used}/${starting.capacity}` : ''}`}>
            Starting <span className="tab-long">equipment </span>
            {starting.heroName ? `${starting.used}/${starting.capacity}` : ''}
          </button>
          {stats && (
            <button role="tab" aria-selected={onStats} className={`${onStats ? 'active' : ''}${stats.changed ? ' changed' : ''}`} title={stats.changed ? 'Some stats are typed over' : undefined} onClick={() => setTab('stats')}>
              Stats
            </button>
          )}
          {!onStats && <ViewToggle view={view} onChange={setView} />}
        </div>
      )}
      {!starting && <ViewToggle view={view} onChange={setView} />}
      {onStats ? (
        stats.body
      ) : onStart ? (
        <StartingList
          s={starting}
          f={sfx}
          classLocked={classLocked}
          set={({ clsByHand, ...patch }) => {
            if (clsByHand) manualCls.current = true;
            setSf((x) => ({ ...x, ...patch }));
          }}
          data={data}
          numberKeys={numberKeys}
          compact={view === 'compact'}
          most={most}
          onShow={onShow}
        />
      ) : (
        <>
          <Filters f={fx} set={set} tags={tags} data={data} classLocked={classLocked} heroOptions={heroOptions} />
          <div className="small muted">
            {shown.length} of {entries.length}. {onShow ? (
              <>
                {phone ? 'Tap one to put it in the bag, or drag it in.' : <><ClickHint />. Or drag it in{numberKeys ? ', or press its number' : ''}.</>}
              </>
            ) : (
              `Click one to put it in the bag, or drag it onto the bag or the storage${numberKeys ? '; or press its number, then click where it goes' : ''}.`
            )}
          </div>
          <ItemRows compact={view === 'compact'} most={most} costs={shopCosts} fit={alwaysFit}>
            {shown.map((e, i) => (
              <div
                key={`${e.kind}:${e.id}`}
                className="list-row"
                style={{ ['--rc' as string]: rarityColor(e.rarity, e.kind === 'gear') }}
                onPointerDown={(ev) => !e.needsShape && dragFromList(ev, e)}
                onMouseDown={noTextSelect}
                onClick={(ev) => !dragJustEnded() && (e.needsShape ? onEdit(e) : clickRow(ev, e.id, false, () => onPick(e), onShow))}
                onMouseEnter={(ev) => onHover?.(e, ev.currentTarget)}
                onMouseLeave={() => onHover?.(null)}
                title={e.name}
              >
                {numberKeys && <Hotkey i={i} on={!e.needsShape} />}
                <span className="swatch" style={{ background: rarityColor(e.rarity, e.kind === 'gear') }} />
                <Icon def={e.def} kind={e.kind} />
                <span className="name">{e.name}</span>
                {e.kind === 'pet_spawn' && <span className="badge">pet</span>}
                {e.classes.length > 0 && <span className="badge class">{e.classes.join('/')}</span>}
                {e.hero && <span className="badge class">🔒{heroName(e.hero)}</span>}
                {supplyIds.has(e.id) && (
                  <span className="badge" title="Can also be brought as starting equipment">
                    starting eq.
                  </span>
                )}
                {shopCosts ? (
                  <span className="cost" title={e.value === null ? 'Cost not known' : `Costs ${e.value} coins`}>
                    {e.value ?? '?'}
                    <img src={coinIcon()} alt="coins" />
                  </span>
                ) : (
                  f.sort === 'value' && <span className="small muted">{e.value ?? '?'}</span>
                )}
                {e.needsShape && <span className="badge err">needs shape</span>}
              </div>
            ))}
          </ItemRows>
        </>
      )}
    </>
  );
}

/** Starting equipment the hero can bring: one of each, within its Supply Ability. Same filters as the shop items. */
function StartingList({ s, f, set, data, numberKeys = false, classLocked = false, compact = false, most, onShow }: { /** Sizes the pictures like the shop list. */ most: number; s: StartingEquipment; f: BrowserFilter & Order; set: (patch: Partial<BrowserFilter & Order> & { clsByHand?: boolean }) => void; data: GameData; numberKeys?: boolean; classLocked?: boolean; compact?: boolean; onShow?: (itemId: string) => void }) {
  const rows = useRef<(DragItem | null)[]>([]);
  useNumberKeys(numberKeys, rows);
  const entries = useMemo(
    () =>
      s.available.map((a) => ({
        a,
        id: a.item.id,
        name: a.item.name,
        aliases: a.item.aliases,
        kind: 'item' as const,
        rarity: a.item.rarity,
        tags: a.item.tags,
        classes: a.item.class_restriction,
        hero: a.item.hero_exclusive ?? null,
        value: a.item.value_unknown ? null : a.item.value,
      })),
    [s.available],
  );
  const tags = useMemo(() => [...new Set(entries.flatMap((e) => e.tags))].sort(), [entries]);
  const abbrev = useSettings().abbrevSearch;
  if (!s.heroName) return <div className="small muted">Pick the build's hero (Hero box) to see their starting equipment.</div>;
  const text = f.text.trim().toLowerCase();
  const sorted = sortEntries(
    entries.filter(
      (e) =>
        searchMatches(e, text, abbrev) &&
        (!f.cls || e.classes.length === 0 || (e.classes as string[]).some((c) => f.cls.split('+').includes(c))) &&
        (!f.rarity || e.rarity === f.rarity) &&
        (!f.tag || e.tags.includes(f.tag)),
    ),
    f.sort,
  );
  // What's in the bag first.
  const list = [...sorted.filter((e) => s.inBag.has(e.id)), ...sorted.filter((e) => !s.inBag.has(e.id))];
  const inUse = entries.filter((e) => s.inBag.has(e.id));
  const blockedOf = (a: AvailableSupply) =>
    s.inBag.has(a.item.id) ? 'Already in the bag (one of each)' : s.used + a.cost > s.capacity ? 'Would go over the Supply Ability' : a.item.shape === null ? 'Needs a shape (Item editor)' : null;
  rows.current = list.slice(0, 10).map(({ a }) => (blockedOf(a) ? null : listItem(a.item.id, true)));
  return (
    <>
      <div className="small">
        {s.heroName}: {s.used} / {s.capacity} Supply points
      </div>
      <div className={`meter${s.used > s.capacity ? ' over' : ''}`}>
        <div style={{ width: `${Math.min(100, (s.used / Math.max(1, s.capacity)) * 100)}%` }} />
      </div>
      <div className="small in-use" aria-label="In use">
        In use: {inUse.length ? inUse.map((e) => e.name).join(', ') : <span className="muted">nothing yet</span>}
      </div>
      <Filters f={f} set={set} tags={tags} data={data} kinds={false} heroes={false} classLocked={classLocked} />
      <div className="small muted">
        {list.length} of {entries.length}. Click one to put it in the bag, or drag it.
      </div>
      <ItemRows compact={compact} most={most} label="Starting equipment list">
        {s.available.length === 0 && (
          <div className="muted small" style={{ padding: 6 }}>
            Nothing unlocked for this class yet (hero stars unlock starting equipment).
          </div>
        )}
        {list.map(({ a }, i) => {
          const inBag = s.inBag.has(a.item.id);
          const blocked = blockedOf(a);
          return (
            <div
              key={a.item.id}
              className={`list-row${inBag ? ' in-bag' : blocked ? ' blocked' : ''}`}
              style={{ ['--rc' as string]: rarityColor(a.item.rarity, false) }}
              role="button"
              aria-disabled={!!blocked}
              title={`${a.item.name}: ${blocked ?? 'click to put it in the bag'}\nUnlocked by ${a.unlockedBy.join(', ')}`}
              onPointerDown={(ev) => !blocked && dragFromList(ev, a.item, true)}
              onMouseDown={noTextSelect}
              onClick={(ev) => !blocked && !dragJustEnded() && clickRow(ev, a.item.id, true, () => s.onAdd(a), onShow)}
            >
              {numberKeys && <Hotkey i={i} on={!blocked} />}
              <span className="swatch" style={{ background: rarityColor(a.item.rarity, false) }} />
              <Icon def={a.item} kind="item" />
              <span className="name">{a.item.name}</span>
              {inBag && <span className="badge ok">✓ in use</span>}
              <span className="small muted">{a.cost} pt</span>
              {inBag && s.onRemove && (
                <button
                  className="small"
                  aria-label={`Take ${a.item.name} out of the bag`}
                  title="Take it out of the bag"
                  onClick={(ev) => {
                    ev.stopPropagation();
                    s.onRemove!(a.item.id);
                  }}
                >
                  ✕
                </button>
              )}
            </div>
          );
        })}
      </ItemRows>
    </>
  );
}
