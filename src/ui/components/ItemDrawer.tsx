/**
 * Side panel for the item clicked in the bag (refined 2026-11-24): a header with its picture, rarity and tags, then
 * its stats on one line (2026-12-14) with their value in the bag and, in blue, right after the Start of Battle
 * effects (glove Haste, Swift, Focus …); a stat opens to show where its bonuses come from. Then what the item does (and to which items under
 * its dots), and what boosts it.
 */
import { IconText, statIcon } from '../keywordIcons';
import { type ReactNode, useState } from 'react';
import type { Item } from '../../engine/loader';
import type { StartStats } from '../../engine/combat/battle';
import type { SynergyEntry } from '../../engine/effects/synergy';
import type { ItemEffect } from '../../engine/model';
import { formatShown } from '../../engine/numbers';
import { type ItemFinalStats, type PctStat, cooldownWithHaste } from '../../engine/stats';
import { imageUrl } from '../staticData';
import { LockPic, Pic } from './Pic';
import { ToggleChip } from './SlotPopout';

/** What an item is worth: its shop price in coins (and what it sells for), or why it has none. */
export type ItemWorth =
  | { kind: 'coins'; coins: number; sells: number }
  | { kind: 'unknown' }
  | { kind: 'starting'; points: number; coins: number | null }
  | { kind: 'none'; why: string };

/** The item's rarity (gear: as equipped), tags and rarity colour. */
export interface ItemLook {
  rarity: string | null;
  tags: string[];
  color: string;
  gear: boolean;
}

export interface ArtifactInfo {
  name: string;
  icon?: string;
  /** null = not owned ("-" in Profile): it does nothing. */
  stars: number | null;
  maxStars: number;
  mainStat: string;
  mainPct: number;
  abilities: { stars: number; text: string }[];
}

/** The weapon's artifact: name and stars, its main stat, and each Special Ability line with the stars it needs. */
function ArtifactSection({ a }: { a: ArtifactInfo }) {
  const owned = a.stars !== null;
  const have = a.stars ?? -1;
  return (
    <section className={`idr-section idr-artifact${owned ? '' : ' not-owned'}`} aria-label="Artifact">
      <h3>
        Artifact <LockPic locked={!owned} icon={a.icon} size={22} alt={a.name} /> <span className="idr-art-name">{a.name}</span>{' '}
        <span className="idr-art-stars" title={owned ? `${a.stars} of ${a.maxStars} stars (set in Profile)` : 'Not owned (set in Profile)'}>
          {owned ? `${a.stars}★` : '- not owned'}
        </span>
      </h3>
      <div className={`idr-row${owned ? '' : ' idr-art-locked'}`}>
        <span className="idr-label">{a.mainStat}</span>
        <span className="idr-val">{owned ? `+${a.mainPct}%` : '-'}</span>
      </div>
      <ul className="idr-effects">
        {a.abilities.map((x, i) => (
          <li key={i} className={x.stars > have ? 'idr-art-locked' : undefined} title={!owned ? 'Not owned' : x.stars > have ? `Needs ${x.stars}★` : undefined}>
            <span className="idr-art-need">{x.stars}★</span> <IconText text={x.text} />
          </li>
        ))}
      </ul>
    </section>
  );
}

interface Props {
  s: ItemFinalStats;
  syn: SynergyEntry | undefined;
  start: StartStats | undefined;
  names: (id: string) => string;
  image?: string;
  worth?: ItemWorth;
  look?: ItemLook;
  /** A line under the title (an item in the storage box: its numbers on its own). */
  note?: string;
  /** A clicked item chip: flash that item in the bag (the card keeps showing what it shows). */
  onFlash?: (id: string) => void;
  /** The floating panel's close button (left out in the docked card). */
  onClose?: () => void;
  /** Shown in the Item box beside the bag instead of floating over the page (user, 2026-12-12). */
  docked?: boolean;
  /** Pinned: it stays while other items are hovered, for comparing. */
  pinned?: boolean;
  onPin?: () => void;
  /** A weapon's artifact (user, 2026-12-12): its stars, main stat and the 0★ / 4★ Special Ability lines. */
  artifact?: ArtifactInfo;
  /** The item database, for the Recipes section (what it's made from and what it makes). */
  items?: ReadonlyMap<string, Item>;
}

/** Recipes open or closed, the same for every item card and kept in this browser. */
const RECIPES_KEY = 'og-sim/item-recipes-open';
/** The Products list in it: closed until asked for, an item can make a lot (tester, 2026-12-15). */
const PRODUCTS_KEY = 'og-sim/item-products-open';
const readOpen = (key: string, byDefault: boolean) => {
  try {
    const v = localStorage.getItem(key);
    return v === null ? byDefault : v === '1';
  } catch {
    return byDefault;
  }
};
const writeOpen = (key: string, open: boolean) => {
  try {
    localStorage.setItem(key, open ? '1' : '0');
  } catch {
    /* a convenience only */
  }
};

/** A small item picture with its name, for the recipes. */
function RecipeChip({ item, into }: { item: Item | undefined; id: string; into?: string }) {
  // Some parts stay in the bag after merging (Anvil).
  const kept = into !== undefined && item?.used_up_by !== undefined && !item.used_up_by.includes(into);
  return (
    <span className="recipe-chip" title={item?.name}>
      {item?.image ? <img src={imageUrl(item.image)} alt="" /> : <span className="recipe-noimg" aria-hidden="true" />}
      <span className="recipe-name">{item?.name ?? '?'}</span>
      {kept && <span className="small muted" title="Not used up by merging">kept</span>}
    </span>
  );
}

/**
 * Recipes (user, 2026-12-12): what the item is merged from and what it merges into (with the other parts),
 * folded under a chevron.
 */
function Recipes({ id, items }: { id: string; items: ReadonlyMap<string, Item> }) {
  const [open, setOpen] = useState(() => readOpen(RECIPES_KEY, true));
  const [products, setProducts] = useState(() => readOpen(PRODUCTS_KEY, false));
  const me = items.get(id);
  if (!me) return null;
  const from = me.components;
  const makes = me.merges_into.filter((p) => items.has(p));
  if (from.length === 0 && makes.length === 0) return null;
  const others = (p: string) => {
    const parts = [...(items.get(p)?.components ?? [])];
    const i = parts.indexOf(id);
    if (i >= 0) parts.splice(i, 1);
    return parts;
  };
  return (
    <details
      className="idr-section idr-recipes"
      open={open}
      onToggle={(e) => {
        const now = e.currentTarget.open;
        if (now === open) return;
        setOpen(now);
        writeOpen(RECIPES_KEY, now);
      }}
    >
      <summary>
        <h3>Recipes</h3>
        <span className="small muted">
          {from.length > 0 ? 'made from parts' : ''}
          {from.length > 0 && makes.length > 0 ? ' · ' : ''}
          {makes.length > 0 ? `makes ${makes.length}` : ''}
        </span>
        <span className="chev" aria-hidden="true">▾</span>
      </summary>
      {from.length > 0 && (
        <div className="recipe-line" aria-label="Made from">
          <span className="recipe-label">Made from</span>
          {from.map((c, i) => (
            <span key={i} className="recipe-part">
              {i > 0 && <span className="recipe-op">+</span>}
              <RecipeChip id={c} item={items.get(c)} into={id} />
            </span>
          ))}
        </div>
      )}
      {makes.length > 0 && (
        // A heading so the "+ part → product" rows read as what this item makes (user, 2026-12-12).
        <button
          type="button"
          className="recipe-label recipe-products"
          aria-expanded={products}
          title={products ? 'Hide what it makes' : 'Show what it makes'}
          onClick={() => {
            writeOpen(PRODUCTS_KEY, !products);
            setProducts(!products);
          }}
        >
          Products <span className="recipe-count">{makes.length}</span>
          <span className="chev" aria-hidden="true">▾</span>
        </button>
      )}
      {makes.length > 0 && products && (
        <ul className="recipe-makes" aria-label="Makes">
          {makes.map((p) => (
            <li key={p} className="recipe-line">
              <span className="recipe-op">+</span>
              {others(p).length === 0 ? <span className="muted small">itself</span> : others(p).map((c, i) => (
                <span key={i} className="recipe-part">
                  {i > 0 && <span className="recipe-op">+</span>}
                  <RecipeChip id={c} item={items.get(c)} into={p} />
                </span>
              ))}
              {/* The arrow and the product stay together; the row never wraps (names shorten instead). */}
              <span className="recipe-part recipe-product">
                <span className="recipe-op">→</span>
                <RecipeChip id={p} item={items.get(p)} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}

/**
 * One row per sentence in "What it does" (user, 2026-12-12): the data splits a sentence into one effect per
 * action ("Become Invincible …" + "and fully Heal HP."), so a part that starts in lower case, or follows one
 * ending with a comma, joins the row before it (an identical repeated part only once; one listed before its
 * sentence starts joins the first row). Targets are combined.
 */
export function joinSentences<T extends { text: string; targets: string[] }>(gives: readonly T[]): { text: string; targets: string[]; parts: T[] }[] {
  const rows: { text: string; targets: string[]; parts: T[] }[] = [];
  // A continuation listed before its sentence starts (Hourglass: the bonus is checked before the Cleanse) waits for it.
  const early: T[] = [];
  const join = (row: { text: string; targets: string[]; parts: T[] }, g: T) => {
    const t = g.text.trim();
    if (!row.text.endsWith(t)) row.text = `${row.text} ${t}`;
    row.targets = [...new Set([...row.targets, ...g.targets])];
    row.parts.push(g);
  };
  for (const g of gives) {
    const t = g.text.trim();
    const last = rows[rows.length - 1];
    if (t && /^[a-z]/.test(t) && !last) early.push(g);
    else if (last && t && (/^[a-z]/.test(t) || /,$/.test(last.text))) join(last, g);
    else if (t && rows.some((r) => r.text.includes(t.replace(/,$/, '')))) {
      // A part already said in full in an earlier row (Hourglass lists its Cleanse once per debuff): no row of its own.
      const row = rows.find((r) => r.text.includes(t.replace(/,$/, '')))!;
      row.targets = [...new Set([...row.targets, ...g.targets])];
      row.parts.push(g);
    } else {
      rows.push({ text: t, targets: [...g.targets], parts: [g] });
      if (rows.length === 1) early.splice(0).forEach((e) => join(rows[0]!, e));
    }
  }
  for (const e of early) rows.push({ text: e.text.trim(), targets: [...e.targets], parts: [e] });
  return rows;
}

const sign = (n: number) => `${n >= 0 ? '+' : ''}${Number(n.toFixed(2))}`;
const pct = (n: number) => `${Number(n.toFixed(1))}%`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const changed = (a: number | null | undefined, b: number | null | undefined) => a != null && b != null && Math.abs(a - b) > 1e-6;

function Worth({ w }: { w: ItemWorth }) {
  const coins = (n: number) => `${n} coin${n === 1 ? '' : 's'}`;
  return (
    <div className="idr-worth small" aria-label="Item value">
      {w.kind === 'coins' && (
        <>
          <span className="idr-coin">{coins(w.coins)}</span> <span className="muted">sells for {coins(w.sells)}</span>
        </>
      )}
      {w.kind === 'unknown' && <span className="warn">Value not known yet (the wiki shows "?")</span>}
      {w.kind === 'starting' && (
        <>
          <span className="idr-coin">{w.points} Supply points</span> <span className="muted">starting equipment{w.coins !== null ? ` · ${coins(w.coins)} in the shop` : ''}</span>
        </>
      )}
      {w.kind === 'none' && <span className="muted">{w.why}</span>}
    </div>
  );
}

/** Where a stat's bonuses come from, one per line. */
function Parts({ stat, unit = '%' }: { stat: PctStat; unit?: string }) {
  if (!stat.parts.length) return null;
  return (
    <ul className="idr-parts">
      {stat.parts.map((c, i) => (
        <li key={i}>
          <span className={c.amount >= 0 ? 'idr-plus' : 'idr-minus'}>
            {sign(c.amount)}
            {unit}
          </span>{' '}
          {c.label}
        </li>
      ))}
    </ul>
  );
}

/** One stat on the item's stat line: an icon (or a short word) and its value in the bag, then its value at battle start
 * when the Start of Battle effects move it; `why` (where its bonuses come from) opens under the line on click. */
interface Stat {
  key: string;
  label: string;
  icon?: string;
  /** A short word instead of an icon (stats with no picture). */
  short?: string;
  bag: number | null | undefined;
  start?: number | null;
  fmt: (n: number) => string;
  why?: ReactNode;
}

/** The item's stats on one line (user, 2026-12-14: "the 5 main stats can be 1 line"); click a stat for its breakdown. */
function StatLine({ stats }: { stats: Stat[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const shown = stats.find((x) => x.key === open && x.why);
  return (
    <section className="idr-section idr-stats-sec" aria-label="Stats">
      <div className="idr-stats">
        {stats.map((x) => {
          const moved = changed(x.bag, x.start);
          const hasBag = x.bag != null;
          const val = hasBag ? x.fmt(x.bag!) : x.start != null ? x.fmt(x.start) : '—';
          const tip = `${x.label}${moved ? `: ${val} in the bag, ${x.fmt(x.start!)} at battle start` : hasBag ? '' : ' (at battle start)'}`;
          const body = (
            <>
              {x.icon ? <img className="kw-icon" src={statIcon(x.icon)} alt="" aria-hidden="true" /> : <span className="idr-stat-word">{x.short ?? x.label}</span>}
              <b className="idr-val">{val}</b>
              {moved && <span className="idr-start up">→{x.fmt(x.start!)}</span>}
            </>
          );
          return x.why ? (
            <button key={x.key} type="button" className={`idr-stat${open === x.key ? ' on' : ''}`} title={tip} aria-label={`${tip}. Where it comes from`} aria-expanded={open === x.key} onClick={() => setOpen((o) => (o === x.key ? null : x.key))}>
              {body}
            </button>
          ) : (
            <span key={x.key} className="idr-stat" title={tip} aria-label={tip}>
              {body}
            </span>
          );
        })}
      </div>
      {shown && (
        <div className="idr-why" aria-label={`${shown.label}: where it comes from`}>
          <b>{shown.label}</b> {shown.why}
        </div>
      )}
    </section>
  );
}

/** The same boost on every item it reaches, so the switch stays on while looking from one item to the next. */
const boostKey = (r: { from: string; index: number }) => `${r.from}:${r.index}`;

/** It acts on the items under its dots (their names are shown); effects that only watch them don't list them. */
const dotBased = (e: ItemEffect) => e.target === 'items_under_dots';

/** An item's name; with `onFlash`, a button that flashes that item in the bag without changing what's shown here. */
const Chip = ({ children, muted, id, onFlash }: { children: ReactNode; muted?: boolean; id?: string; onFlash?: (id: string) => void }) =>
  id && onFlash ? (
    <button type="button" className="idr-chip idr-chip-btn" title="Show it in the bag" onClick={() => onFlash(id)}>
      {children}
    </button>
  ) : (
    <span className={`idr-chip${muted ? ' muted' : ''}`}>{children}</span>
  );

export function ItemDrawer({ s, syn, start, names, image, worth, look, note, onClose, docked = false, pinned = false, onPin, items, onFlash, artifact }: Props) {
  const [boosted, setBoosted] = useState<ReadonlySet<string>>(() => new Set());
  const d = s.damage;
  const stats: Stat[] = [];
  if (d)
    stats.push({
      key: 'dmg', label: d.hits > 1 ? `DMG × ${d.hits} hits` : 'DMG', icon: 'attack_dmg', bag: d.perHit, start: start?.damagePerHit, fmt: d.hits > 1 ? (n) => `${formatShown(n)}×${d.hits}` : formatShown,
      why: (
        <>
          <div className="small">
            {d.ratio.ratio !== null ? Number(d.ratio.ratio.toFixed(4)) : '?'}× ATK = {formatShown(d.base)}, × {d.modifier.toFixed(2)}
            {d.ratio.range && <span className="muted"> (observed {d.ratio.range.lo.toFixed(3)}–{d.ratio.range.hi.toFixed(3)}×)</span>}
          </div>
          <Parts stat={d.typePct} />
          <Parts stat={d.allPct} />
        </>
      ),
    });
  if (start?.skillDamagePerHit != null) stats.push({ key: 'skill', label: 'Skill DMG', short: 'Skill', bag: null, start: start.skillDamagePerHit, fmt: formatShown });
  // Haste that only works for a while (Celestial Shield's 35% while Invincible) isn't in the item's time; its switch counts it in.
  const cd = s.cooldown;
  const forNow = (e: ItemEffect) => !!cd && e.action === 'add_stat_pct' && e.stat === 'haste_pct' && !!e.amount && e.trigger !== 'passive' && e.trigger !== 'battle_start';
  const boosts = syn?.receives.filter((r) => forNow(r.effect)) ?? [];
  const counted = boosts.filter((r) => boosted.has(boostKey(r))).reduce((n, r) => n + r.effect.amount!, 0);
  const withBoost = (haste: number) => cooldownWithHaste(cd!.base, start?.cooldown ?? cd!.final, haste, cd!.min);
  if (s.cooldown)
    stats.push({
      key: 'cd', label: 'Cooldown', icon: 'cooldown', bag: s.cooldown.final, start: counted ? withBoost(counted) : start?.cooldown, fmt: (n) => `${n.toFixed(2)}s`,
      why: (
        <>
          <div className="small">Base {s.cooldown.base}s, haste {sign(s.cooldown.haste.total)}%</div>
          <Parts stat={s.cooldown.haste} />
        </>
      ),
    });
  if (s.castS)
    stats.push({
      key: 'cast', label: 'Cast time', short: 'Cast', bag: s.castS, fmt: (n) => `${n}s`,
      why: (
        <div className="small">
          From starting an attack to its hit; the cooldown keeps running. <span className="badge" title="The game doesn't show it. Worked out from raid recordings.">assumption</span>
        </div>
      ),
    });
  if (s.accuracy)
    stats.push({
      key: 'acc', label: 'Accuracy', icon: 'accuracy', bag: s.accuracy.total, start: start?.accuracy, fmt: pct,
      why: (
        <>
          <div className="small muted">Before the opponent's evasion; over 100% cancels Dodge.</div>
          <Parts stat={s.accuracy} />
        </>
      ),
    });
  if (s.critChance) stats.push({ key: 'crit', label: 'Crit rate', icon: 'crit_rate', bag: s.critChance.capped, start: start?.critChancePct, fmt: pct, why: s.critChance.parts.length ? <Parts stat={s.critChance} /> : undefined });
  if (s.critDamage) stats.push({ key: 'critdmg', label: 'Crit DMG', icon: 'critical_dmg_vulnerability', bag: s.critDamage.total, start: start?.critDamagePct, fmt: (n) => `+${pct(n)}`, why: s.critDamage.parts.length ? <Parts stat={s.critDamage} /> : undefined });
  for (const [k, v] of Object.entries(s.effectValues))
    stats.push({ key: `fx-${k}`, label: cap(k.replace(/_/g, ' ')), bag: v.value, fmt: formatShown, why: <div className="small muted">{v.ratio.ratio !== null ? Number(v.ratio.ratio.toFixed(4)) : '?'}× {v.scalesWith.toUpperCase()}</div> });
  // An item's effect on itself (Friendly Dog's extra attack) is under "What it does": it isn't boosted by itself.
  const boosts = syn?.receives.filter((r) => r.from !== s.instanceId) ?? [];
  return (
    <aside className={`item-drawer${docked ? ' docked' : ''}${pinned ? ' pinned' : ''}`} aria-label={pinned ? `Pinned: ${s.name}` : 'Item details'} style={{ ['--rc' as string]: look?.color ?? 'var(--border)' }}>
      <header className="idr-head">
        <div className="idr-icon">{image ? <img src={imageUrl(image)} alt="" /> : <span aria-hidden="true">{s.name.charAt(0)}</span>}</div>
        <div className="idr-title">
          <h2 title={s.instanceId}>{s.name}</h2>
          <div className="idr-sub">
            {look?.rarity && <span className="idr-rarity">{cap(look.rarity)}</span>}
            {(look?.gear || s.kind === 'gear') && <span className="idr-tag">gear</span>}
            {look?.tags.filter((t) => t !== 'gear').map((t) => (
              <span key={t} className="idr-tag">
                {t}
              </span>
            ))}
          </div>
        </div>
        {onPin && (
          <button className={`idr-pin${pinned ? ' on' : ''}`} aria-pressed={pinned} aria-label={pinned ? `Unpin ${s.name}` : `Pin ${s.name} to compare`} title={pinned ? 'Unpin' : 'Pin it here to compare with the items you hover'} onClick={onPin}>
            📌
          </button>
        )}
        {onClose && (
          <button className="idr-close" aria-label="Close item details" onClick={onClose}>
            ✕
          </button>
        )}
      </header>
      {note && <div className="small muted idr-note">{note}</div>}
      {worth && <Worth w={worth} />}

      {stats.length > 0 && <StatLine stats={stats} />}

      {syn && (syn.gives.length > 0 || syn.textOnly) && (
        <section className="idr-section" aria-label="What it does">
          <h3>What it does</h3>
          <ul className="idr-effects">
            {joinSentences(syn.gives).map((g, i) => (
              <li key={i}>
                <div><IconText text={g.text} /></div>
                {g.parts.some((x) => dotBased(x.effect)) && (
                  <div className="idr-targets">
                    {g.targets.length ? g.targets.map((t, j) => <Chip key={j} id={t} onFlash={onFlash}>{names(t)}</Chip>) : <Chip muted>no item under its dots</Chip>}
                  </div>
                )}
              </li>
            ))}
          </ul>
          {syn.textOnly && (
            <div className="idr-textonly">
              <div className="small">
                <b>{syn.partial ? 'Also (not simulated yet):' : 'Not simulated yet:'}</b>
              </div>
              <div className="small" style={{ whiteSpace: 'pre-wrap' }}>
                {syn.textOnly}
              </div>
            </div>
          )}
          {syn.dotTargets.length > 0 && (
            <div className="idr-targets small">
              <span className="muted">Its dots touch</span> {syn.dotTargets.map((t, j) => <Chip key={j} id={t} onFlash={onFlash}>{names(t)}</Chip>)}
            </div>
          )}
        </section>
      )}

      {artifact && <ArtifactSection a={artifact} />}

      {boosts.length > 0 && (
        <section className="idr-section" aria-label="Boosted by">
          <h3>Boosted by</h3>
          <ul className="idr-effects">
            {boosts.map((r, i) => (
              <li key={i}>
                <Chip id={r.from} onFlash={onFlash}>{r.fromName}</Chip> <span><IconText text={r.text} /></span>
                {boosts.includes(r) && (
                  <div className="idr-boost">
                    <ToggleChip
                      on={boosted.has(boostKey(r))}
                      title="Show this item's cooldown with this Haste counted in"
                      onChange={(on) => setBoosted((b) => { const n = new Set(b); if (on) n.add(boostKey(r)); else n.delete(boostKey(r)); return n; })}
                    >
                      Count it in
                    </ToggleChip>
                    <span>
                      <img className="kw-icon" src={statIcon('cooldown')} alt="Cooldown" /> {(start?.cooldown ?? cd!.final).toFixed(2)}s → <b className="idr-plus">{withBoost(r.effect.amount!).toFixed(2)}s</b>
                    </span>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {items && s.kind === 'item' && <Recipes id={s.itemId} items={items} />}
    </aside>
  );
}
