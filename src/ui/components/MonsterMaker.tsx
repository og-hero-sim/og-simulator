/**
 * Monster builder (Developer page; user, 2026-12-12: a dev tool, monsters mostly come in as screenshots): rebuild a monster they met (name, combat power, HP, starting Block and
 * every item in its 6×5 bag, making any item the simulator doesn't have) and copy it as a code to send. The same
 * page loads a code back so it can be checked. The code format: engine/saves/monsterCode.ts, docs/monster-code.md.
 */
import { IconText, plainDots } from '../keywordIcons';
import { type KeyboardEvent, useEffect, useMemo, useState } from 'react';
import type { GameData } from '../../engine/loader';
import { formatFootprint, parseFootprint } from '../../engine/bag';
import { parseAbbrev } from '../../engine/numbers';
import {
  type CustomMonsterItem,
  type MonsterItemRef,
  type MonsterSubmission,
  cellName,
  decodeMonsterCode,
  emptyMonster,
  encodeMonsterCode,
} from '../../engine/saves/monsterCode';
import { knownTags } from '../state/editor';
import {
  BEFORE_LINK_KEY,
  LOCAL_KEY,
  blankCustomItem,
  customFromGame,
  monsterIssues,
  movePlacement,
  nameOf,
  occupancy,
  place,
  placementColors,
  removeCustomItem,
  removePlacement,
  tryPlace,
  updateCustomItem,
} from '../state/monsterOps';
import { imageUrl } from '../staticData';
import { rarityColor } from './BagGrid';
import { type EffectDraft, EffectForm, abilityCatalog } from './EffectForm';
import { Num, ShapeEditor, TagInput } from './ItemEditor';
import { PicSelect } from './PicSelect';
import { SearchInput } from './SearchInput';

const CELL = 44;
const RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary'] as const;

function loadDraft(): MonsterSubmission {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (raw) return { ...emptyMonster(), ...(JSON.parse(raw) as MonsterSubmission) };
  } catch {
    /* a fresh one */
  }
  return emptyMonster();
}

/** A box for game numbers: "12.5M", "830K" or plain digits. */
function GameNumber({ value, onChange, label, placeholder }: { value: number | undefined; onChange: (v: number | undefined) => void; label: string; placeholder?: string }) {
  const [text, setText] = useState(value === undefined ? '' : String(value));
  const [bad, setBad] = useState(false);
  useEffect(() => {
    // A value set from outside (a loaded code, Start over) replaces what's typed.
    let typed: number | undefined;
    try {
      typed = text.trim() ? parseAbbrev(text.trim()) : undefined;
    } catch {
      typed = NaN;
    }
    if (typed !== value) {
      setText(value === undefined ? '' : String(value));
      setBad(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <span>
      <input
        aria-label={label}
        value={text}
        placeholder={placeholder}
        style={{ width: 110 }}
        onChange={(e) => {
          setText(e.target.value);
          const t = e.target.value.trim().replace(/,/g, '');
          if (!t) {
            setBad(false);
            return onChange(undefined);
          }
          try {
            onChange(parseAbbrev(t));
            setBad(false);
          } catch {
            setBad(true);
          }
        }}
      />
      {bad && <span className="field-warn"> like 12.5M</span>}
    </span>
  );
}

/** A monster from a test link; the open draft is kept aside first. */
function fromLink(code: string): { monster: MonsterSubmission; lines: string[] } | { error: string } {
  try {
    const d = decodeMonsterCode(code);
    try {
      const before = localStorage.getItem(LOCAL_KEY);
      if (before) localStorage.setItem(BEFORE_LINK_KEY, before);
    } catch {
      /* a convenience only */
    }
    return { monster: d.monster, lines: [`Loaded ${d.monster.name || 'the monster'} from a test link.`, ...d.warnings] };
  } catch (e) {
    return { error: `That test link doesn't hold a monster: ${(e as Error).message}.` };
  }
}

export function MonsterMaker({ data, linkCode }: { data: GameData; linkCode?: string | null }) {
  const [linked] = useState(() => (linkCode ? fromLink(linkCode) : null));
  const [m, setM] = useState<MonsterSubmission>(() => (linked && 'monster' in linked ? linked.monster : loadDraft()));
  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify(m));
    } catch {
      /* a convenience only */
    }
  }, [m]);
  /** The item being put in the bag (follows the mouse), and how it's turned. */
  const [pick, setPick] = useState<MonsterItemRef | null>(null);
  const [rotation, setRotation] = useState(0);
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  /** The placed item clicked on (its number in placements). */
  const [sel, setSel] = useState<number | null>(null);
  /** The custom item open in the editor. */
  const [editing, setEditing] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [paste, setPaste] = useState('');
  const [loadMsg, setLoadMsg] = useState<{ ok: boolean; lines: string[] } | null>(() =>
    linked ? ('monster' in linked ? { ok: true, lines: linked.lines } : { ok: false, lines: [linked.error] }) : null,
  );
  const [canRestore, setCanRestore] = useState(() => {
    try {
      return !!linked && 'monster' in linked && localStorage.getItem(BEFORE_LINK_KEY) !== null;
    } catch {
      return false;
    }
  });
  const restoreDraft = () => {
    try {
      const raw = localStorage.getItem(BEFORE_LINK_KEY);
      if (raw) setM({ ...emptyMonster(), ...(JSON.parse(raw) as MonsterSubmission) });
      localStorage.removeItem(BEFORE_LINK_KEY);
    } catch {
      /* nothing to bring back */
    }
    setCanRestore(false);
    setLoadMsg(null);
  };
  const [copied, setCopied] = useState(false);
  const [abilitySearch, setAbilitySearch] = useState('');
  const catalog = useMemo(() => abilityCatalog(data), [data]);
  const tags = useMemo(() => knownTags(data), [data]);

  const gameItems = useMemo(
    () =>
      [...data.items.values()]
        .filter((i) => i.shape && i.kind === 'item' && (!i.enemy_item || i.id === 'junk'))
        .sort((a, b) => (a.id === 'junk' ? -1 : b.id === 'junk' ? 1 : a.name.localeCompare(b.name))),
    [data],
  );
  const shownGame = search.trim() ? gameItems.filter((i) => i.name.toLowerCase().includes(search.trim().toLowerCase())) : gameItems;

  const occ = occupancy(m);
  const colors = placementColors(m);
  const issues = monsterIssues(m, data);
  const code = useMemo(() => {
    try {
      return { text: encodeMonsterCode(m), error: null };
    } catch (e) {
      return { text: '', error: (e as Error).message };
    }
  }, [m]);
  const ghost = pick && hover ? tryPlace(m, data, pick, { ...hover, rotation }) : null;

  const say = (s: string | null) => setNote(s);
  const turn = () => {
    if (pick) return setRotation((r) => (r + 90) % 360);
    if (sel === null) return;
    const p = m.placements[sel]!;
    const r = movePlacement(m, data, sel, { x: p.x, y: p.y, rotation: (p.rotation + 90) % 360 });
    if (typeof r === 'string') say(`Can't turn it here: ${r}`);
    else (setM(r), say(null));
  };
  const clickCell = (x: number, y: number) => {
    if (pick) {
      const r = place(m, data, pick, { x, y, rotation });
      if (typeof r === 'string') return say(r);
      setM(r);
      say(null);
      return;
    }
    const i = occ[y * m.bag.width + x]!;
    setSel(i >= 0 ? i : null);
  };
  const pickUp = (i: number) => {
    const p = m.placements[i]!;
    setM(removePlacement(m, i));
    setPick(p.item);
    setRotation(p.rotation);
    setSel(null);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'r' || e.key === 'R') turn();
    else if (e.key === 'Escape') (setPick(null), setSel(null));
    else if ((e.key === 'Delete' || e.key === 'Backspace') && sel !== null) (setM(removePlacement(m, sel)), setSel(null));
  };

  const setCustom = (i: number, next: CustomMonsterItem) => {
    const r = updateCustomItem(m, data, i, next);
    setM(r.monster);
    if (r.removed) say(`${r.removed} ${next.name} no longer fit${r.removed === 1 ? 's' : ''} where ${r.removed === 1 ? 'it was' : 'they were'} and left the bag.`);
  };
  const addCustom = (c: CustomMonsterItem) => {
    setM({ ...m, custom_items: [...m.custom_items, c] });
    setEditing(m.custom_items.length);
    setPick({ kind: 'custom', index: m.custom_items.length });
    setRotation(0);
  };

  const load = () => {
    try {
      const d = decodeMonsterCode(paste);
      setM(d.monster);
      setPick(null);
      setSel(null);
      setEditing(null);
      setLoadMsg({ ok: true, lines: [`Loaded ${d.monster.name || 'the monster'} (format ${d.version}).`, ...d.warnings] });
    } catch (e) {
      setLoadMsg({ ok: false, lines: [`Couldn't read it: ${(e as Error).message}.`] });
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  // ---------------------------------------------------------------- drawing

  const pictureOf = (ref: MonsterItemRef) => {
    if (ref.kind !== 'game') return null;
    const it = data.items.get(ref.id);
    return it?.image ? imageUrl(it.image) : null;
  };
  const colorOf = (ref: MonsterItemRef) => rarityColor(ref.kind === 'game' ? (data.items.get(ref.id)?.rarity ?? 'common') : (m.custom_items[ref.index]?.rarity ?? 'common'));
  const short = (s: string) =>
    s
      .split(/\s+/)
      .map((w) => w[0])
      .join('')
      .slice(0, 3)
      .toUpperCase();

  const ed = editing !== null ? m.custom_items[editing] : undefined;
  const found = ed && abilitySearch.trim() ? catalog.filter((c) => `${c.source} ${c.text} ${c.effect.action} ${c.effect.trigger}`.toLowerCase().includes(abilitySearch.toLowerCase())).slice(0, 30) : [];
  const footprint = ed && ed.shape.length ? formatFootprint(ed.shape, ed.dots) : undefined;

  const selP = sel !== null ? m.placements[sel] : undefined;
  /** A thick dark edge where a cell meets anything that isn't the same item, none inside it, so each item's outline is clear (user, 2026-12-13). */
  const edges = (i: number, o: number) => {
    const w = m.bag.width;
    const [x, y] = [i % w, Math.floor(i / w)];
    const same = (nx: number, ny: number) => nx >= 0 && ny >= 0 && nx < w && ny < m.bag.height && occ[ny * w + nx] === o;
    const edge = o === sel ? '3px solid var(--accent)' : '2px solid rgba(0, 0, 0, 0.85)';
    const side = (s: boolean) => (s ? '0px solid transparent' : edge);
    return { borderTop: side(same(x, y - 1)), borderBottom: side(same(x, y + 1)), borderLeft: side(same(x - 1, y)), borderRight: side(same(x + 1, y)) };
  };

  return (
    <div className="main monster-maker">
      {/* Items to put in the bag */}
      <div className="stack">
        <div className="panel">
          <h2>Items</h2>
          <div className="small muted">Click an item, then a bag cell. R turns it.</div>
          <h3>Made by you ({m.custom_items.length})</h3>
          {/* User, 2026-12-12: items that do nothing aren't made as their own items: they're all Junk. */}
          <div className="small muted">An item that does nothing? Use Junk.</div>
          <div className="list">
            {m.custom_items.map((c, i) => {
              const ref: MonsterItemRef = { kind: 'custom', index: i };
              const active = pick?.kind === 'custom' && pick.index === i;
              return (
                <div key={i} className={`list-row${active ? ' active' : ''}`} style={{ cursor: 'pointer' }} onClick={() => (setPick(ref), setRotation(0), setSel(null))}>
                  <span className="icon" style={{ background: colorOf(ref), borderRadius: 4, fontSize: 10 }}>
                    {short(c.name)}
                  </span>
                  <span style={{ flex: 1 }}>{c.name || `Custom item ${i + 1}`}</span>
                  <button className="small" aria-label={`Edit ${c.name}`} onClick={(e) => (e.stopPropagation(), setEditing(i))}>
                    ✎
                  </button>
                </div>
              );
            })}
          </div>
          <div className="row" style={{ margin: '6px 0', flexWrap: 'wrap' }}>
            <button className="primary" onClick={() => addCustom(blankCustomItem(m.custom_items.length + 1))}>
              + New item
            </button>
            <PicSelect
              label="Copy a game item to change"
              value=""
              placeholder="Copy a game item…"
              options={gameItems.filter((i) => i.id !== 'junk').map((i) => ({ value: i.id, label: i.name, src: i.image ? imageUrl(i.image) : undefined, color: rarityColor(i.rarity) }))}
              onChange={(id) => {
                const c = id ? customFromGame(data, id) : null;
                if (c) addCustom(c);
              }}
            />
          </div>
          <h3>Game items</h3>
          <SearchInput aria-label="Search game items" placeholder="Search items" value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="list" style={{ maxHeight: 420, overflow: 'auto' }}>
            {shownGame.map((i) => {
              const active = pick?.kind === 'game' && pick.id === i.id;
              return (
                <div key={i.id} className={`list-row${active ? ' active' : ''}`} style={{ cursor: 'pointer' }} title={plainDots(i.effect_text ?? "")} onClick={() => (setPick({ kind: 'game', id: i.id }), setRotation(0), setSel(null))}>
                  <span className="icon" style={{ background: i.image ? undefined : rarityColor(i.rarity), borderRadius: 4 }}>
                    {i.image ? <img src={imageUrl(i.image)} alt="" /> : null}
                  </span>
                  {i.name}
                  {i.id === 'junk' && <span className="small muted"> 1×1, does nothing (can be Sealed)</span>}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* The monster and its bag */}
      <div className="stack">
        <div className="panel">
          <h2>Monster</h2>
          <div className="form-grid" style={{ gridTemplateColumns: '120px minmax(0, 1fr)' }}>
            <label>Name</label>
            <input aria-label="Monster name" value={m.name} placeholder="Goblin Minion" onChange={(e) => setM({ ...m, name: e.target.value })} />
            {/* No grade picker (owner): boss comes from the wave (4, 8, 12, boss rush); other monsters go by their name. */}
            {m.grade === 'boss' && (
              <>
                <label>Grade</label>
                <span className="muted" title="Set from the round: rounds 4, 8 and 12, and every boss rush round, are boss rounds.">Boss (boss round)</span>
              </>
            )}
            <label>Combat power</label>
            <GameNumber label="Monster combat power" value={m.combat_power} placeholder="1.2M" onChange={(v) => setM({ ...m, combat_power: v })} />
            <label>HP</label>
            <GameNumber label="Monster HP" value={m.hp} placeholder="12.5M" onChange={(v) => setM({ ...m, hp: v })} />
            <label>Starting Block</label>
            <GameNumber label="Monster starting Block" value={m.block} placeholder="none" onChange={(v) => setM({ ...m, block: v })} />
            <label>Notes</label>
            <input aria-label="Notes" value={m.notes ?? ''} placeholder="Where you met it (optional)" onChange={(e) => setM({ ...m, notes: e.target.value || undefined })} />
          </div>
        </div>

        <div className="panel">
          <h2>
            Bag <span className="small muted">{m.bag.width} × {m.bag.height}</span>
          </h2>
          <div className="row" style={{ gap: 6, marginBottom: 6, flexWrap: 'wrap' }}>
            {pick ? (
              <>
                <span className="small">
                  Placing <b>{nameOf(m, data, pick)}</b>
                </span>
                <button className="small" onClick={turn}>
                  ⟳ Turn (R)
                </button>
                <button className="small" onClick={() => setPick(null)}>
                  Done
                </button>
              </>
            ) : selP ? (
              <>
                <span className="small">
                  <b>{nameOf(m, data, selP.item)}</b>
                </span>
                <button className="small" onClick={turn}>
                  ⟳ Turn
                </button>
                <button className="small" onClick={() => pickUp(sel!)}>
                  Move
                </button>
                <button className="small" onClick={() => (setM(removePlacement(m, sel!)), setSel(null))}>
                  Remove
                </button>
              </>
            ) : (
              <span className="small muted">Pick an item on the left to place it.</span>
            )}
          </div>
          <div className="mm-bag-row">
            <div
              className="monster-bag"
              role="grid"
              aria-label="Monster bag"
              tabIndex={0}
              onKeyDown={onKey}
              onMouseLeave={() => setHover(null)}
              style={{ position: 'relative', width: CELL * m.bag.width, height: CELL * m.bag.height }}
            >
              {occ.map((o, i) => {
                const x = i % m.bag.width;
                const y = Math.floor(i / m.bag.width);
                const g = ghost?.cells.includes(i);
                const p = o >= 0 ? m.placements[o]! : null;
                const pic = p ? pictureOf(p.item) : null;
                return (
                  <div
                    key={i}
                    role="gridcell"
                    aria-label={`${cellName(i, m.bag.width)}${p ? `: ${nameOf(m, data, p.item)}` : ''}`}
                    className={`mcell${p ? ' filled' : ''}${o === sel && o >= 0 ? ' selected' : ''}${g ? (ghost!.problem ? ' ghost-bad' : ' ghost-ok') : ''}`}
                    style={{ left: x * CELL, top: y * CELL, width: CELL, height: CELL, ...(p && !g ? { background: pic ? `color-mix(in srgb, ${colors[o]} 55%, var(--panel-2))` : colors[o], ...edges(i, o) } : {}) }}
                    onMouseEnter={() => setHover({ x, y })}
                    onClick={() => clickCell(x, y)}
                  />
                );
              })}
              {m.placements.map((p, i) => {
                const xs = p.cells.map((c) => c % m.bag.width);
                const ys = p.cells.map((c) => Math.floor(c / m.bag.width));
                const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
                const [w, h] = [Math.max(...xs) - x0 + 1, Math.max(...ys) - y0 + 1];
                const pic = pictureOf(p.item);
                const turned = p.rotation % 180 !== 0;
                return (
                  <div key={i} className="mitem" style={{ left: x0 * CELL, top: y0 * CELL, width: w * CELL, height: h * CELL }}>
                    {pic ? (
                      <img
                        src={pic}
                        alt=""
                        style={{ width: (turned ? h : w) * CELL * 0.85, height: (turned ? w : h) * CELL * 0.85, objectFit: 'contain', transform: `rotate(${p.rotation}deg)` }}
                      />
                    ) : (
                      <span className={`mlabel${w === 1 ? ' narrow' : ''}`} lang="en">{nameOf(m, data, p.item)}</span>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="mm-in-bag">
              <h3>In the bag ({m.placements.length})</h3>
              <div className="list small">
                {m.placements.map((p, i) => (
                  <div key={i} className={`list-row${sel === i ? ' active' : ''}`} style={{ cursor: 'pointer' }} onClick={() => (setSel(i), setPick(null))}>
                    <span className="mswatch" style={{ background: colors[i] }}>
                      {pictureOf(p.item) && <img src={pictureOf(p.item)!} alt="" />}
                    </span>
                    <span className="mname">{nameOf(m, data, p.item)}</span>
                    <span className="mono muted">{p.cells.map((c) => cellName(c, m.bag.width)).join(' ')}</span>
                  </div>
                ))}
                {!m.placements.length && <div className="muted">Empty.</div>}
              </div>
            </div>
          </div>
          {note && <div className="issue warning" style={{ marginTop: 6 }}>{note}</div>}
        </div>

        {ed && editing !== null && (
          <div className="panel">
            <h2>
              {ed.name || 'New item'}{' '}
              <button className="small" onClick={() => setPick({ kind: 'custom', index: editing })}>
                Place it
              </button>{' '}
              <button
                className="small"
                onClick={() => {
                  setM(removeCustomItem(m, editing));
                  setEditing(null);
                  setPick(null);
                  setSel(null);
                }}
              >
                Delete item
              </button>{' '}
              <button className="small" onClick={() => setEditing(null)}>
                Close
              </button>
            </h2>
            {ed.based_on && <div className="small muted">Copied from {data.items.get(ed.based_on)?.name ?? ed.based_on}: change anything that's different on this monster.</div>}
            <div className="form-grid" style={{ gridTemplateColumns: '150px minmax(0, 1fr)' }}>
              <label>Name</label>
              <input aria-label="Item name" value={ed.name} onChange={(e) => setCustom(editing, { ...ed, name: e.target.value })} />
              <label>Rarity</label>
              <div className="row" role="radiogroup" aria-label="Item rarity" style={{ flexWrap: 'wrap', gap: 4 }}>
                {RARITIES.map((r) => (
                  <button key={r} role="radio" aria-checked={ed.rarity === r} className={`small${ed.rarity === r ? ' primary' : ''}`} style={{ borderLeft: `4px solid ${rarityColor(r)}` }} onClick={() => setCustom(editing, { ...ed, rarity: r })}>
                    {r}
                  </button>
                ))}
              </div>
              <label>Weapon damage</label>
              <GameNumber label="Weapon damage" value={ed.damage} placeholder="as shown, e.g. 48.5K" onChange={(v) => setCustom(editing, { ...ed, damage: v })} />
              <label>Cooldown (s)</label>
              <Num label="Cooldown" value={ed.cooldown} onChange={(v) => setCustom(editing, { ...ed, cooldown: v })} />
              <label>Accuracy %</label>
              <Num label="Accuracy" value={ed.accuracy} onChange={(v) => setCustom(editing, { ...ed, accuracy: v })} />
              <label>Crit chance %</label>
              <Num label="Crit chance" value={ed.crit_chance} onChange={(v) => setCustom(editing, { ...ed, crit_chance: v })} />
              <label>Hits per attack</label>
              <Num label="Hits" step="1" value={ed.hits} onChange={(v) => setCustom(editing, { ...ed, hits: v && v >= 1 ? Math.round(v) : undefined })} />
              <label>Tags</label>
              <TagInput value={ed.tags} known={tags} onChange={(v) => setCustom(editing, { ...ed, tags: v })} />
              <label>What it says</label>
              <textarea aria-label="Item description" rows={3} value={ed.effect_text ?? ''} placeholder="Copy the item's text from the game" onChange={(e) => setCustom(editing, { ...ed, effect_text: e.target.value || undefined })} />
            </div>
            <h3>Shape and item dots</h3>
            <ShapeEditor
              key={editing}
              footprint={footprint}
              onChange={(fp) => {
                if (!fp) return setCustom(editing, { ...ed, shape: [], dots: [] });
                try {
                  const f = parseFootprint(fp);
                  setCustom(editing, { ...ed, shape: f.cells, dots: f.dots });
                } catch {
                  /* only dots so far: wait for a cell */
                }
              }}
            />
            <details style={{ marginTop: 8 }}>
              <summary>Abilities for the simulator ({ed.effects?.length ?? 0}, optional)</summary>
              <div className="small muted">If you know how to, pick abilities that match the text. The text above is what counts.</div>
              <SearchInput aria-label="Search abilities" placeholder="Search abilities: burn, stun, heal…" value={abilitySearch} onChange={(e) => setAbilitySearch(e.target.value)} />
              {found.length > 0 && (
                <div className="list small" style={{ maxHeight: 200 }}>
                  {found.map((c) => (
                    <div key={c.key} className="list-row" style={{ cursor: 'pointer' }} onClick={() => (setCustom(editing, { ...ed, effects: [...(ed.effects ?? []), structuredClone(c.effect)] }), setAbilitySearch(''))}>
                      <span className="muted">{c.source}:</span> <IconText text={c.text} />
                    </div>
                  ))}
                </div>
              )}
              {(ed.effects ?? []).map((e, i) => (
                <EffectForm
                  key={i}
                  data={data}
                  effect={e as EffectDraft}
                  onChange={(next) => setCustom(editing, { ...ed, effects: (ed.effects ?? []).map((x, j) => (j === i ? next : x)) })}
                  onRemove={() => setCustom(editing, { ...ed, effects: (ed.effects ?? []).filter((_, j) => j !== i) })}
                />
              ))}
            </details>
          </div>
        )}
      </div>

      {/* Code */}
      <div className="stack">
        <div className="panel">
          <h2>Code</h2>
          {issues.map((i) => (
            <div key={i.text} className={`issue ${i.level}`}>
              {i.text}
            </div>
          ))}
          {code.error ? (
            <div className="issue error">{code.error}</div>
          ) : (
            <>
              <textarea aria-label="Monster code" readOnly rows={5} value={code.text} style={{ width: '100%' }} onFocus={(e) => e.target.select()} />
              <div className="row">
                <button className="primary" disabled={issues.some((i) => i.level === 'error')} onClick={() => void copy()}>
                  {copied ? 'Copied ✓' : 'Copy code'}
                </button>
                <span className="small muted">{code.text.length} characters</span>
              </div>
            </>
          )}
        </div>
        <div className="panel">
          <h2>Load a code</h2>
          <textarea aria-label="Paste a monster code" rows={4} value={paste} placeholder="Paste a monster code (starts with M)" style={{ width: '100%' }} onChange={(e) => setPaste(e.target.value)} />
          <div className="row">
            <button disabled={!paste.trim()} onClick={load}>
              Load (replaces this monster)
            </button>
            <button
              onClick={() => {
                setM(emptyMonster());
                setPick(null);
                setSel(null);
                setEditing(null);
                setLoadMsg(null);
              }}
            >
              Start over
            </button>
            {canRestore && <button onClick={restoreDraft}>Back to my draft</button>}
          </div>
          {loadMsg?.lines.map((l) => (
            <div key={l} className={`issue ${loadMsg.ok ? 'warning' : 'error'}`} style={loadMsg.ok && l === loadMsg.lines[0] ? { background: 'none', color: 'inherit' } : undefined}>
              {l}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
