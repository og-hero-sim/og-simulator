/** A hero's Dragon's Blessings: the list in the Profile tab and the popup box in the Build tab. */
import { IconText } from '../keywordIcons';
import { useCallback, useRef, useState } from 'react';
import { PHONE, useMedia } from '../useMedia';
import { Chips, SlotHost } from './SlotPopout';
import type { GameData, Hero } from '../../engine/loader';
import { type BlessingValue, PetRarity, type Profile, RARITIES, type Rarity } from '../../engine/model';
import { blessingText } from '../state/blessingText';
import { rarityColor } from './BagGrid';
import { TrashIcon } from './BuildPicker';
import { BlessingChips } from './BlessingChips';
import { BlessingImport, BlessingImportButton } from './BlessingImport';
import { NumInput } from './NumInput';
import { PicSelect } from './PicSelect';
import { cap } from '../words';
import type { OwnedHero, Update } from './setupTypes';

type Blessing = GameData['blessings'] extends Map<string, infer B> ? B : never;

const showRange = (v: BlessingValue | undefined) => (!v ? '—' : 'value' in v ? `${v.value}` : `${v.min} ~ ${v.max}`);
/** The best a blessing can be: its highest rarity, at the top of that rarity's range (Discord suggestion, 2026-12-28). */
export function maxBlessing(def: { values: Partial<Record<Rarity, BlessingValue>> }): { rarity: Rarity; value: number } | null {
  const rarity = PetRarity.options.filter((r) => def.values[r as Rarity]).at(-1) as Rarity | undefined;
  const v = rarity && def.values[rarity];
  return v ? { rarity: rarity!, value: 'value' in v ? v.value : v.max } : null;
}
const MaxBlessing = ({ def, now, onMax }: { def: { name: string; values: Partial<Record<Rarity, BlessingValue>> }; now: { rarity: string; value: number }; onMax: (b: { rarity: Rarity; value: number }) => void }) => {
  const best = maxBlessing(def);
  if (!best) return null;
  return (
    <button className="small blessing-max" disabled={now.rarity === best.rarity && now.value === best.value} title={`${cap(best.rarity)}, ${best.value}: the best ${def.name} can be`} onClick={() => onMax(best)}>
      Max
    </button>
  );
};
const inRange = (v: BlessingValue, x: number) => ('value' in v ? Math.abs(v.value - x) < 1e-9 : x >= Math.min(v.min, v.max) - 1e-9 && x <= Math.max(v.min, v.max) + 1e-9);
/** What a blessing gets when its rarity is picked: the middle of that rarity's range, or its one value (Discord suggestion, 2027-01-02). */
const middle = (v: BlessingValue) => ('value' in v ? v.value : Math.round(((v.min + v.max) / 2) * 100) / 100);
/**
 * The rarity a typed value belongs to (Discord suggestion, 2027-01-02). Two rarities share the number between them (10% is
 * the best Legendary and the worst Mythic): `was` keeps it, otherwise it's the higher one.
 */
function rarityOf(def: Blessing, value: number, was: Rarity): Rarity {
  if (def.values[was] && inRange(def.values[was], value)) return was;
  const all = RARITIES.filter((r) => def.values[r]);
  const lowest = (v: BlessingValue) => ('value' in v ? v.value : Math.min(v.min, v.max));
  return all.filter((r) => value >= lowest(def.values[r]!) - 1e-9).at(-1) ?? all[0] ?? was;
}

/** The box for a blessing's value: its rarity follows what's typed. */
function ValueInput({ def, now, width, onChange }: { def: Blessing | undefined; now: { rarity: Rarity; value: number }; width: number; onChange: (b: { rarity: Rarity; value: number }) => void }) {
  // The rarity when typing began: on the way to 10 the box says 1, which is Common.
  const was = useRef(now.rarity);
  return (
    <NumInput
      step="any"
      value={now.value}
      aria-label="Blessing value"
      style={{ width }}
      onFocus={() => (was.current = now.rarity)}
      onChange={(e) => {
        const value = Number(e.target.value);
        onChange({ value, rarity: def ? rarityOf(def, value, was.current) : now.rarity });
      }}
    />
  );
}

/** The value by mouse or finger: a slider over what the picked rarity can be (Discord suggestion, 2027-01-02). */
function ValueSlider({ range, value, onChange }: { range: BlessingValue | undefined; value: number; onChange: (value: number) => void }) {
  if (!range || 'value' in range) return null;
  const low = Math.min(range.min, range.max);
  const high = Math.max(range.min, range.max);
  return (
    <input
      type="range"
      className="blessing-slider"
      aria-label="Blessing value slider"
      min={low}
      max={high}
      step={0.1}
      value={value}
      style={{ ['--at' as string]: `${(Math.min(1, Math.max(0, (value - low) / (high - low || 1))) * 100).toFixed(1)}%` }}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  );
}

/** What a blessing does: its own words, and for a hero's own (unique) one the skill it changes with that skill's text (Discord suggestion, 2026-12-30). */
function BlessingText({ def, value, data }: { def: Blessing; value: number; data: GameData }) {
  const skill = def.buffs_skill ? data.skills.get(def.buffs_skill) : undefined;
  // "Item Haste +30%" only says the name and the value again (Discord suggestion, 2027-01-02).
  const does = def.effect_text.replace('…', '').trim() === def.name ? '' : blessingText(def, value);
  if (!does && !skill) return null;
  return (
    <div className="small blessing-text">
      {does && (
        <div>
          <IconText text={does} />
        </div>
      )}
      {skill && (
        <div className="muted">
          <b>{skill.name}</b>: <IconText text={skill.text} />
        </div>
      )}
    </div>
  );
}

/** Whether the simulator uses a blessing in battle (a stat, a battle bonus, a status bonus, tagged items, or a change to its hero's skill). */
export function blessingSimulated(def: GameData['blessings'] extends Map<string, infer B> ? B : never): boolean {
  return !!(def.stat || def.combat_bonus || def.item_inflict_statuses || def.target_tags.length || def.skill_mods?.length || def.adds_enhanced_slots);
}

/** What a blessing does in the simulator, for its tooltip. */
export function blessingHow(def: GameData['blessings'] extends Map<string, infer B> ? B : never, data: GameData): string {
  if (def.stat) return `Adds to ${data.stats.get(def.stat)?.name ?? def.stat}`;
  if (def.combat_bonus || def.item_inflict_statuses) return 'Works in battle only';
  if (def.skill_mods?.length) return `Changes ${data.skills.get(def.buffs_skill ?? '')?.name ?? 'its hero skill'}`;
  if (def.adds_enhanced_slots) return `${def.manual_note ?? 'More enhanced slots'}`;
  if (def.target_tags.length) return '';
  return 'Not simulated';
}

/** A hero's equipped blessings (up to 5), folded to one line until opened. */
export function BlessingsEditor({ hero, owned, data, update, account = false, open, popout = false, profile }: { hero: Hero; owned: OwnedHero; data: GameData; profile: Profile; update: Update; account?: boolean; open?: boolean; popout?: boolean }) {
  const cfg = data.config!;
  const [importing, setImporting] = useState(false);
  const closeImport = useCallback(() => setImporting(false), []);
  const edit = (fn: (h: OwnedHero) => void) => update((p) => fn(p.heroes.find((x) => x.id === hero.id)!));
  // Always 5 slots (user, 2026-10-20: no Dragon's Blessing level). The saved level is kept as it is.
  const level = owned.blessings?.level ?? cfg.blessings.default_level;
  const slots = cfg.blessings.max_per_hero;
  const equipped = owned.blessings?.equipped ?? [];
  // A key per row that stays with it when one above is removed, so a row never takes over the removed one's typing.
  // Only on the page: blessings can repeat and have no id of their own, and none is saved.
  const rowKeys = useRef<number[]>([]);
  const nextKey = useRef(0);
  while (rowKeys.current.length < equipped.length) rowKeys.current.push(nextKey.current++);
  rowKeys.current.length = equipped.length;
  const removeRow = (i: number) => {
    rowKeys.current.splice(i, 1);
    edit((h) => void h.blessings!.equipped.splice(i, 1));
  };
  const choices = [...data.blessings.values()].filter((b) => b.kind === 'common' || (b.kind === 'class' && b.class === hero.class) || (b.kind === 'unique' && b.hero === hero.id));
  if (popout) return <BlessingsPopout hero={hero} owned={owned} profile={profile} data={data} update={update} account={account} choices={choices} level={level} slots={slots} />;
  return (
    <details className="blessings" style={{ marginTop: 6 }} open={open}>
      <summary className="small" title={account ? `${hero.name}'s blessings are your account's: the same in every build with ${hero.name} (also in the Profile tab)` : undefined}>
        <b>Blessings</b> {equipped.length} / {slots}
        <span className="muted"> {equipped.map((b) => `${data.blessings.get(b.id)?.kind === 'unique' ? '★ ' : ''}${data.blessings.get(b.id)?.name ?? b.id}`).join(' · ')}</span>
      </summary>
      {equipped.map((b, i) => {
        const def = data.blessings.get(b.id);
        const range = def?.values[b.rarity];
        const setB = (patch: Partial<typeof b>) => edit((h) => void (h.blessings!.equipped[i] = { ...b, ...patch }));
        return (
          <div key={rowKeys.current[i]} className="blessing-row small" style={{ ['--rc' as string]: rarityColor(b.rarity) }}>
            <PicSelect
              label="Blessing"
              value={b.id}
              picSize={0}
              options={choices.map((c) => ({
                value: c.id,
                // A star marks the hero's own (unique) blessings (user, 2026-12-13: brought back).
                label: c.kind === 'unique' ? `★ ${c.name}` : c.name,
                group: c.kind === 'unique' ? `${hero.name} only` : c.kind === 'class' ? `${cap(hero.class)} only` : 'Any hero',
                disabled: c.kind === 'unique' && c.id !== b.id && equipped.some((x) => x.id === c.id),
              }))}
              onChange={(v) => {
                const d = data.blessings.get(v)!;
                const r = (Object.keys(d.values)[0] ?? 'common') as Rarity;
                const val = d.values[r];
                setB({ id: d.id, rarity: r, ...(val ? { value: middle(val) } : {}) });
              }}
            />
            <PicSelect
              label="Blessing rarity"
              className="rarity-pick"
              value={b.rarity}
              picSize={0}
              options={Object.keys(def?.values ?? {}).map((r) => ({ value: r, label: cap(r), color: rarityColor(r) }))}
              onChange={(r) => {
                const val = def?.values[r as Rarity];
                setB({ rarity: r as Rarity, ...(val ? { value: middle(val) } : {}) });
              }}
            />
            {range && 'value' in range ? (
              // A fixed value (unique blessings): nothing to type in (user, 2026-11-06). A saved value that differs can be fixed in one click.
              <>
                <NumInput value={range.value} aria-label="Blessing value" style={{ width: 64 }} readOnly disabled title="This blessing has one possible value at this rarity" />
                {!inRange(range, b.value) && (
                  <button className="small" onClick={() => setB({ value: range.value })} title={`Saved as ${b.value}`}>
                    Use {range.value}
                  </button>
                )}
              </>
            ) : (
              <ValueInput def={def} now={b} width={64} onChange={setB} />
            )}
            <span className={`blessing-unit ${range && !inRange(range, b.value) ? 'field-warn' : 'muted'}`} title={`${def ? blessingHow(def, data) : ''}${range ? `\nPossible: ${showRange(range)}` : ''}`}>
              {def?.unit === 'pct' ? '%' : def?.unit === 'seconds' ? 's' : ''}
              {range && !('value' in range) && <span className="blessing-range">{showRange(range)}</span>}
            </span>
            {def && <MaxBlessing def={def} now={b} onMax={setB} />}
            <ValueSlider range={range} value={b.value} onChange={(value) => setB({ value })} />
            {def && !blessingSimulated(def) && <span className="badge warn">not simulated</span>}
            {def?.manual_note && <span className="badge" title={def.manual_note}>see note</span>}
            <button className="icon-btn" onClick={() => removeRow(i)} aria-label="Remove blessing">
              ✕
            </button>
          </div>
        );
      })}
      <div className="blessing-actions">
        <button
          className="small add-blessing"
          aria-label="Add blessing"
          disabled={equipped.length >= slots}
          onClick={() =>
            edit((h) => {
              // The first blessing not taken yet; when all are, another common one (they can repeat, user 2026-11-24).
              const free = choices.find((c) => !(h.blessings?.equipped ?? []).some((x) => x.id === c.id)) ?? choices.find((c) => c.kind === 'common');
              if (!free) return;
              const r = (Object.keys(free.values)[0] ?? 'common') as Rarity;
              const v = free.values[r]!;
              h.blessings = { level, equipped: [...(h.blessings?.equipped ?? []), { id: free.id, rarity: r, value: middle(v) }] };
            })
          }
        >
          + Add blessing
        </button>
        <BlessingImportButton onClick={() => setImporting(true)} />
      </div>
      {importing && <BlessingImport hero={hero} profile={profile} data={data} update={update} onClose={closeImport} />}
    </details>
  );
}

/**
 * Blessings in the Build tab's Hero box (user, 2026-12-13: a popup box like the other pickers): one line with the
 * blessings' pictures and values; clicking it opens a box with the 5 slots on the left and the picked slot's blessing, rarity
 * and value on the right, all as clickable chips.
 */
function BlessingsPopout({ hero, owned, profile, data, update, account, choices, level, slots }: { hero: Hero; owned: OwnedHero; profile: Profile; data: GameData; update: Update; account: boolean; choices: GameData['blessings'] extends Map<string, infer B> ? B[] : never; level: number; slots: number }) {
  const [openAt, setOpenAt] = useState<number | null>(null);
  const [importing, setImporting] = useState(false);
  const closeImport = useCallback(() => setImporting(false), []);
  const close = useCallback(() => setOpenAt(null), []);
  const equipped = owned.blessings?.equipped ?? [];
  const edit = (fn: (h: OwnedHero) => void) => update((p) => fn(p.heroes.find((x) => x.id === hero.id)!));
  const sel = openAt !== null && openAt < equipped.length ? openAt : null;
  const b = sel !== null ? equipped[sel]! : null;
  const def = b ? data.blessings.get(b.id) : undefined;
  const range = b ? def?.values[b.rarity] : undefined;
  const setB = (patch: Partial<NonNullable<typeof b>>) => edit((h) => void (h.blessings!.equipped[sel!] = { ...b!, ...patch }));
  const pickBlessing = (id: string) => {
    const d = data.blessings.get(id)!;
    const keep = b && d.values[b.rarity] ? b.rarity : ((Object.keys(d.values)[0] ?? 'common') as Rarity);
    const val = d.values[keep]!;
    const value = b && b.id === id && !('value' in val) ? b.value : middle(val);
    if (sel !== null) setB({ id, rarity: keep, value });
    else {
      edit((h) => void (h.blessings = { level, equipped: [...(h.blessings?.equipped ?? []), { id, rarity: keep, value }] }));
      setOpenAt(equipped.length);
    }
  };
  const groups: [string, typeof choices][] = [
    [`${hero.name} only`, choices.filter((c) => c.kind === 'unique')],
    [`${cap(hero.class)} only`, choices.filter((c) => c.kind === 'class')],
    ['Any hero', choices.filter((c) => c.kind === 'common')],
  ];
  const unit = (d: typeof def) => (d?.unit === 'pct' ? '%' : d?.unit === 'seconds' ? 's' : '');
  const phone = useMedia(PHONE);
  const importButton = (
    <BlessingImportButton
      onClick={() => {
        close();
        setImporting(true);
      }}
    />
  );
  const slotButtons = Array.from({ length: slots }, (_, i) => {
    const x = equipped[i];
    const d = x ? data.blessings.get(x.id) : undefined;
    const isSel = openAt === i || (x === undefined && openAt !== null && openAt >= equipped.length && i === equipped.length);
    const slot = (
      <button
        role="tab"
        aria-selected={isSel}
        disabled={!x && i > equipped.length}
        className={`blessing-slot${isSel ? ' on' : ''}${x ? '' : ' empty'}`}
        style={x ? ({ ['--rc' as string]: rarityColor(x.rarity) } as React.CSSProperties) : undefined}
        onClick={() => setOpenAt(i)}
      >
        {x ? (
          <>
            <span className="blessing-slot-name">
              {d?.kind === 'unique' ? '★ ' : ''}
              {d?.name ?? x.id}
            </span>
            <span className="blessing-slot-val">
              {x.value}
              {unit(d)}
            </span>
          </>
        ) : (
          <span className="muted">+ Empty slot</span>
        )}
      </button>
    );
    // A trash can on each one, so it needn't be opened to take it off (Discord suggestion, 2026-12-28).
    return (
      <div key={i} role="none" className="blessing-slot-row">
        {slot}
        {x && (
          <button
            className="icon-button delete"
            aria-label={`Remove ${d?.name ?? x.id}`}
            title={`Remove ${d?.name ?? x.id}`}
            onClick={() => {
              edit((h) => void h.blessings!.equipped.splice(i, 1));
              if (openAt !== null && (openAt > i || openAt >= equipped.length)) setOpenAt(openAt - 1);
            }}
          >
            <TrashIcon />
          </button>
        )}
      </div>
    );
  });
  return (
    <>
      {importing && <BlessingImport hero={hero} profile={profile} data={data} update={update} onClose={closeImport} />}
      <SlotHost
        className="blessing-host"
        tiles={
          phone ? (
            // Phones have the room: all five are always there, and tapping one opens its picker (Discord suggestion, 2026-12-27).
            <div className="blessing-slots on-page">
              <div className="small">
                <b>Blessings</b> {equipped.length} / {slots}
              </div>
              <div className="blessing-slots" role="tablist" aria-label="Blessing slots">
                {slotButtons}
              </div>
              {importButton}
            </div>
          ) : <button
            className={`blessing-line small${openAt !== null ? ' open' : ''}`}
            aria-label="Blessings"
            aria-expanded={openAt !== null}
            title={account ? `${hero.name}'s blessings are your account's: the same in every build with ${hero.name} (also in the Profile tab)` : undefined}
            onClick={() => setOpenAt(openAt === null ? 0 : null)}
          >
            <BlessingChips data={data} hero={hero} equipped={equipped} slots={slots} />
          </button>
        }
        open={openAt !== null}
        title={`${hero.name}'s blessings ${equipped.length} / ${slots}`}
        onClose={close}
      >
        <div className="blessing-pop">
          {!phone && (
            <div className="blessing-slots" role="tablist" aria-label="Blessing slots">
              {slotButtons}
              {importButton}
            </div>
          )}
          <div className="blessing-edit">
            {groups.map(([name, list]) =>
              list.length ? (
                <div key={name} className="blessing-group">
                  <div className="pic-group-name">{name}</div>
                  <Chips
                    label={name}
                    options={list.map((c) => ({ value: c.id, label: c.kind === 'unique' ? `★ ${c.name}` : c.name, disabled: c.kind === 'unique' && c.id !== b?.id && equipped.some((x) => x.id === c.id) }))}
                    value={b?.id ?? ''}
                    onPick={pickBlessing}
                  />
                </div>
              ) : null,
            )}
            {b && def && (
              <div className="popout-details">
                <div className="row small">
                  <Chips
                    label="Blessing rarity"
                    className="rarity-chips"
                    options={Object.keys(def.values).map((r) => ({ value: r, label: cap(r), color: rarityColor(r) }))}
                    value={b.rarity}
                    onPick={(r) => {
                      const val = def.values[r as Rarity];
                      setB({ rarity: r as Rarity, ...(val ? { value: middle(val) } : {}) });
                    }}
                  />
                </div>
                <div className="row small blessing-value">
                  {range && 'value' in range ? (
                    <span>
                      <b>
                        {range.value}
                        {unit(def)}
                      </b>{' '}
                      <span className="muted">(fixed)</span>
                      {!inRange(range, b.value) && (
                        <button className="small" onClick={() => setB({ value: range.value })} title={`Saved as ${b.value}`}>
                          Use {range.value}
                        </button>
                      )}
                    </span>
                  ) : (
                    <label className={range && !inRange(range, b.value) ? 'field-warn' : undefined}>
                      <ValueInput key={`${sel} ${b.id}`} def={def} now={b} width={70} onChange={setB} />
                      {unit(def)}
                      {range && <span className="muted blessing-range"> {showRange(range)}</span>}
                    </label>
                  )}
                  <ValueSlider range={range} value={b.value} onChange={(value) => setB({ value })} />
                  <MaxBlessing def={def} now={b} onMax={setB} />
                  {!blessingSimulated(def) && <span className="badge warn">not simulated</span>}
                  {def.manual_note && (
                    <span className="badge" title={def.manual_note}>
                      see note
                    </span>
                  )}
                </div>
                <BlessingText def={def} value={b.value} data={data} />
              </div>
            )}
          </div>
        </div>
      </SlotHost>
    </>
  );
}
