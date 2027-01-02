/**
 * Profile tab (SPEC §8.1): the account, the same for every build and saved automatically — the heroes I own with their stars, skill links and Dragon's Blessings, the pets
 * and skins I own with their stars, my auras, artifacts and relics. What's chosen per build is in the Build tab.
 */
import { setSettings, useSettings } from '../settings';
import type { GameData, Hero, Issue } from '../../engine/loader';
import { formatIssue } from '../../engine/loader';
import type { LoadoutIssue } from '../../engine/loadout';
import { CLASSES, type Profile } from '../../engine/model';
import { formatShown, parseAbbrev } from '../../engine/numbers';
import { type IssueAction, IssueLine } from './StatsPanel';
import { AbbrevInput } from './AbbrevInput';
import { ArtifactStars } from './GearEditor';
import { BlessingsEditor } from './BlessingsEditor';
import { sortPets } from './PetsEditor';
import { IconText } from '../keywordIcons';
import { skinSkillText } from '../state/skinText';
import { MaxFoeButton } from './MaxFoe';
import { GearIcon } from './Sprite';
import { rarityColor } from './BagGrid';
import { artifactMainStat, artifactStarsOf } from '../../engine/artifacts';
import { LockPic, Pic } from './Pic';
import { classIcon, statusIcon } from '../assets';
import { StatTile } from './Chips';
import { useEffect, useRef, useState } from 'react';
import type { OwnedHero } from './setupTypes';

interface Props {
  data: GameData;
  profile: Profile;
  issues: Issue[];
  loadoutIssues: LoadoutIssue[];
  onGoToIssue?: (i: LoadoutIssue) => void;
  fixesForIssue?: (i: LoadoutIssue) => IssueAction[];
  /** Editing the typed-in enemy's account (saved with the build it belongs to). */
  editingEnemy?: boolean;
  /**
   * Show the Stats box here. My HP / ATK / Block are edited in the Battle tab's "You" box (user, 2026-12-12:
   * stats belong with the battle); the box stays here for the enemy's account and on phones, where that box isn't shown.
   */
  showStats?: boolean;
  onChange: (p: Profile) => void;
}

const STAT_KEYS = [
  ['hp', 'HP', 'HP'],
  ['atk', 'ATK', 'Attack'],
  ['initial_block', 'Block', 'Block'],
] as const;

/**
 * HP / ATK / Block as editable stat tiles (user, 2026-12-12: typed in only, the same look as the opponent's tiles,
 * no helper text). The same in every build (they're the account's). With `scaleFrom`, a "× yours" box sets all
 * three to those stats times a number (an enemy as strong as me, or twice as strong …).
 */
export function StatsEditor({ profile, onChange, scaleFrom, label = '' }: { data?: GameData; profile: Profile; editingEnemy?: boolean; onChange: (p: Profile) => void; scaleFrom?: Profile; label?: string }) {
  const update = (fn: (p: Profile) => void) => {
    const next = structuredClone(profile);
    fn(next);
    onChange(next);
  };
  const [mult, setMult] = useState('');
  const scale = (text: string) => {
    setMult(text);
    const m = Number(text.replace(',', '.'));
    if (!scaleFrom || !text.trim() || !Number.isFinite(m) || m < 0) return;
    update((p) => {
      for (const [k] of STAT_KEYS) {
        let v = 0;
        try {
          v = parseAbbrev(scaleFrom.basic_stats[k]);
        } catch {
          return;
        }
        p.basic_stats[k] = formatShown(v * m);
      }
    });
  };
  return (
    <div className="stat-tiles small-tiles edit-tiles" data-tour="battle.stats">
      {STAT_KEYS.map(([k, name, icon]) => (
        <StatTile
          key={k}
          icon={statusIcon(icon)}
          label={name}
          value={<AbbrevInput label={`${label}${k === 'initial_block' ? 'Initial Block' : name}`} value={profile.basic_stats[k]} onCommit={(v) => update((p) => void (p.basic_stats[k] = v))} width={90} />}
        />
      ))}
      {scaleFrom && (
        <StatTile
          label="× yours"
          value={
            <input
              aria-label="Times your stats"
              title="Set HP, ATK and Block to your stats times this number"
              placeholder="1.5"
              inputMode="decimal"
              value={mult}
              onChange={(e) => scale(e.target.value)}
              style={{ width: 60 }}
            />
          }
        />
      )}
    </div>
  );
}

export function ProfileEditor({ data, profile, issues, loadoutIssues, onGoToIssue, fixesForIssue, editingEnemy = false, showStats = editingEnemy, onChange }: Props) {
  const update = (fn: (p: Profile) => void) => {
    const next = structuredClone(profile);
    fn(next);
    onChange(next);
  };
  const owned = new Map(profile.heroes.map((h) => [h.id, h]));
  /** The hero whose popup is open (user, 2026-12-12: a grid of hero cards, each opening a popup). */
  const [openHero, setOpenHero] = useState<string | null>(null);
  const heroesByClass = CLASSES.map((c) => [c, [...data.heroes.values()].filter((h) => h.class === c)] as const);

  const cfg = data.config!;
  const ownedPets = new Map(profile.owned_pets.map((p) => [p.id, p.stars]));
  const ownedSkins = new Map(profile.skins.map((s) => [s.id, s.stars]));
  const skinHeroes = (s: (typeof data.skins extends Map<string, infer T> ? T : never)) =>
    s.available?.all ? 'all heroes' : [...(s.available?.heroes ?? []).map((h) => data.heroes.get(h)?.name ?? h), ...(s.available?.classes ?? [])].join(', ');

  return (
    <div className="page profile-page fit-page">
      {showStats && (
        <div className="panel profile-stats" data-tour="profile.stats">
          <h2>Stats</h2>
          <StatsEditor data={data} profile={profile} editingEnemy={editingEnemy} onChange={onChange} />
        </div>
      )}
      <div className="stack">
        <div className="panel profile-heroes" data-tour="profile.heroes">
          <h2>
            Heroes <span className="small muted">{owned.size} of {data.heroes.size} owned</span>
          </h2>
          {editingEnemy ? <MaxFoeButton data={data} profile={profile} onChange={onChange} /> : <MaxEverythingToggle />}
          <div className="small muted panel-note">
            {editingEnemy
              ? "The enemy's heroes, stars, skill links and blessings (saved with this build)."
              : "Pick each hero's stars. Click a hero for its Dragon's Blessings and skills."}
          </div>
          {issues.map((i, k) => (
            <div key={k} className={`issue ${i.level === 'info' ? '' : i.level}`}>
              {formatIssue(i)}
            </div>
          ))}
          {loadoutIssues.map((i, k) => (
            <IssueLine key={`l${k}`} issue={i} actions={fixesForIssue?.(i)} onGo={onGoToIssue && (() => (/^blessing_/.test(i.code) && i.ref ? setOpenHero(i.ref) : onGoToIssue(i)))} />
          ))}
          {heroesByClass.map(([c, hs]) => (
            <div key={c} className="hero-class">
              <h3 style={{ textTransform: 'capitalize' }}>{c}</h3>
              <div className="hero-grid">
                {hs.map((h) => (
                  <HeroTile key={h.id} hero={h} owned={owned.get(h.id)} max={cfg.heroes.max_stars} update={update} onOpen={() => setOpenHero(h.id)} />
                ))}
              </div>
            </div>
          ))}
          {openHero && data.heroes.get(openHero) && (
            <HeroPopup hero={data.heroes.get(openHero)!} owned={owned.get(openHero)} data={data} profile={profile} update={update} onClose={() => setOpenHero(null)} />
          )}
        </div>
      </div>

      <div className="stack">
        {!editingEnemy && (
          <div className="panel profile-pets" data-tour="profile.pets">
            <h2>
              Pets <span className="small muted">{profile.owned_pets.length} of {data.pets.size} owned</span>
            </h2>
            <div className="small muted panel-note">The pets you own and their stars. A build picks up to 3 of them (Build tab, Pets box).</div>
            <div className="owned-grid">
              {sortPets([...data.pets.values()]).map((pet) => (
                <label key={pet.id} className="row small owned-row" title={pet.name}>
                  <span className="pic-frame" style={{ ['--rc' as string]: rarityColor(pet.rarity) }} title={pet.rarity}>
                    <Pic icon={pet.icon} size={26} />
                  </span>
                  <span className="name">{pet.name}</span>
                  <select
                    aria-label={`${pet.name} stars`}
                    value={ownedPets.has(pet.id) ? String(ownedPets.get(pet.id)) : ''}
                    onChange={(e) =>
                      update((p) => {
                        p.owned_pets = p.owned_pets.filter((o) => o.id !== pet.id);
                        if (e.target.value !== '') p.owned_pets.push({ id: pet.id, stars: Number(e.target.value) });
                      })
                    }
                  >
                    <option value="" title="Not owned">-</option>
                    {Array.from({ length: cfg.pets.max_stars + 1 }, (_, k) => (
                      <option key={k} value={k}>
                        {k}★
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </div>
        )}
        <div className="panel profile-skins" data-tour="profile.skins">
          <h2>
            Skins <span className="small muted">{profile.skins.length} owned</span>
          </h2>
          <div className="small muted panel-note">{editingEnemy ? "The enemy's skins and their stars." : 'The skins you own and their stars. A build brings up to 2 of their skills (Build tab, Skins box).'}</div>
          <div className="owned-grid skins-grid">
            {[...data.skins.values()]
              .filter((s) => !s.enemy_only)
              .map((skin) => (
                <label key={skin.id} className="row small owned-row" title={`${skin.name} (${skin.skill ? skinHeroes(skin) || '—' : 'no skill'})${skin.skill ? `\n${skin.skill.name}: ${skinSkillText(skin, ownedSkins.get(skin.id) ?? 0)}` : ''}`}>
                  <span className="skin-pic pic-frame" style={{ ['--rc' as string]: rarityColor(skin.rarity ?? 'legendary') }}>
                    <Pic icon={skin.icon} size={40} />
                  </span>
                  <span className="name">
                    {skin.name} <span className="muted">({skin.skill ? skinHeroes(skin) || '—' : 'no skill'})</span>
                  </span>
                  <select
                    aria-label={`${skin.name} stars`}
                    value={ownedSkins.has(skin.id) ? String(ownedSkins.get(skin.id)) : ''}
                    onChange={(e) =>
                      update((p) => {
                        p.skins = p.skins.filter((o) => o.id !== skin.id);
                        if (e.target.value !== '') p.skins.push({ id: skin.id, stars: Number(e.target.value) });
                        else p.equipped_skins = p.equipped_skins.filter((x) => x !== skin.id);
                      })
                    }
                  >
                    <option value="" title="Not owned">-</option>
                    {Array.from({ length: 6 }, (_, k) => (
                      <option key={k} value={k}>
                        {k}★
                      </option>
                    ))}
                  </select>
                </label>
              ))}
          </div>
        </div>
        <div className="panel profile-auras" data-tour="profile.auras">
          <h2 title="Owned auras add their ownership bonus to every build. The equipped aura's own skill isn't simulated.">Auras</h2>
          <div className="small muted panel-note">Owned auras add their ownership bonus to every build. The equipped aura's own skill (coins in the shop) isn't simulated.</div>
          <div className="aura-grid">
          {[...data.auras.values()].map((a) => {
            const owned = profile.auras.find((x) => x.id === a.id);
            const o = a.ownership;
            const amount = owned && o ? (owned.stars > 0 ? (o.by_stars[owned.stars - 1] ?? o.base) : o.base) : null;
            return (
              <div key={a.id} className="row small" style={{ marginTop: 4 }}>
                <Pic icon={a.icon} />
                <span style={{ flex: 1 }} title={`${a.name} (${a.rarity})${o ? `: ${data.stats.get(o.stat)?.name ?? o.stat}${amount !== null ? ` +${amount}%` : ''}` : ''}`}>
                  {a.name} <span className="muted aura-rarity">({a.rarity})</span>
                  {o && <span className="muted"> · {data.stats.get(o.stat)?.name ?? o.stat} {amount !== null ? `+${amount}%` : ''}</span>}
                </span>
                <select
                  aria-label={`${a.name} stars`}
                  value={owned ? String(owned.stars) : ''}
                  onChange={(e) =>
                    update((p) => {
                      p.auras = p.auras.filter((x) => x.id !== a.id);
                      if (e.target.value !== '') p.auras.push({ id: a.id, stars: Number(e.target.value) });
                      else if (p.aura === a.id) p.aura = null;
                    })
                  }
                >
                  <option value="" title="Not owned">-</option>
                  {Array.from({ length: 8 }, (_, s) => (
                    <option key={s} value={s}>
                      {s}★
                    </option>
                  ))}
                </select>
                <label title="Equipped">
                  <input
                    type="radio"
                    name="equipped-aura"
                    disabled={!owned}
                    checked={profile.aura === a.id}
                    onChange={() => update((p) => void (p.aura = a.id))}
                  />
                  <span className="aura-equipped-text"> equipped</span>
                </label>
              </div>
            );
          })}
          </div>
        </div>
        <div className="panel profile-artifacts" data-tour="profile.artifacts">
          <h2 title="Artifacts you own are always on. Owned relics add their stat to every build.">Artifacts &amp; Relics</h2>
          <div className="small muted panel-note">
            Artifacts you own are always on: each adds its main stat and special ability while its weapon is equipped. Owned relics add their stat to every build. Their Total ATK / HP bonus is already in your HP and ATK.
          </div>
          <h3 className="small" style={{ margin: '6px 0 2px' }}>Artifacts</h3>
          {[...data.gear.values()]
            .filter((g) => g.artifact)
            .map((g) => {
              const stars = artifactStarsOf(profile, g.id);
              return (
                <div key={g.id} className={`row small${stars === null ? ' not-owned' : ''}`} style={{ marginTop: 4 }}>
                  {g.artifact!.icon ? <LockPic locked={stars === null} icon={g.artifact!.icon} size={26} alt={g.artifact!.name} /> : <GearIcon icon={g.icon} />}
                  <span style={{ flex: 1 }} title={[`${g.artifact!.name} (${g.name})${stars === null ? '' : `: ${g.artifact!.main_stat.text} +${artifactMainStat(data.config!, g.artifact!, stars).amount}%`}`, g.artifact!.lore].filter(Boolean).join('\n')}>
                    {g.artifact!.name} <span className="muted">({g.name})</span>
                    {stars !== null && (
                      <span className="muted">
                        {' '}
                        · {g.artifact!.main_stat.text} +{artifactMainStat(data.config!, g.artifact!, stars).amount}%
                      </span>
                    )}
                  </span>
                  <ArtifactStars data={data} profile={profile} update={update} gear={g} compact />
                </div>
              );
            })}
          <h3 className="small" style={{ margin: '8px 0 2px' }}>Relics</h3>
          {[...data.relics.values()].map((r) => {
            const owned = profile.relics.find((x) => x.id === r.id);
            const rc = data.config!.relics;
            const amount = owned ? rc.stat_base_pct + rc.stat_per_star_pct * Math.min(rc.max_stars, owned.stars) : null;
            return (
              <div key={r.id} className={`row small${owned ? '' : ' not-owned'}`} style={{ marginTop: 4 }}>
                <LockPic locked={!owned} icon={r.icon} size={26} alt={r.name} />
                <span style={{ flex: 1 }} title={[`${r.name}: ${data.stats.get(r.stat)?.name ?? r.stat}${amount !== null ? ` +${amount}%` : ''}`, r.lore].filter(Boolean).join('\n')}>
                  {r.name}
                  <span className="muted"> · {data.stats.get(r.stat)?.name ?? r.stat} {amount !== null ? `+${amount}%` : ''}</span>
                </span>
                <select
                  aria-label={`${r.name} stars`}
                  value={owned ? String(owned.stars) : ''}
                  onChange={(e) => {
                    const to = e.target.value;
                    update((p) => {
                      p.relics = p.relics.filter((x) => x.id !== r.id);
                      if (to !== '') p.relics.push({ id: r.id, stars: Number(to) });
                    });
                  }}
                >
                  <option value="">-</option>
                  {Array.from({ length: rc.max_stars + 1 }, (_, s) => (
                    <option key={s} value={s}>
                      {s}★
                    </option>
                  ))}
                </select>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** One choice for owned and stars (Discord suggestion, 2026-12-28); back from "-", its blessings and links come back too. */
function HeroStars({ hero, owned, max, update }: { hero: Hero; owned: OwnedHero | undefined; max: number; update: (fn: (p: Profile) => void) => void }) {
  /** How it was while owned, for a slip onto "-" and back. */
  const before = useRef(owned);
  if (owned) before.current = owned;
  return (
    <select
      value={owned ? owned.stars : ''}
      aria-label={`${hero.name} stars`}
      onChange={(e) => {
        const to = e.target.value;
        update((p) => {
          const h = p.heroes.find((x) => x.id === hero.id);
          if (to === '') p.heroes = p.heroes.filter((x) => x.id !== hero.id);
          else if (h) h.stars = Number(to);
          else p.heroes.push({ id: hero.id, links: [], skin: null, ...structuredClone(before.current), stars: Number(to) });
        });
      }}
    >
      <option value="" title="Not owned">
        -
      </option>
      {Array.from({ length: max + 1 }, (_, s) => (
        <option key={s} value={s}>
          {s}★
        </option>
      ))}
    </select>
  );
}

/** A hero card: portrait, name and stars. The stars are picked right on it, like a pet's (Discord suggestion, 2027-01-02); the rest of the card opens the hero's popup. */
function HeroTile({ hero, owned, max, update, onOpen }: { hero: Hero; owned: OwnedHero | undefined; max: number; update: (fn: (p: Profile) => void) => void; onOpen: () => void }) {
  return (
    <div className={`hero-tile${owned ? '' : ' not-owned'}`} title={owned ? `${hero.name}, ${owned.stars}★` : `${hero.name} (not owned)`} onClick={(e) => !(e.target as Element).closest('select') && onOpen()}>
      <span className={`hero-portrait${hero.icon ? '' : ' placeholder'}`} style={{ borderColor: rarityColor(hero.rarity) }}>
        <Pic icon={hero.icon} src={hero.icon ? undefined : classIcon(hero.class)} size={72} alt="" />
      </span>
      <span className="hero-caption">
        {/* The button is for the keyboard; a click anywhere on the card does the same. */}
        <button type="button" className="hero-name" aria-label={`Open ${hero.name}`}>
          {hero.name}
        </button>
        <HeroStars hero={hero} owned={owned} max={max} update={update} />
      </span>
    </div>
  );
}

/** The hero's popup over the dimmed page: owned, stars, Supply Ability, Dragon's Blessings, skills and skill links. */
function HeroPopup({ hero, owned, data, profile, update, onClose }: { hero: Hero; owned: OwnedHero | undefined; data: GameData; profile: Profile; update: (fn: (p: Profile) => void) => void; onClose: () => void }) {
  const cfg = data.config!;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog panel hero-popup" role="dialog" aria-modal="true" aria-label={hero.name}>
        <div className="row hero-popup-head">
          <span className={`hero-portrait${hero.icon ? '' : ' placeholder'}`} style={{ borderColor: rarityColor(hero.rarity) }}>
            <Pic icon={hero.icon} src={hero.icon ? undefined : classIcon(hero.class)} size={56} alt="" />
          </span>
          <div style={{ flex: 1 }}>
            <h2 style={{ margin: 0 }}>{hero.name}</h2>
            <div className="small muted" style={{ textTransform: 'capitalize' }}>
              {hero.rarity} {hero.class}
            </div>
          </div>
          <button className="icon-button" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>
        <div className="row small" style={{ marginTop: 10 }}>
          <label className="muted">
            Stars{' '}
            <HeroStars hero={hero} owned={owned} max={cfg.heroes.max_stars} update={update} />
          </label>
          {owned && <span className="muted">Supply Ability {cfg.heroes.supply_ability_base[hero.rarity] + cfg.heroes.supply_ability_per_star * owned.stars}</span>}
        </div>
        {owned ? (
          <>
            {/* Two boxes, so what you set (Blessings) is told apart from what the hero has (Skills); skill links are the build's (Discord suggestion, 2026-12-27). */}
            <section className="hero-part">
              <BlessingsEditor hero={hero} owned={owned} profile={profile} data={data} update={update} open />
            </section>
            <section className="hero-part skills">
            <h3>Skills</h3>
            <div className="hero-skills">
              {hero.skills.map((sk) => {
                const sim = hero.skill_effects[sk.id];
                // Only what the simulator leaves out is marked (owner, 2026-12-27).
                const left = !sim || sim.status === 'shop' || sim.status === 'needs_values';
                return (
                  <div key={sk.id} className="hero-skill" title={sim?.notes ?? ''}>
                    <span className="hero-skill-pic">
                      <Pic icon={sk.icon ?? hero.icon} size={44} />
                    </span>
                    <div>
                      <b>{sk.name}</b> {left && <span className="badge muted">Un-Simulated</span>}
                      <div className="small muted panel-note">
                        <IconText text={sk.text} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            </section>
          </>
        ) : (
          <p className="small muted">Not owned. Pick its stars to add {hero.name} and set the Dragon's Blessings.</p>
        )}
      </div>
    </div>
  );
}


/**
 * Max everything (user, 2026-12-13, for testers): builds treat every hero, pet and skin as owned at max stars,
 * so anything can be picked. Your own stars here aren't changed. While it's on, every page shows a warning.
 */
function MaxEverythingToggle() {
  const { maxEverything } = useSettings();
  return (
    <label className={`check-line small max-all-toggle${maxEverything ? ' on' : ''}`} title="For trying things out: builds act as if you own every hero, pet and skin at max stars. Your own stars here stay as they are.">
      <input type="checkbox" checked={maxEverything} onChange={(e) => setSettings({ maxEverything: e.target.checked })} />
      <span>
        <b>Max Everything</b> <span className="muted">(The simulator acts as if you own every hero, pet and skin at max stars)</span>
      </span>
    </label>
  );
}
