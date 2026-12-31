/**
 * What a build is played with (SPEC §4.8): the hero, gear, pets and skins it brings (saved with the build), and
 * what's account-wide (the hero's blessings, pets' and skins' stars, HP / ATK / Block: saved in the account and
 * the same in every build). Used in the Build tab, for my build and for an enemy's (whose are its own).
 */
import { IconText } from '../keywordIcons';
import { artifactMainStat, artifactStarsOf, setArtifactStars } from '../../engine/artifacts';
import { useCallback, useEffect, useState } from 'react';
import { PHONE, useMedia } from '../useMedia';
import { Chips, PicGrid, PicGroups, SlotHost, StarChips, ToggleChip } from './SlotPopout';
import { computeAccountStats, weaponBonusValue } from '../../engine/accountStats';
import { lastingSpawns } from '../../engine/combat/setup';
import type { GameData, Gear, Hero, Skin } from '../../engine/loader';
import { type Loadout, skinWearers } from '../../engine/loadout';
import { ABBREV_RE, type BlessingValue, CLASSES, PetRarity, type Profile, type Rarity } from '../../engine/model';
import { blessingText } from '../state/blessingText';
import { petSkillText } from '../state/petText';
import { skinSkillText } from '../state/skinText';
import { GearIcon, rarityColor } from './BagGrid';
import { imageUrl } from '../staticData';
import { TrashIcon } from './BuildPicker';
import { BlessingImport, BlessingImportButton } from './BlessingImport';
import { NumInput } from './NumInput';
import { LockPic, Pic } from './Pic';
import { type PicOption, PicSelect } from './PicSelect';
import { assetUrl, classIcon, petCostIcon } from '../assets';
import { type SlotTile, SlotTiles, useOpenSlot } from './SlotTiles';

type GearRef = NonNullable<Profile['gear']['weapon']>;
type OwnedHero = Profile['heroes'][number];
type Blessing = GameData['blessings'] extends Map<string, infer B> ? B : never;

/** Two arrows, up and down: swap the two heroes. */
const SwapIcon = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 13V3.2M2.4 5.8L5 3.2l2.6 2.6M11 3v9.8M8.4 10.2L11 12.8l2.6-2.6" />
  </svg>
);
export type Update = (fn: (p: Profile) => void) => void;

/** Text input for K/M/B numbers that only commits valid values. */
export function AbbrevInput({ value, onCommit, label, width = 90 }: { value: string | number; onCommit: (v: string) => void; label: string; width?: number }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const ok = ABBREV_RE.test(text.trim());
  return (
    <span>
      <input
        aria-label={label}
        value={text}
        onChange={(e) => {
          // "," is the decimal point too, and a leading "." or "," becomes "0." (user, 2026-11-24).
          const t = e.target.value.replace(/,/g, '.').replace(/^\./, '0.');
          setText(t);
          if (ABBREV_RE.test(t.trim())) onCommit(t.trim().toUpperCase());
        }}
        style={{ width, borderColor: ok ? undefined : 'var(--error)' }}
      />
      {!ok && <span className="field-error"> like 4M, 1.34M, 812.5K</span>}
    </span>
  );
}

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

/** Mythic → rare, then by name. */
export function sortPets<T extends { name: string; rarity: string }>(pets: T[]): T[] {
  const rank = (r: string) => PetRarity.options.indexOf(r as never);
  return [...pets].sort((a, b) => rank(b.rarity) - rank(a.rarity) || a.name.localeCompare(b.name));
}

const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

// ------------------------------------------------------------------ hero and blessings

/** A select of the heroes I own, grouped by class. */
export function HeroSelect({ data, owned, value, onChange, label, placeholder, exclude, onProfile, noClass }: { /** A class that can't be picked (the second hero can't be of the first one's class): greyed, not hidden. */ noClass?: string; /** Opens the Profile page, where heroes are added: the list says so while there are none (user, 2026-12-24). */ onProfile?: () => void; data: GameData; owned: Map<string, OwnedHero>; value: string | null; onChange: (id: string | null) => void; label: string; placeholder: string; exclude?: string | null }) {
  const options: PicOption[] = CLASSES.flatMap((c) =>
    [...data.heroes.values()]
      .filter((h) => h.class === c && owned.has(h.id) && h.id !== exclude)
      .map((h) => ({ value: h.id, label: h.name, src: h.icon ? assetUrl(h.icon) : classIcon(h.class), group: c, tag: noClass === c && h.id !== value ? `${owned.get(h.id)!.stars}★ · same class as the first hero` : `${owned.get(h.id)!.stars}★`, disabled: noClass === c && h.id !== value })),
  );
  // A build's hero I don't own still shows with its name and picture (user, 2026-12-13: not a bare lowercase id).
  const picked = value && !owned.has(value) ? data.heroes.get(value) : undefined;
  if (picked) options.unshift({ value: picked.id, label: picked.name, src: picked.icon ? assetUrl(picked.icon) : classIcon(picked.class), group: picked.class });
  const note = onProfile && owned.size === 0 && (
    <>
      <span>You haven't saved any heroes yet. Add them in the Profile tab.</span>
      <button type="button" className="small primary" onClick={onProfile}>
        Open Profile
      </button>
    </>
  );
  // The stars sit right beside the name in the closed picker too ("Meow Mage 4★", tester 2026-12-14).
  return <PicSelect className="hero-select" label={label} value={value ?? ''} placeholder={placeholder} options={options} onChange={(v) => onChange(v || null)} picSize={28} note={note} />;
}

/**
 * A hero's stars, beside the hero picker (Discord suggestion, 2026-12-29). They're the account's, like a pet's or a
 * skin's: the same on the Profile page and in every build. "-" for a hero not in the Profile; picking stars adds it.
 */
export function HeroStars({ data, profile, heroId, update, maxed = false }: { data: GameData; profile: Profile; heroId: string | null; update: Update; /** Max Everything is on: the stars stay at the most. */ maxed?: boolean }) {
  const hero = heroId ? data.heroes.get(heroId) : undefined;
  if (!hero) return null;
  const mine = profile.heroes.find((h) => h.id === hero.id);
  const set = (stars: number) =>
    update((p) => {
      const h = p.heroes.find((x) => x.id === hero.id);
      if (h) h.stars = stars;
      else p.heroes.push({ id: hero.id, stars, links: [], skin: null });
    });
  if (maxed) return <span className="hero-stars-fixed" title="Max Everything is on, so every hero has the most stars">{mine?.stars ?? data.config!.heroes.max_stars}★</span>;
  return (
    <PicSelect
      className="hero-stars"
      label={`${hero.name}'s stars`}
      value={mine ? String(mine.stars) : ''}
      {...(mine ? {} : { placeholder: '-' })}
      picSize={0}
      options={Array.from({ length: data.config!.heroes.max_stars + 1 }, (_, s) => ({ value: String(s), label: `${s}★` }))}
      onChange={(v) => v !== '' && set(Number(v))}
    />
  );
}

/** One hero's stars line, blessings and skill links (the Build tab's Hero box shows it once per hero). */
function HeroDetails({ data, profile, hero, mine, update, account }: { data: GameData; profile: Profile; hero: Hero; mine: OwnedHero | undefined; update: Update; account: boolean; dualSlot?: 'main' | 'partner' }) {
  if (!mine) return null;
  return (
    <>
      <BlessingsEditor hero={hero} owned={mine} profile={profile} data={data} update={update} account={account} popout />
    </>
  );
}

/**
 * "Not in your Profile" for a build's hero I don't own (the Hero box's title, user 2026-12-13). Nothing for a hero I
 * own: no class or Supply line, the stars are in the picker beside the name (tester + user, 2026-12-14: players know
 * the basics, and Supply shows in the Item tab).
 */
export function HeroInfo({ data, profile, heroId }: { data: GameData; profile: Profile; heroId: string | null }) {
  const hero = heroId ? data.heroes.get(heroId) : undefined;
  if (!hero || profile.heroes.some((h) => h.id === hero.id)) return null;
  return (
    <span className="small warn-text" title={`${hero.name} isn't among your heroes (Profile tab), so their stars and blessings don't count.`}>
      Not in your Profile
    </span>
  );
}

/**
 * The build's hero (from the heroes I own) and its Dragon's Blessings. With `onPartner`, a second hero for the modes
 * that play two at once (both heroes' classes, blessings, skills and links count). No "Double up" box (user,
 * 2026-12-14: the mode makes it obvious): two-hero modes show both pickers; Testing's second one is optional.
 */
export function HeroEditor({
  data,
  profile,
  heroId,
  onHero,
  update,
  account = false,
  partnerId = null,
  onPartner,
  partnerOptional = false,
  infoInHead = false,
  onProfile,
  onSwap,
  maxed = false,
}: {
  /** Makes the second hero the first one: the first one's skill link opens at 4★, the second one's at 8★. */
  onSwap?: () => void;
  /** Max Everything is on. */
  maxed?: boolean;
  onProfile?: () => void;
  data: GameData;
  profile: Profile;
  heroId: string | null;
  onHero: (id: string | null) => void;
  update: Update;
  account?: boolean;
  partnerId?: string | null;
  onPartner?: (id: string | null) => void;
  /** Testing: the second hero can stay empty (Endless Tower and Double Up always play two, user 2026-12-12). */
  partnerOptional?: boolean;
  /** The first hero's "Not in your Profile" is in the box's title instead (HeroInfo). */
  infoInHead?: boolean;
}) {
  const owned = new Map(profile.heroes.map((h) => [h.id, h]));
  const hero = heroId ? data.heroes.get(heroId) : undefined;
  const mine = heroId ? owned.get(heroId) : undefined;
  const partner = partnerId ? data.heroes.get(partnerId) : undefined;
  const partnerMine = partnerId ? owned.get(partnerId) : undefined;
  const dual = !!onPartner;
  return (
    <>
      <div className="row">
        {dual && <span className="small muted hero-slot-label">First hero</span>}
        <HeroSelect data={data} owned={owned} value={heroId} onChange={onHero} label="Hero for this build" placeholder={dual ? '— pick the first hero —' : '— pick a hero —'} onProfile={onProfile} />
        <HeroStars data={data} profile={profile} heroId={heroId} update={update} maxed={maxed} />
        {!infoInHead && <HeroInfo data={data} profile={profile} heroId={heroId} />}
      </div>
      {profile.heroes.length === 0 && !hero && <div className="small muted">Add the heroes you own in the Profile tab first.</div>}
      {hero && <HeroDetails data={data} profile={profile} hero={hero} mine={mine} update={update} account={account} {...(dual && partner ? { dualSlot: 'main' as const } : {})} />}
      {dual && (
        <div className="stack" style={{ marginTop: 8 }}>
          <div className="row">
            <span className="small muted hero-slot-label">
              Second hero
              {partner && hero && onSwap && (
                <button type="button" className="icon-btn hero-swap" aria-label="Swap the two heroes" title="Swap the two heroes: the first one's skill link opens at 4★, the second one's at 8★" onClick={onSwap}>
                  <SwapIcon />
                </button>
              )}
            </span>
            <HeroSelect data={data} owned={owned} value={partnerId} onChange={onPartner!} label="Second hero" placeholder={partnerOptional ? '— none (optional) —' : '— pick a second hero —'} exclude={heroId} {...(hero ? { noClass: hero.class } : {})} onProfile={onProfile} />
            <HeroStars data={data} profile={profile} heroId={partnerId} update={update} maxed={maxed} />
            <HeroInfo data={data} profile={profile} heroId={partnerId} />
          </div>
          {partner && <HeroDetails data={data} profile={profile} hero={partner} mine={partnerMine} update={update} account={account} dualSlot="partner" />}
        </div>
      )}
    </>
  );
}

/**
 * A hero's skill link slots (as many as their stars open): each takes a linkable skill of another hero of the
 * same class, owned with enough stars. In the Profile tab's hero cards and the Build tab's Hero box.
 */
export function SkillLinksEditor({ hero, owned, data, profile, update, needs }: { /** The stars each slot opens at, when it isn't a hero's usual ones (two heroes: one slot each). */ needs?: readonly number[]; hero: Hero; owned: OwnedHero; data: GameData; profile: Profile; update: Update }) {
  const cfg = data.config!;
  const edit = (fn: (h: OwnedHero) => void) => update((p) => fn(p.heroes.find((x) => x.id === hero.id)!));
  const slotStars = needs ?? cfg.heroes.skill_link_stars;
  const linkSlots = slotStars.filter((s) => s <= owned.stars).length;
  const ownedStars = new Map(profile.heroes.map((h) => [h.id, h.stars]));
  const linkable = [...data.heroes.values()]
    .filter((h) => h.class === hero.class && h.id !== hero.id)
    .flatMap((h) =>
      h.skill_links
        .filter((l) => (ownedStars.get(h.id) ?? -1) >= l.stars)
        .map((l) => ({ id: l.skill, name: data.skills.get(l.skill)?.name ?? l.skill, from: h.name, src: h.icon ? assetUrl(h.icon) : classIcon(h.class) })),
    );
  return (
    <>
      {linkSlots === 0 && <div className="small muted">{needs ? `${hero.name}'s link slot` : 'First link slot'} opens at {slotStars[0]}★.</div>}
      {Array.from({ length: linkSlots }, (_, i) => (
        <div key={i} className="row small link-row">
          <PicSelect
            label={`Link slot ${i + 1}`}
            value={owned.links[i] ?? ''}
            placeholder="— no link —"
            picSize={24}
            options={linkable.map((s) => ({ value: s.id, label: s.name, src: s.src, tag: s.from, group: s.from }))}
            onChange={(v) =>
              edit((h) => {
                const l = [...h.links];
                l[i] = v;
                h.links = l.filter(Boolean);
              })
            }
          />
        </div>
      ))}
    </>
  );
}

/** What a blessing does: its own words, and for a hero's own (unique) one the skill it changes with that skill's text (Discord suggestion, 2026-12-30). */
export function BlessingText({ def, value, data }: { def: Blessing; value: number; data: GameData }) {
  const skill = def.buffs_skill ? data.skills.get(def.buffs_skill) : undefined;
  const does = blessingText(def, value);
  return (
    <div className="small blessing-text">
      {does && (
        <div>
          <IconText text={does} />
        </div>
      )}
      {skill ? (
        <div className="muted">
          <b>{skill.name}</b>: <IconText text={skill.text} />
        </div>
      ) : (
        !does && <div className="muted">{blessingHow(def, data)}</div>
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
          <div key={i} className="blessing-row small" style={{ ['--rc' as string]: rarityColor(b.rarity) }}>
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
                // Fixed values (unique blessings) are the only possible value (user, 2026-11-06).
                setB({ id: d.id, rarity: r, ...(val && 'value' in val ? { value: val.value } : {}) });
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
                setB({ rarity: r as Rarity, ...(val && 'value' in val ? { value: val.value } : {}) });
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
              <NumInput step="any" value={b.value} aria-label="Blessing value" style={{ width: 64 }} onChange={(e) => setB({ value: Number(e.target.value) })} />
            )}
            <span className={`blessing-unit ${range && !inRange(range, b.value) ? 'field-warn' : 'muted'}`} title={`${def ? blessingHow(def, data) : ''}${range ? `\nPossible: ${showRange(range)}` : ''}`}>
              {def?.unit === 'pct' ? '%' : def?.unit === 'seconds' ? 's' : ''}
              {range && !('value' in range) && <span className="blessing-range">{showRange(range)}</span>}
            </span>
            {def && <MaxBlessing def={def} now={b} onMax={setB} />}
            {def && !blessingSimulated(def) && <span className="badge warn">not simulated</span>}
            {def?.manual_note && <span className="badge" title={def.manual_note}>see note</span>}
            <button className="icon-btn" onClick={() => edit((h) => void h.blessings!.equipped.splice(i, 1))} aria-label="Remove blessing">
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
              h.blessings = { level, equipped: [...(h.blessings?.equipped ?? []), { id: free.id, rarity: r, value: 'value' in v ? v.value : v.min }] };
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
 * blessings' names; clicking it opens a box with the 5 slots on the left and the picked slot's blessing, rarity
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
    const value = 'value' in val ? val.value : b && b.id === id ? b.value : val.min;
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
  const names = equipped.map((x) => `${data.blessings.get(x.id)?.kind === 'unique' ? '★ ' : ''}${data.blessings.get(x.id)?.name ?? x.id}`).join(' · ');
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
            <b>Blessings</b> {equipped.length} / {slots}
            <span className="muted"> {names}</span>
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
                      setB({ rarity: r as Rarity, ...(val && 'value' in val ? { value: val.value } : {}) });
                    }}
                  />
                </div>
                <div className="row small">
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
                      <NumInput step="any" value={b.value} aria-label="Blessing value" style={{ width: 70 }} onChange={(e) => setB({ value: Number(e.target.value) })} />
                      {unit(def)}
                      {range && <span className="muted blessing-range"> {showRange(range)}</span>}
                    </label>
                  )}
                  <MaxBlessing def={def} now={b} onMax={setB} />
                  {!blessingSimulated(def) && <span className="badge warn">not simulated</span>}
                  {def.manual_note && (
                    <span className="badge" title={def.manual_note}>
                      see note
                    </span>
                  )}
                  <button
                    className="small"
                    onClick={() => {
                      edit((h) => void h.blessings!.equipped.splice(sel!, 1));
                      setOpenAt(Math.max(0, sel! - 1));
                    }}
                  >
                    Remove
                  </button>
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

// ------------------------------------------------------------------ gear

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
 * A weapon's bonus stat as shown in game. It grows with rarity and tier and only some values are known
 * (config gear.bonus_stat_known), so any other one has to be typed in: red until it is.
 */
function BonusInput({ ref_, text, known, onChange }: { ref_: GearRef; text?: string; known?: number; onChange: (v: number | undefined) => void }) {
  if (!text) return null;
  const stat = text.replace(/\s*\+.*$/, '');
  const missing = ref_.bonus_value === undefined && known === undefined;
  return (
    <label className={`small ${missing ? 'field-error' : 'muted'}`} title={`Wiki: ${text} (base). The value grows with rarity and tier.`}>
      {stat} +
      <NumInput
        min={0}
        step="0.01"
        aria-label={`${stat} bonus as shown in game`}
        placeholder={known !== undefined ? String(known) : 'in game?'}
        // A known value shows as the value itself, with no "known for …" note (user, 2026-12-12); it's only saved once typed.
        value={ref_.bonus_value ?? known ?? ''}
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
        <>
          {' '}
          {a.main_stat.text} +{main.amount}%
        </>
      )}
      {!compact && !chips && !owned && <span className="muted"> not owned</span>}
    </label>
  );
}

// ------------------------------------------------------------------ pets

export function petCost(data: GameData, id: string, stars: number): number {
  const pet = data.pets.get(id);
  if (!pet) return 0;
  return Math.max(0, pet.activation_cost + pet.star_effects.filter((s) => s.stars <= stars).reduce((a, s) => a + (s.activation_cost_delta ?? 0), 0));
}

/** Active pets' activation cost against the points every hero has per run (a double-up build: config dual_hero.pet_activation_points). */
export function petPoints(data: GameData, profile: Profile, dual = false): { used: number; max: number } {
  const cfg = data.config!;
  return { used: profile.pets.filter((p) => p.active).reduce((a, p) => a + petCost(data, p.id, p.stars), 0), max: dual ? cfg.dual_hero.pet_activation_points : cfg.pets.activation_points };
}

/**
 * How many of a pet's lasting spawns (Large Venomous Spiders) this build has from earlier rounds; they start the fight
 * hatched, also with the pet switched off (user, 2026-12-24). Any number can be picked: too many for the round only gets a warning (validate.ts).
 */
function KeptSpawns({ data, pet, onPick }: { data: GameData; pet: Profile['pets'][number]; onPick: (n: number) => void }) {
  const def = data.pets.get(pet.id);
  const lasting = def ? lastingSpawns(def, pet)[0] : undefined;
  if (!lasting) return null;
  const spawn = data.items.get(lasting.stays_as);
  const name = spawn?.name ?? lasting.stays_as;
  const from = data.items.get(lasting.item)?.name ?? lasting.item;
  const top = Math.max(data.config!.pets.lasting_spawns.max, lasting.kept);
  return (
    <div className="row small kept-spawns" title={`${name}s from earlier rounds: they start the fight hatched, also with the pet off. With it on, this round's ${from} comes on top.`}>
      {spawn?.image && <img src={imageUrl(spawn.image)} alt="" />}
      <span>Already hatched</span>
      <Chips label={`${name}s already hatched`} options={Array.from({ length: top + 1 }, (_, n) => ({ value: n, label: String(n) }))} value={lasting.kept} onPick={onPick} />
    </div>
  );
}

export function PetsEditor({ data, profile, update, account = false, dual = false, compact = false, off = false }: { /** The mode has no pets (raids): greyed, nothing to click. */ off?: boolean; data: GameData; profile: Profile; update: Update; account?: boolean; dual?: boolean; compact?: boolean }) {
  const cfg = data.config!;
  const { used, max } = petPoints(data, profile, dual);
  const sorted = sortPets([...data.pets.values()]);
  const [openSlot, setOpenSlot] = useOpenSlot();
  const addPet = () =>
    update((p) => {
      // Pets I own first.
      const pick = [...p.owned_pets.map((o) => o.id), ...sorted.map((d) => d.id)].find((id) => data.pets.has(id) && !p.pets.some((x) => x.id === id));
      if (!pick) return;
      p.pets.push({ id: pick, stars: p.owned_pets.find((o) => o.id === pick)?.stars ?? 0, active: true });
    });
  const tiles: SlotTile[] = [
    ...profile.pets.map((pet, i) => {
      const d = data.pets.get(pet.id);
      return { key: `pet${i}`, label: `Pet ${i + 1}: ${d?.name ?? pet.id} ${pet.stars}★${pet.active ? '' : ' (not active)'}`, src: assetUrl(d?.icon), color: d ? rarityColor(d.rarity) : undefined, badge: `${pet.stars}★`, dim: !pet.active,
        cost: petCost(data, pet.id, pet.stars),
        // Turn a pet on / off from its tile, without opening it (user, 2026-12-14).
        toggle: { on: pet.active, label: `Activate ${d?.name ?? pet.id}`, onChange: (v: boolean) => update((p) => void (p.pets[i]!.active = v)) },
      };
    }),
    ...Array.from({ length: Math.max(0, cfg.pets.max_equipped - profile.pets.length) }, (_, k) => ({ key: `add${k}`, label: 'Add a pet', empty: true, glyph: 'pet' })),
  ];
  if (off) {
    return (
      <div className="pets-off" title="Pets can't be on in raids">
        <SlotTiles label="Pet slots" className="pet-slots" tiles={tiles.map(({ toggle: _t, ...t }) => ({ ...t, dim: true, disabled: true }))} open={null} onOpen={() => {}} />
      </div>
    );
  }
  if (compact) {
    // A slot opens the picture picker beside it, pets split by rarity (user, 2026-12-13: never an automatic pick).
    const i = openSlot?.startsWith('pet') ? Number(openSlot.slice(3)) : -1;
    const pet = i >= 0 ? profile.pets[i] : undefined;
    const def = pet ? data.pets.get(pet.id) : undefined;
    const shown = def && pet ? petSkillText(def.skill.text, def.star_effects, pet.stars) : null;
    const pick = (v: string) =>
      update((p) => {
        const stars = p.owned_pets.find((o) => o.id === v)?.stars ?? 0;
        if (i >= 0 && p.pets[i]) p.pets[i] = { id: v, stars, active: p.pets[i]!.active };
        else if (p.pets.length < cfg.pets.max_equipped) p.pets.push({ id: v, stars, active: true });
      });
    const rarities = [...new Set(sorted.map((d) => d.rarity))];
    return (
      <SlotHost
        className="pet-host"
        tiles={<SlotTiles label="Pet slots" className="pet-slots" tiles={tiles} open={openSlot} onOpen={setOpenSlot} />}
        open={!!openSlot}
        title={pet ? `Pet ${i + 1}` : 'Add a pet'}
        onClose={() => setOpenSlot(null)}
      >
        <PicGroups
          label="Pets"
          value={pet?.id ?? null}
          groups={rarities.map((r) => ({
            name: r[0]!.toUpperCase() + r.slice(1),
            color: rarityColor(r),
            options: sorted
              .filter((d) => d.rarity === r)
              .map((d) => ({
                value: d.id,
                label: d.name,
                src: assetUrl(d.icon),
                color: rarityColor(d.rarity),
                title: `${d.name}${d.ignored ? ' (not simulated)' : d.role === 'economy' ? ' (shop only)' : ''}`,
                // One of each pet (user, 2026-11-06).
                disabled: d.id !== pet?.id && profile.pets.some((x) => x.id === d.id),
              })),
          }))}
          onPick={(v) => {
            pick(v);
            if (i < 0) setOpenSlot(`pet${profile.pets.length}`);
          }}
          onNone={
            pet
              ? () => {
                  update((p) => void p.pets.splice(i, 1));
                  setOpenSlot(null);
                }
              : undefined
          }
          noneLabel="Remove pet"
        />
        {pet && (
          <div className="popout-details">
            <div className="row small">
              <b>{def?.name ?? pet.id}</b>
              <StarChips label="Pet stars" max={cfg.pets.max_stars} value={pet.stars} onPick={(v) => update((p) => void (p.pets[i]!.stars = v))} />
              <ToggleChip on={pet.active} onChange={(v) => update((p) => void (p.pets[i]!.active = v))} title="Its skill is used this run (costs points)">
                Active
              </ToggleChip>
              <span className="pet-points" title="Activation cost">
                <img src={petCostIcon()} alt="Cost" />
                {petCost(data, pet.id, pet.stars)}
              </span>
            </div>
            <KeptSpawns data={data} pet={pet} onPick={(n) => update((p) => void (p.pets[i]!.kept = n || undefined))} />
            {def && shown && (
              <div className="small muted pet-text">
                {def.skill.name}: <IconText text={shown.text} />
                {shown.extra.map((x) => (
                  <div key={x}>{x}</div>
                ))}
              </div>
            )}
          </div>
        )}
      </SlotHost>
    );
  }
  return (
    <>
      {/* The points bar only in the list view; compact shows the points as a fraction (user, 2026-12-13). */}
      {!compact && (
        <div className={`meter${used > max ? ' over' : ''}`} title={`Active pets cost ${used} / ${max} points`}>
          <div style={{ width: `${Math.min(100, (used / max) * 100)}%` }} />
        </div>
      )}
      {compact && (
        <SlotTiles
          label="Pet slots"
          className="pet-slots"
          tiles={tiles}
          open={openSlot}
          onOpen={(k) => {
            if (k?.startsWith('add')) {
              addPet();
              setOpenSlot(`pet${profile.pets.length}`);
            } else setOpenSlot(k);
          }}
        />
      )}
      {profile.pets.map((pet, i) => {
        if (compact && openSlot !== `pet${i}`) return null;
        const def = data.pets.get(pet.id);
        const shown = def ? petSkillText(def.skill.text, def.star_effects, pet.stars) : null;
        return (
          <div key={i} className={compact ? 'slot-open slot-open-up' : undefined} style={{ marginTop: 4 }}>
            <div className="row small">
              <PicSelect
                label={`Pet ${i + 1}`}
                value={pet.id}
                picSize={28}
                options={sorted.map((d) => ({
                  value: d.id,
                  label: d.name,
                  src: assetUrl(d.icon),
                  color: rarityColor(d.rarity),
                  group: d.rarity[0]!.toUpperCase() + d.rarity.slice(1),
                  tag: d.ignored ? 'not simulated' : d.role === 'economy' ? 'shop only' : undefined,
                  // One of each pet (user, 2026-11-06).
                  disabled: d.id !== pet.id && profile.pets.some((x) => x.id === d.id),
                }))}
                onChange={(v) => update((p) => void (p.pets[i] = { active: pet.active, id: v, stars: p.owned_pets.find((o) => o.id === v)?.stars ?? 0 }))}
              />
              <select value={pet.stars} aria-label="Pet stars" title="Your account's stars for this pet (the same in every build)" onChange={(e) => update((p) => void (p.pets[i]!.stars = Number(e.target.value)))}>
                {Array.from({ length: cfg.pets.max_stars + 1 }, (_, s) => (
                  <option key={s} value={s}>
                    {s}★
                  </option>
                ))}
              </select>
              <label title="Its skill is used this run (costs points)">
                <input type="checkbox" checked={pet.active} onChange={(e) => update((p) => void (p.pets[i]!.active = e.target.checked))} /> active
              </label>
              <span className="muted" title="Activation cost">
                {petCost(data, pet.id, pet.stars)} pt
              </span>
              <button aria-label="Remove pet" onClick={() => update((p) => void p.pets.splice(i, 1))}>
                ✕
              </button>
            </div>
            <KeptSpawns data={data} pet={pet} onPick={(n) => update((p) => void (p.pets[i]!.kept = n || undefined))} />
            {def && shown && (
              <div className="small muted pet-text" title={[shown.text, ...shown.extra].join('\n')}>
                {def.skill.name}: <IconText text={shown.text} />
                {shown.extra.map((x) => (
                  <div key={x}>{x}</div>
                ))}
              </div>
            )}
          </div>
        );
      })}
      {!compact && profile.pets.length < cfg.pets.max_equipped && (
        <button style={{ marginTop: 6 }} onClick={addPet}>
          Add pet
        </button>
      )}

    </>
  );
}

/**
 * The build hero's skill links, in their own box (user, 2026-12-13: separate from Skins). Links are the
 * account's: the same in every build with this hero, also in the Profile tab. Compact view: one picture per
 * slot (a slot the hero's stars haven't opened yet shows dimmed); clicking one opens the link pickers. A
 * double-up build shows both heroes' links.
 */
export function LinksEditor({ data, profile, update, partnerId = null, compact = false, anyLink = false }: { data: GameData; profile: Profile; update: Update; partnerId?: string | null; compact?: boolean; /** An opponent's: every link can be picked (its hero then counts as owned at the stars it needs). */ anyLink?: boolean }) {
  const [openSlot, setOpenSlot] = useOpenSlot();
  const cfg = data.config!;
  const hero = profile.active_hero ? data.heroes.get(profile.active_hero) : undefined;
  if (!hero) return <div className="small muted">Pick a hero first.</div>;
  const partner = partnerId && partnerId !== hero.id ? data.heroes.get(partnerId) : undefined;
  const heroes: [Hero, 'main' | 'partner' | undefined][] = partner ? [[hero, 'main'], [partner, 'partner']] : [[hero, undefined]];
  return (
    <div className={partner ? 'links-two' : undefined}>
      {heroes.map(([h, dualSlot]) => {
        const owned = profile.heroes.find((x) => x.id === h.id);
        // Two heroes: one link each, the first hero's from 4★ and the second one's from 8★ (user, 2026-12-29).
        const need = dualSlot ? [cfg.dual_hero.link_slot_stars[dualSlot]] : cfg.heroes.skill_link_stars;
        const open = owned ? need.filter((st) => st <= owned.stars).length : 0;
        const tiles = need.map((stars, i): SlotTile => {
          const key = `${h.id}:${i}`;
          const owner = dualSlot ? { owner: h.icon ? assetUrl(h.icon) : classIcon(h.class) } : {};
          const slot = dualSlot ? `${h.name}'s link slot` : `Link slot ${i + 1}`;
          if (i >= open) return { ...owner, key, label: `${slot}: opens at ${stars}★`, empty: true, glyph: 'link', dim: true, locked: true, badge: `${stars}★` };
          const l = owned?.links[i];
          const from = l ? [...data.heroes.values()].find((x) => x.skill_links.some((y) => y.skill === l)) : undefined;
          return l
            ? { ...owner, key, label: `${slot}: ${data.skills.get(l)?.name ?? l}`, src: from?.icon ? assetUrl(from.icon) : undefined, glyph: 'link' }
            : { ...owner, key, label: `${slot}: empty`, empty: true, glyph: 'link' };
        });
        const body = owned ? (
          <>
            <SkillLinksEditor hero={h} owned={owned} {...(dualSlot ? { needs: need } : {})} data={data} profile={profile} update={update} />
          </>
        ) : null;
        return (
          <div key={h.id} className="hero-links">
            {partner && !compact && <div className="small"><b>{h.name}</b></div>}
            {/* A hero I don't own: just the locked slots (the Hero box already says they aren't owned, user 2026-12-13). */}
            {compact || !owned ? (
              <>
              <SlotHost
                className="link-host"
                tiles={<SlotTiles label={partner ? `${h.name} link slots` : 'Link slots'} className="link-slots" tiles={tiles} open={owned ? openSlot : null} onOpen={owned ? setOpenSlot : () => {}} />}
                open={!!owned && !!openSlot?.startsWith(`${h.id}:`)}
                title={partner ? `${h.name}'s link` : `Link slot ${Number(openSlot?.split(':')[1] ?? 0) + 1}`}
                onClose={() => setOpenSlot(null)}
              >
                {owned && openSlot?.startsWith(`${h.id}:`) && <LinkPicker anyLink={anyLink} data={data} profile={profile} update={update} hero={h} owned={owned} slot={Number(openSlot.split(':')[1])} />}
              </SlotHost>
              <SlotNotes notes={(owned?.links ?? []).slice(0, open).map((l) => { const k = linkInfo(data, l); return { name: data.skills.get(l)?.name ?? l, ...k, starsTitle: `Needs ${k.from} at ${k.stars}★` }; })} />
              </>
            ) : (
              body
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * A link slot's picker: every same-class hero's link as that hero's picture; links whose hero isn't at the
 * needed stars yet are greyed out under a faded lock (user, 2026-12-13: show everything).
 */
/** Whose skill a link is, and what it does. */
const linkInfo = (data: GameData, skill: string) => {
  const from = [...data.heroes.values()].find((h) => h.skills.some((s) => s.id === skill));
  return {
    from: from?.name ?? '',
    text: from?.skills.find((s) => s.id === skill)?.text ?? '',
    src: from && (from.icon ? assetUrl(from.icon) : classIcon(from.class)),
    /** The stars its hero needs for it. */
    stars: from?.skill_links.find((l) => l.skill === skill)?.stars,
  };
};

/** Phones: under the slots, each picked one's name and what it does, since there's no hovering to read it (Discord suggestion, 2026-12-27). */
export interface SlotNote {
  name: string;
  from: string;
  text?: string;
  /** The hero's (or skin's) picture beside it. */
  src?: string;
  /** In the pill beside the name: the stars a link's hero needs, or the skin's stars. */
  stars?: number;
  starsTitle?: string;
}

/** A name with the star level it needs in a small pill (Discord suggestion, 2026-12-28). */
const StarPill = ({ stars, title }: { stars?: number; title?: string }) => (stars === undefined ? null : <span className="star-pill" title={title}>{stars}★</span>);

export function SlotNotes({ notes }: { notes: SlotNote[] }) {
  if (!useMedia(PHONE) || !notes.length) return null;
  return (
    <div className="slot-notes">
      {notes.map((n) => (
        <div key={n.name} className="slot-note">
          {n.src && <img className="slot-note-pic" src={n.src} alt="" />}
          <div>
            <b>{n.name}</b> <StarPill stars={n.stars} title={n.starsTitle} /> <span className="muted">{n.from}</span>
            {n.text && (
              <div className="muted slot-note-text">
                <IconText text={n.text} />
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function LinkPicker({ data, profile, update, hero, owned, slot, note, anyLink = false }: { anyLink?: boolean; data: GameData; profile: Profile; update: Update; hero: Hero; owned: OwnedHero; slot: number; note?: string }) {
  const ownedStars = new Map(profile.heroes.map((h) => [h.id, h.stars]));
  const current = owned.links[slot] ?? null;
  const options = [...data.heroes.values()]
    .filter((h) => h.class === hero.class && h.id !== hero.id)
    .flatMap((h) =>
      h.skill_links.map((l) => {
        const name = data.skills.get(l.skill)?.name ?? l.skill;
        const have = ownedStars.get(h.id);
        const locked = !anyLink && (have ?? -1) < l.stars;
        return {
          value: l.skill,
          label: `${name} (${h.name})`,
          src: h.icon ? assetUrl(h.icon) : classIcon(h.class),
          locked,
          badge: `${l.stars}★`,
          disabled: l.skill !== current && owned.links.includes(l.skill),
          title: `${name}, from ${h.name}${locked ? `: needs ${h.name} at ${l.stars}★${have === undefined ? ' (not in your Profile)' : ` (yours: ${have}★)`}` : ''}`,
        };
      }),
    );
  const set = (v: string | null) =>
    update((p) => {
      const o = p.heroes.find((x) => x.id === hero.id)!;
      const l = [...o.links];
      if (v) l[slot] = v;
      else l.splice(slot, 1);
      o.links = l.filter(Boolean);
      const src = v && anyLink ? [...data.heroes.values()].find((h) => h.skill_links.some((x) => x.skill === v)) : undefined;
      const need = src?.skill_links.find((x) => x.skill === v)?.stars ?? 0;
      const theirs = p.heroes.find((x) => x.id === src?.id);
      if (theirs) theirs.stars = Math.max(theirs.stars, need);
      else if (src) p.heroes.push({ id: src.id, stars: need, links: [], skin: null });
    });
  const from = current ? [...data.heroes.values()].find((h) => h.skill_links.some((l) => l.skill === current)) : undefined;
  const info = current ? linkInfo(data, current) : null;
  return (
    <>
      <PicGrid label="Skill links" options={options} value={current} onPick={set} onNone={current ? () => set(null) : undefined} noneLabel="No link" />
      {current && (
        <div className="popout-details small">
          <div className="slot-note">
            {info?.src && <img className="slot-note-pic" src={info.src} alt="" />}
            <div>
              <b>{data.skills.get(current)?.name ?? current}</b> <StarPill stars={info?.stars} title={`Needs ${info?.from} at ${info?.stars}★`} /> <span className="muted">from {from?.name ?? '?'}</span>
              <div className="muted">
                <IconText text={info?.text ?? ''} />
              </div>
            </div>
          </div>
        </div>
      )}
      {note && <div className="small muted">{note}</div>}
    </>
  );
}

// ------------------------------------------------------------------ skins

export const skinFor = (skin: Skin, hero: Hero | undefined) => {
  const a = skin.available;
  return !!hero && !!a && (a.all || (a.classes ?? []).includes(hero.class) || (a.heroes ?? []).includes(hero.id));
};

/** The skins this build's hero (either hero of a double-up build: `partnerId`) can bring (up to 2), each with its stars and whether its quest is done. */
export function SkinsEditor({ data, profile, update, account = false, partnerId = null, compact = false }: { data: GameData; profile: Profile; update: Update; account?: boolean; partnerId?: string | null; compact?: boolean }) {
  const [openSlot, setOpenSlot] = useOpenSlot();
  useEffect(() => {
    if (!openSlot) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpenSlot(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openSlot, setOpenSlot]);
  const hero = profile.active_hero ? data.heroes.get(profile.active_hero) : undefined;
  const partner = partnerId ? data.heroes.get(partnerId) : undefined;
  const equipped = profile.equipped_skins ?? [];
  // Two heroes: each has a slot of its own, for a skin that fits them (user, 2026-12-29). One that nobody can wear shows in a free slot.
  const dual = !!hero && !!partner && partner.id !== hero.id;
  const slotHero = (i: number) => (i === 0 || !dual ? hero : partner);
  const worn = dual ? skinWearers({ hero: hero!, partner: partner!, data }, equipped) : null;
  const spare = equipped.filter((id) => worn && !worn.get(id));
  const inSlot = worn ? [0, 1].map((i) => equipped.find((id) => worn.get(id)?.id === slotHero(i)?.id) ?? spare.shift()) : equipped;
  const starsOf = (id: string) => profile.skins?.find((x) => x.id === id)?.stars ?? 0;
  const all = [...data.skins.values()].filter((s) => s.skill && !s.enemy_only);
  // The ones this hero can use, plus any brought that it can't (so they can be taken off).
  const shown = all.filter((s) => skinFor(s, hero) || skinFor(s, partner) || equipped.includes(s.id));
  if (!hero) return <div className="small muted">Pick a hero to see the skins they can use.</div>;
  if (shown.length === 0) return <div className="small muted">No skin skill is available to {hero.name}.</div>;
  /** A skin whose quest is read from the bag can only be forced on; any other's quest is marked done. */
  const questKey = (s: Skin) => (s.quest_check && s.quest_check.type !== 'run' ? 'skin_quests_forced' : 'skin_quests_done');
  const setQuest = (s: Skin, on: boolean) =>
    update((p) => {
      const key = questKey(s);
      const list = (p[key] ?? []).filter((x) => x !== s.id);
      p[key] = on ? [...list, s.id] : list;
    });
  const tiles: SlotTile[] = [
    ...[0, 1].map((i): SlotTile => {
      const sk = inSlot[i] ? data.skins.get(inSlot[i]!) : undefined;
      const wearer = slotHero(i);
      const owner = dual && wearer ? { owner: wearer.icon ? assetUrl(wearer.icon) : classIcon(wearer.class) } : {};
      const whose = dual && wearer ? `${wearer.name}'s skin` : `Skin ${i + 1}`;
      return sk
        ? { // Its quest on the picture, like a pet's switch (tester, 2026-12-28).
            toggle: { on: (profile[questKey(sk)] ?? []).includes(sk.id), tick: true, label: `${sk.name}: ${questKey(sk) === 'skin_quests_forced' ? 'force on' : 'quest done'}`, onChange: (on) => setQuest(sk, on) },
            ...owner, key: `skin${i}`, label: `${whose}: ${sk.name}`, src: assetUrl(sk.icon), color: (profile.skin_quests_done ?? []).includes(sk.id) || (profile.skin_quests_forced ?? []).includes(sk.id) ? rarityColor(sk.rarity ?? 'legendary') : undefined, badge: `${profile.skins?.find((x) => x.id === sk.id)?.stars ?? 0}★` }
        : { ...owner, key: `skin${i}`, label: `${whose}: empty`, empty: true, glyph: 'skin' };
    }),
  ];
  const list = (
    <>
      {shown.map((s) => {
        const on = equipped.includes(s.id);
        const stars = profile.skins?.find((x) => x.id === s.id)?.stars ?? 0;
        return (
          <div key={s.id} style={{ marginTop: 4 }}>
            <div className="skin-row small">
              <label className="check-line" style={{ flex: 1, minWidth: 0 }} title={`${skinSkillText(s, stars)}${s.skill!.by_grade ? `\nBy grade: ${s.skill!.by_grade}` : ''}\nQuest: ${s.skill!.quest}`}>
                <input
                  type="checkbox"
                  aria-label={`Bring ${s.name}`}
                  disabled={!on && equipped.length >= 2}
                  checked={on}
                  onChange={(e) =>
                    update((p) => {
                      p.equipped_skins = (p.equipped_skins ?? []).filter((x) => x !== s.id);
                      p.skin_quests_done = (p.skin_quests_done ?? []).filter((x) => x !== s.id);
                      p.skin_quests_forced = (p.skin_quests_forced ?? []).filter((x) => x !== s.id);
                      if (e.target.checked) {
                        p.equipped_skins = [...p.equipped_skins, s.id].slice(0, 2);
                        // Bringing a skin means owning it.
                        if (!(p.skins ?? []).some((x) => x.id === s.id)) p.skins = [...(p.skins ?? []), { id: s.id, stars }];
                      }
                    })
                  }
                />
                <span className="skin-pic pic-frame" style={{ ['--rc' as string]: rarityColor(s.rarity ?? 'legendary') }}>
                  <Pic icon={s.icon} size={28} />
                </span>
                <span className="skin-name">
                  <b>{s.skill!.name}</b> <span className="muted">({s.name})</span>
                  {s.status === 'shop' && <span className="muted"> · shop only</span>}
                  {s.status === 'needs_values' && <span className="warn"> · not simulated</span>}
                </span>
              </label>
              <select aria-label={`${s.name} stars`} title="Your account's stars for this skin (the same in every build)" value={String(stars)} onChange={(e) => update((p) => void (p.skins = [...(p.skins ?? []).filter((x) => x.id !== s.id), { id: s.id, stars: Number(e.target.value) }]))}>
                {Array.from({ length: 6 }, (_, k) => (
                  <option key={k} value={k}>
                    {k}★
                  </option>
                ))}
              </select>
              {s.quest_check && s.quest_check.type !== 'run' ? (
                <label title="Its quest is checked from the bag. Force it on: the skill works even if this bag doesn't meet the quest now (it was met earlier in the run, e.g. creatures sold since)">
                  <input
                    type="checkbox"
                    aria-label={`${s.name} forced on`}
                    disabled={!on}
                    checked={on && (profile.skin_quests_forced ?? []).includes(s.id)}
                    onChange={(e) =>
                      update((p) => {
                        const list = (p.skin_quests_forced ?? []).filter((x) => x !== s.id);
                        p.skin_quests_forced = e.target.checked ? [...list, s.id] : list;
                      })
                    }
                  />{' '}
                  force on
                </label>
              ) : (
              <label title="The skill only works once its quest is done in the run">
                <input
                  type="checkbox"
                  aria-label={`${s.name} quest done`}
                  disabled={!on}
                  checked={on && (profile.skin_quests_done ?? []).includes(s.id)}
                  onChange={(e) =>
                    update((p) => {
                      const list = (p.skin_quests_done ?? []).filter((x) => x !== s.id);
                      p.skin_quests_done = e.target.checked ? [...list, s.id] : list;
                    })
                  }
                />{' '}
                quest
              </label>
              )}
            </div>
            {on && !skinFor(s, hero) && !skinFor(s, partner) && <div className="small warn">Not available to {hero.name}: it does nothing with this hero.</div>}
          </div>
        );
      })}
    </>
  );
  if (compact) {
    // Same popout as the other slots (user, 2026-12-13): skin pictures with no frame unless that skin's effect is
    // active (brought, and its quest done or forced on), then the picked one's stars and quest as chips.
    const i = openSlot?.startsWith('skin') ? Number(openSlot.slice(4)) : -1;
    const cur = i >= 0 ? inSlot[i] : undefined;
    const wearer = slotHero(Math.max(0, i));
    const s = cur ? data.skins.get(cur) : undefined;
    const active = (id: string) => equipped.includes(id) && ((profile.skin_quests_done ?? []).includes(id) || (profile.skin_quests_forced ?? []).includes(id));
    const stars = s ? (profile.skins?.find((x) => x.id === s.id)?.stars ?? 0) : 0;
    const pick = (v: string | null) => {
      const list = dual ? [0, 1].map((k) => (k === i ? v : inSlot[k])).filter((x): x is string => !!x) : [...equipped];
      // A skin anyone can wear goes to the first hero while that one has none: the box follows it.
      if (dual && v) setOpenSlot(`skin${skinWearers({ hero: hero!, partner: partner!, data }, list).get(v)?.id === hero!.id ? 0 : 1}`);
      update((p) => {
        const old = cur;
        if (old) {
          p.skin_quests_done = (p.skin_quests_done ?? []).filter((x) => x !== old);
          p.skin_quests_forced = (p.skin_quests_forced ?? []).filter((x) => x !== old);
        }
        if (!dual) {
          if (!v) list.splice(i, 1);
          else if (i < list.length) list[i] = v;
          else list.push(v);
        }
        if (v) {
          // Bringing a skin means owning it.
          if (!(p.skins ?? []).some((x) => x.id === v)) p.skins = [...(p.skins ?? []), { id: v, stars: 0 }];
        }
        p.equipped_skins = list.slice(0, 2);
      });
    };
    return (
      <>
      <SlotHost
        className="skin-host"
        tiles={<SlotTiles label="Skin slots" className="skin-slots" tiles={tiles} open={openSlot} onOpen={setOpenSlot} />}
        open={i >= 0}
        title={dual && wearer ? `${wearer.name}'s skin` : `Skin ${i + 1}`}
        onClose={() => setOpenSlot(null)}
      >
        <PicGrid
          className="skin-pics"
          label="Skins"
          value={cur ?? null}
          options={shown.filter((k) => !dual || skinFor(k, wearer) || k.id === cur).map((k) => ({
            value: k.id,
            label: k.name,
            src: assetUrl(k.icon),
            color: active(k.id) ? rarityColor(k.rarity ?? 'legendary') : undefined,
            title: `${k.skill!.name} (${k.name})${k.status === 'shop' ? ', shop only' : k.status === 'needs_values' ? ', not simulated' : ''}`,
            disabled: k.id !== cur && equipped.includes(k.id),
          }))}
          onPick={(v) => pick(v)}
          onNone={cur ? () => pick(null) : undefined}
          noneLabel="No skin"
        />
        {s && (
          <div className="popout-details">
            <div className="row small">
              <b>{s.skill!.name}</b>
              <span className="muted">{s.name}</span>
            </div>
            <div className="row small">
              <StarChips label={`${s.name} stars`} max={5} value={stars} onPick={(v) => update((p) => void (p.skins = [...(p.skins ?? []).filter((x) => x.id !== s.id), { id: s.id, stars: v }]))} />
              {s.quest_check && s.quest_check.type !== 'run' ? (
                <ToggleChip on={(profile.skin_quests_forced ?? []).includes(s.id)} onChange={(v) => setQuest(s, v)} title="Its quest is checked from the bag. Force it on: the skill works even if this bag doesn't meet the quest now">
                  Force on
                </ToggleChip>
              ) : (
                <ToggleChip on={(profile.skin_quests_done ?? []).includes(s.id)} onChange={(v) => setQuest(s, v)} title="The skill only works once its quest is done in the run">
                  Quest done
                </ToggleChip>
              )}
            </div>
            <div className="small muted skin-reward">
              <IconText text={skinSkillText(s, stars)} />
            </div>
            <div className="small muted">Quest: {s.skill!.quest}</div>
            {!skinFor(s, wearer) && <div className="small warn">Not available to {wearer!.name}: it does nothing with this hero.</div>}
          </div>
        )}
      </SlotHost>
      <SlotNotes notes={equipped.flatMap((id) => { const k = data.skins.get(id); return k?.skill ? [{ name: k.skill.name, from: k.name, text: skinSkillText(k, starsOf(id)), src: assetUrl(k.icon), stars: starsOf(id) }] : []; })} />
      </>
    );
  }
  const listOpen = !compact || !!openSlot?.startsWith('skin');
  return (
    <>
      {compact && <SlotTiles label="Skin slots" className="skin-slots" tiles={tiles} open={openSlot} onOpen={setOpenSlot} />}
      {listOpen && !compact && <div className="skin-list">{list}</div>}
      {/* Compact: a popup over the page, like a hero's in the Profile tab (user, 2026-12-13): pick up to 2, set stars. */}
      {listOpen && compact && (
        <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setOpenSlot(null)}>
          <div className="dialog panel skin-popup" role="dialog" aria-modal="true" aria-label="Skins">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <h2 style={{ margin: 0 }}>Skins <span className="small muted">{equipped.length} / 2</span></h2>
              <button className="icon-button" aria-label="Close" onClick={() => setOpenSlot(null)}>
                ✕
              </button>
            </div>
            <div className="skin-list">{list}</div>
          </div>
        </div>
      )}
    </>
  );
}

// ------------------------------------------------------------------ stats

/** HP, ATK and Block as typed in, and every other stat as calculated from gear, blessings and auras. */
export function BuildStats({ data, profile, update, account: mine = false, readOnly = false, open }: { data: GameData; profile: Profile; update: Update; account?: boolean; readOnly?: boolean; open?: boolean }) {
  const account = computeAccountStats(data, profile, profile.active_hero);
  const fmtStat = (n: number) => String(Math.round(n * 100) / 100);
  const stats = [...data.stats.values()];
  const shown = stats.filter((s) => s.group === 'detailed' && s.id !== 'hp_pct' && s.id !== 'atk_pct').filter((s) => (account.detailed[s.id] ?? 0) !== 0);
  return (
    <>
      {mine && <div className="small muted">HP, ATK and Block are your account's (type them on the Battle page), as the game's Stat Details screen shows them: the same in every build.</div>}
      <div className="row small" title="As the game's Stat Details screen shows them">
        {stats
          .filter((s) => s.group === 'basic')
          .map((s) => {
            const key = s.id === 'initial_block' ? 'initial_block' : (s.id as 'hp' | 'atk');
            return (
              <label key={s.id} className="muted">
                {s.name === 'Initial Block' ? 'Block' : s.name}{' '}
                {readOnly ? <b>{String(profile.basic_stats[key])}</b> : <AbbrevInput label={s.name} value={profile.basic_stats[key]} onCommit={(v) => update((p) => void (p.basic_stats[key] = v))} width={70} />}
              </label>
            );
          })}
      </div>
      <details style={{ marginTop: 6 }} open={open}>
        <summary className="small">
          Calculated stats <span className="muted">({shown.length}, from gear, blessings and auras)</span>
        </summary>
        <table className="stats" aria-label="Calculated stats">
          <tbody>
            {shown.map((s) => (
              <tr key={s.id}>
                <td title={s.notes}>{s.name}</td>
                <td>
                  {fmtStat(account.detailed[s.id] ?? 0)}
                  {s.unit === 'pct' ? '%' : ''}
                </td>
                <td className="small muted">
                  {[s.default ? `base ${s.default}` : '', ...account.parts.filter((p) => p.stat === s.id).map((p) => `${p.label} ${p.amount >= 0 ? '+' : ''}${fmtStat(p.amount)}`)].filter(Boolean).join(' · ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      {account.notes.map((n) => (
        <div key={n} className="issue warning small">
          {n}
        </div>
      ))}
    </>
  );
}
