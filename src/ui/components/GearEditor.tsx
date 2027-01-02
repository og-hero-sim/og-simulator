/** The Gear box: the 6 gear slots, and an artifact's stars. */
import { artifactMainStat, artifactStarsOf, setArtifactStars } from '../../engine/artifacts';
import { useCallback } from 'react';
import { Chips, PicGrid, SlotHost } from './SlotPopout';
import { weaponBonusValue } from '../../engine/accountStats';
import type { GameData, Gear } from '../../engine/loader';
import type { Loadout } from '../../engine/loadout';
import type { Profile, Rarity } from '../../engine/model';
import { rarityColor } from './BagGrid';
import { imageUrl } from '../staticData';
import { NumInput } from './NumInput';
import { LockPic } from './Pic';
import { PicSelect } from './PicSelect';
import { assetUrl } from '../assets';
import { type SlotTile, SlotTiles, useOpenSlot } from './SlotTiles';
import type { Update } from './setupTypes';

type GearRef = NonNullable<Profile['gear']['weapon']>;

const SLOTS = [
  ['weapon', 'weapon', 0],
  ['shield', 'shield', 0],
  ['rings', 'ring', 0],
  ['rings', 'ring', 1],
  ['gloves', 'glove', 0],
  ['gloves', 'glove', 1],
] as const;

/**
 * The 6 gear slots, each with its rarity and tier. Picking a piece puts it in the bag by itself (user, 2026-12-12: no
 * Place button): it takes the old piece's spot, or the first free one, or goes to storage. A piece's picture can be
 * dragged into the bag (tester, 2026-12-14); pieces missing from the bag are a check, and "Place all" is in the Bag box.
 */
export function GearEditor({
  data,
  profile,
  update,
  loadout,
  stored = [],
  onDragGear,
  onSwap,
  unsureRarity,
  onRarityChecked,
  compact = false,
}: {
  /** Slot pictures; a click opens that slot's inputs (user, 2026-12-13). */
  compact?: boolean;
  data: GameData;
  profile: Profile;
  update: Update;
  loadout: Loadout;
  /** Item ids in the storage box: gear there counts as kept, not missing. */
  stored?: readonly string[];
  /** A piece's picture pressed: drag it into the bag (`copy`: which equipped copy of it, for two identical rings). */
  onDragGear?: (e: React.PointerEvent, gearId: string, copy: number) => void;
  /** Gear put here from a screenshot, whose rarity the picture doesn't show: flagged until picked or confirmed. */
  unsureRarity?: ReadonlySet<string>;
  onRarityChecked?: (id: string) => void;
  /**
   * A piece picked for a slot: `from` = the old piece, when this slot's copy of it is in the bag (it makes way);
   * `to` = the new piece when it needs placing (null when cleared or already there).
   */
  onSwap?: (from: string | null, to: string | null) => void;
}) {
  const cfg = data.config!;
  // Count copies, so with two identical rings placing one still leaves the other to place.
  const placed = new Map<string, number>();
  for (const e of loadout.entries.values()) if (e.kind === 'gear') placed.set(e.def.id, (placed.get(e.def.id) ?? 0) + 1);
  const kept = new Map<string, number>();
  for (const id of stored) if (data.gear.has(id)) kept.set(id, (kept.get(id) ?? 0) + 1);
  const equipped = [profile.gear.weapon, profile.gear.shield, ...profile.gear.rings, ...profile.gear.gloves].filter((r): r is GearRef => !!r);
  const seen = new Map<string, number>();
  const [openSlot, setOpenSlot] = useOpenSlot();
  const closeSlot = useCallback(() => setOpenSlot(null), [setOpenSlot]);
  const openTitle = (() => {
    const m = openSlot && /^([a-z]+)(\d)$/.exec(openSlot);
    if (!m) return '';
    const name = { weapon: 'Weapon', shield: 'Shield', rings: 'Ring', gloves: 'Glove' }[m[1]!] ?? m[1]!;
    return m[1] === 'weapon' || m[1] === 'shield' ? name : `${name} ${Number(m[2]) + 1}`;
  })();
  const rows = SLOTS.map(([field, slot, idx]) => {
        const ref: GearRef | null = field === 'weapon' || field === 'shield' ? profile.gear[field] : (profile.gear[field][idx] ?? null);
        const gear = ref ? data.gear.get(ref.id) : undefined;
        const copy = gear ? (seen.get(gear.id) ?? 0) : 0;
        if (gear) seen.set(gear.id, copy + 1);
        const set = (r: GearRef | null) =>
          update((p) => {
            if (field === 'weapon' || field === 'shield') p.gear[field] = r;
            else {
              const list = [...p.gear[field]];
              if (r) list[idx] = r;
              else list.splice(idx, 1);
              p.gear[field] = list.filter(Boolean);
            }
          });
        const maxTier = ref ? (cfg.gear.max_tier[ref.rarity] ?? 0) : 0;
        const unsure = !!ref && !!unsureRarity?.has(ref.id);
        // A second ring / glove slot only once the first is filled.
        if (!compact && idx === 1 && !(field === 'rings' || field === 'gloves' ? profile.gear[field][0] : null)) return null;
        const key = `${field}${idx}`;
        const tile: SlotTile = gear
          ? { key, label: `${slot} ${idx + 1}: ${gear.name} (${ref!.rarity}${ref!.tier ? ` +${ref!.tier}` : ''})`, src: gear.icon ? imageUrl(gear.icon) : undefined, color: rarityColor(ref!.rarity), badge: ref!.tier ? `+${ref!.tier}` : undefined, ...(onDragGear && gear.shape !== null ? { onPointerDown: (e: React.PointerEvent) => onDragGear(e, gear.id, copy) } : {}) }
          : { key, label: `${slot} ${idx + 1}: empty`, empty: true, glyph: slot };
        if (gear?.artifact?.icon) {
          const stars = artifactStarsOf(profile, gear.id);
          tile.artifact = { src: assetUrl(gear.artifact.icon), stars };
          tile.label += `, ${gear.artifact.name} ${stars === null ? 'not owned' : `${stars}★`}`;
        }
        const options = [...data.gear.values()]
          .filter((g) => g.slot === slot)
          .map((g) => ({ value: g.id, label: g.name, src: g.icon ? imageUrl(g.icon) : undefined, tag: g.s_rank ? '⭐ S rank' : undefined, group: g.s_rank ? 'S rank' : 'Other' }))
          .sort((a, b) => (a.group === b.group ? 0 : a.group === 'S rank' ? -1 : 1));
        const pick = (v: string) => {
          const to = v || null;
          if (to === (ref?.id ?? null)) return;
          // S-rank gear starts at epic (config gear.s_rank_min_rarity): a lower rarity moves up to it.
          const minR = data.gear.get(to ?? '')?.s_rank ? (cfg.gear.s_rank_min_rarity as Rarity) : 'common';
          const keep = ref?.rarity ?? 'common';
          const rar = cfg.rarities.gear.indexOf(keep) < cfg.rarities.gear.indexOf(minR) ? minR : keep;
          set(to ? { id: to, rarity: rar, tier: 0, level: ref?.level ?? 1 } : null);
          // Its old piece in the bag (this copy of it) makes way for the new one.
          const from = ref && (placed.get(ref.id) ?? 0) > copy ? ref.id : null;
          // The new one goes in unless enough copies of it are already in the bag or storage for the other slots.
          const others = equipped.filter((r) => r !== ref && r.id === to).length;
          const toGear = to ? data.gear.get(to) : undefined;
          const place = toGear && toGear.shape !== null && (placed.get(to!) ?? 0) + (kept.get(to!) ?? 0) - (from === to ? 1 : 0) <= others ? to : null;
          if (from || place) onSwap?.(from, place);
        };
        const node = (
          <div key={key} className="gear-row">
            {/* Image view: every piece for this slot as a picture to click, never a text list (user, 2026-12-13). */}
            {compact && (
              <PicGrid
                label={`${slot} ${idx + 1} options`}
                value={ref?.id ?? null}
                options={options.map((o) => ({ value: o.value, label: o.label, src: o.src, corner: o.tag ? 'S' : undefined, title: `${o.label}${o.tag ? ' (S rank)' : ''}`, color: o.value === ref?.id ? rarityColor(ref!.rarity) : undefined }))}
                onPick={pick}
                onNone={ref ? () => pick('') : undefined}
                noneLabel="None"
              />
            )}
            <div className="row small">
              {compact ? (
                ref && <b className="gear-pick-name">{gear?.name ?? ref.id}</b>
              ) : (
                <PicSelect
                  label={`${slot} ${idx + 1}`}
                  value={ref?.id ?? ''}
                  placeholder={`— ${slot} —`}
                  picSize={28}
                  options={options}
                  onChange={pick}
                  {...(onDragGear && gear && gear.shape !== null ? { onPicPointerDown: (e: React.PointerEvent) => onDragGear(e, gear.id, copy) } : {})}
                />
              )}
              {ref && (
                <>
                  {compact ? (
                    <Chips
                      label="Rarity"
                      className={`rarity-chips${unsure ? ' field-warn' : ''}`}
                      options={cfg.rarities.gear.filter((r) => !gear?.s_rank || cfg.rarities.gear.indexOf(r) >= cfg.rarities.gear.indexOf(cfg.gear.s_rank_min_rarity as Rarity) || r === ref.rarity).map((r) => ({ value: r, label: r[0]!.toUpperCase() + r.slice(1), color: rarityColor(r) }))}
                      value={ref.rarity}
                      onPick={(r) => {
                        set({ ...ref, rarity: r as Rarity, tier: 0 });
                        if (unsure) onRarityChecked?.(ref.id);
                      }}
                    />
                  ) : (
                  <select
                    aria-label="Rarity"
                    value={ref.rarity}
                    className={unsure ? 'field-warn' : undefined}
                    onChange={(e) => {
                      set({ ...ref, rarity: e.target.value as Rarity, tier: 0 });
                      if (unsure) onRarityChecked?.(ref.id);
                    }}
                  >
                    {cfg.rarities.gear
                      .filter((r) => !gear?.s_rank || cfg.rarities.gear.indexOf(r) >= cfg.rarities.gear.indexOf(cfg.gear.s_rank_min_rarity as Rarity) || r === ref.rarity)
                      .map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                  </select>
                  )}
                  {unsure && (
                    <button className="badge warn rarity-check" title="Read from a screenshot, which doesn't show rarity. Pick its rarity, or click if it's right." onClick={() => onRarityChecked?.(ref.id)}>
                      rarity? ✓
                    </button>
                  )}
                  {maxTier > 0 &&
                    (compact ? (
                      <>
                        {/* +level always on its own line: Mythic's extra +4 used to push it there while Legendary's
                            fitted beside the rarity, so the box changed shape with the rarity (user, 2026-12-14). */}
                        <span className="row-break" aria-hidden="true" />
                        <Chips label="Tier" options={Array.from({ length: maxTier + 1 }, (_, t) => ({ value: t, label: `+${t}` }))} value={ref.tier} onPick={(t) => set({ ...ref, tier: t })} />
                      </>
                    ) : (
                      <select aria-label="Tier" value={ref.tier} onChange={(e) => set({ ...ref, tier: Number(e.target.value) })}>
                        {Array.from({ length: maxTier + 1 }, (_, t) => (
                          <option key={t} value={t}>
                            +{t}
                          </option>
                        ))}
                      </select>
                    ))}
                  {gear?.shape === null ? (
                    <span className="badge err" title="Enter its shape in the Item editor">
                      needs shape
                    </span>
                  ) : copy >= (placed.get(ref.id) ?? 0) && copy < (placed.get(ref.id) ?? 0) + (kept.get(ref.id) ?? 0) ? (
                    <span className="badge" title="In the storage box: drag it into the bag to use it">
                      in storage
                    </span>
                  ) : null}
                </>
              )}
            </div>
            {ref && (gear?.bonus?.text || gear?.artifact || gear?.slot === 'weapon') && (
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '2px 14px', margin: '2px 0 0 26px' }}>
                <BonusInput ref_={ref} text={gear?.bonus?.text} known={weaponBonusValue(cfg, { ...ref, bonus_value: undefined }, !!gear?.s_rank)?.amount} onChange={(v) => set({ ...ref, bonus_value: v })} />
                {gear?.artifact ? (
                  <ArtifactStars data={data} profile={profile} update={update} gear={gear} chips={compact} />
                ) : (
                  gear?.slot === 'weapon' && (
                    <span className="small muted artifact-none" title={`No artifact for ${gear.name} in the data yet. Artifacts known so far: ${[...data.gear.values()].filter((g) => g.artifact).map((g) => `${g.artifact!.name} (${g.name})`).join(', ')}.`}>
                      Artifact: none known
                    </span>
                  )
                )}
              </div>
            )}
          </div>
        );
        return { key, tile, node };
  }).filter((r): r is NonNullable<typeof r> => !!r);
  return (
    <>
      {compact ? (
        // Three columns like the game: weapon over shield, ring over ring, glove over glove; a click opens the picker beside them.
        <SlotHost
          className="gear-host"
          tiles={<SlotTiles label="Gear slots" className="gear-grid" tiles={rows.map((r) => r.tile)} open={openSlot} onOpen={setOpenSlot} />}
          open={!!openSlot}
          title={openTitle}
          onClose={closeSlot}
        >
          {rows.find((r) => r.key === openSlot)?.node}
        </SlotHost>
      ) : (
        rows.map((r) => r.node)
      )}
    </>
  );
}

/**
 * A weapon's bonus stat. It grows with rarity and tier, the same for every weapon (config gear.bonus_stat_known): a known
 * value is only shown, like the artifact's (Discord suggestion, 2027-01-02). The others have to be typed in: red until they are.
 */
function BonusInput({ ref_, text, known, onChange }: { ref_: GearRef; text?: string; known?: number; onChange: (v: number | undefined) => void }) {
  if (!text) return null;
  const stat = text.replace(/\s*\+.*$/, '');
  if (known !== undefined) {
    const now = ref_.bonus_value ?? known;
    return (
      <span className="small artifact-stat">
        {stat} +{now}%{' '}
        {now !== known && (
          <button type="button" className="small" title={`Typed in earlier. At this rarity and tier it is +${known}%.`} onClick={() => onChange(undefined)}>
            Use {known}
          </button>
        )}
      </span>
    );
  }
  const missing = ref_.bonus_value === undefined;
  return (
    <label className={`small ${missing ? 'field-error' : 'muted'}`} title={`Wiki: ${text} (base). The value grows with rarity and tier.`}>
      {stat} +
      <NumInput
        min={0}
        step="0.01"
        aria-label={`${stat} bonus as shown in game`}
        placeholder="in game?"
        value={ref_.bonus_value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? undefined : Math.max(0, Number(e.target.value)))}
        style={{ width: 64, ...(missing ? { borderColor: 'var(--error)', background: 'var(--error-bg)' } : {}) }}
      />
      %{missing && <b> enter it: not applied until you do</b>}
    </label>
  );
}

/**
 * A weapon's artifact (user, 2026-12-12): always on once owned, so only its stars are picked, or "-" for not owned
 * (user, 2026-12-13: no main stat, no special ability). The stars are account-wide (the same in the Profile tab
 * and every build); the main stat is shown with its value.
 */
export function ArtifactStars({ data, profile, update, gear, compact = false, chips = false }: { data: GameData; profile: Profile; update: Update; gear: Gear; compact?: boolean; chips?: boolean }) {
  const cfg = data.config!;
  const a = gear.artifact;
  if (!a) return null;
  const stars = artifactStarsOf(profile, gear.id);
  const owned = stars !== null;
  const main = artifactMainStat(cfg, a, stars ?? 0);
  const ability = a.ability_text.map((t) => `${t.stars}★: ${t.text}`).join('\n');
  const pick = (to: number | null) => update((p) => void (p.artifacts = setArtifactStars(p.artifacts, gear.id, to)));
  const NONE = -1;
  return (
    <label
      className={`small${compact ? ' muted' : ' artifact-pick'}${owned ? '' : ' not-owned'}`}
      title={owned ? `${a.name} (artifact, always on; stars are the same in every build)\n${a.main_stat.text} +${main.amount}%\n${ability}` : `${a.name}: not owned ("-"), so it does nothing. Pick its stars once you have it.\n${ability}`}
    >
      {!compact && <LockPic locked={!owned} icon={a.icon} size={20} alt={a.name} />}
      {!compact && <b className="artifact-name">{a.name} </b>}
      {chips ? (
        <Chips
          label={`${a.name} stars`}
          className="star-chips"
          options={[{ value: NONE, label: '-', muted: true, title: 'Not owned' }, ...Array.from({ length: cfg.gear.artifact.max_stars + 1 }, (_, s) => ({ value: s, label: `${s}★` }))]}
          value={stars ?? NONE}
          onPick={(to: number) => pick(to === NONE ? null : to)}
        />
      ) : (
        <select aria-label={`${a.name} stars`} value={owned ? String(stars) : ''} onChange={(e) => pick(e.target.value === '' ? null : Number(e.target.value))}>
          <option value="">-</option>
          {Array.from({ length: cfg.gear.artifact.max_stars + 1 }, (_, s) => (
            <option key={s} value={s}>
              {s}★
            </option>
          ))}
        </select>
      )}
      {!compact && owned && (
        <span className="artifact-stat">
          {a.main_stat.text} +{main.amount}%
        </span>
      )}
      {!compact && !chips && !owned && <span className="muted"> not owned</span>}
    </label>
  );
}
