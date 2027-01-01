/** What a side fights with (hero, stats, gear, pets, skins, blessings), as pictures. */
import type { ReactNode } from 'react';
import { type FightFlags, statApplies } from '../../engine/combat/relevance';
import type { GameData } from '../../engine/loader';
import type { Profile } from '../../engine/model';
import { imageUrl } from '../staticData';
import { rarityColor } from './BagGrid';
import { Chip, ChipGroup, type ChipToggle, StatTile, Stars, Thumb } from './Chips';
import { switchKey } from '../battleSwitches';
import { StatsEditor } from './ProfileEditor';
import { LockPic } from './Pic';
import { assetUrl, classIcon, statusIcon } from '../assets';
import { blessingValue } from '../state/blessingText';
import { artifactMainStat, artifactStarsOf } from '../../engine/artifacts';

/** A hero's portrait (or its class emblem) with name, stars and class. */
function HeroCard({ data, heroId, stars }: { data: GameData; heroId: string; stars: number | null }) {
  const hero = data.heroes.get(heroId);
  if (!hero) return null;
  return (
    <div className={`hero-mini${stars === null ? ' dim' : ''}`}>
      <Thumb src={hero.icon ? assetUrl(hero.icon) : classIcon(hero.class)} size={40} />
      <div>
        <div>
          <b>{hero.name}</b> {stars !== null ? <Stars n={stars} /> : <span className="warn small">not owned</span>}
        </div>
        <div className="small muted">
          <Thumb src={classIcon(hero.class)} size={12} /> {hero.class}
        </div>
      </div>
    </div>
  );
}

/** Editable HP / ATK / Block in the summary: whose profile and where edits go. */
type SummaryStats = { profile: Profile; onChange: (p: Profile) => void };

/** Which chips are switches: `flip` changes one for the fights here, `onPet` turns a pet of the build on or off. */
interface SummarySwitches {
  flipped: ReadonlySet<string>;
  flip: (key: string) => void;
  onPet?: (id: string, on: boolean) => void;
}

/** What a side fights with, as pictures. hideStats: HP / ATK / Block are edited right above it, so they aren't repeated. */
export function SideSummary({ data, profile, heroId, hideStats = false, partnerId = null, flags, stats, switches }: { data: GameData; profile: Profile; heroId: string | null; hideStats?: boolean; partnerId?: string | null; flags?: FightFlags; stats?: SummaryStats; switches?: SummarySwitches }) {
  /** The switch of something that counts unless flipped (`counts` false: only when flipped). */
  const toggleOf = (key: string, name: string, counts = true): ChipToggle | undefined =>
    switches && { on: counts !== switches.flipped.has(key), label: `${name} in the fights here`, note: 'only for the fights here', onChange: () => switches.flip(key) };
  const owned = profile.heroes.find((h) => h.id === heroId);
  const partnerOwned = profile.heroes.find((h) => h.id === partnerId);
  const g = profile.gear;
  const gear = [g.weapon, g.shield, ...g.rings, ...g.gloves].filter((x): x is NonNullable<typeof g.weapon> => !!x);
  const artifact = g.weapon ? data.gear.get(g.weapon.id)?.artifact : undefined;
  const artifactStars = g.weapon ? artifactStarsOf(profile, g.weapon.id) : null;
  const blessings = [owned, partnerOwned].flatMap((h) => (h?.blessings?.equipped ?? []).map((x, i) => ({ ...x, key: switchKey.blessing(h!.id, i) })));
  const skins = profile.equipped_skins ?? [];
  // Only the auras whose stat counts in this battle (no boss DMG in PvP, no PvP DMG against monsters).
  const auras = flags ? profile.auras.filter((a) => statApplies(data.auras.get(a.id)?.ownership?.stat, flags)) : profile.auras;
  return (
    <div className="side-summary-cards" style={{ marginTop: 8 }}>
      <div className="side-heroes">
        {heroId ? <HeroCard data={data} heroId={heroId} stars={owned ? owned.stars : null} /> : <span className="muted">No hero</span>}
        {partnerId && <HeroCard data={data} heroId={partnerId} stars={partnerOwned ? partnerOwned.stars : null} />}
        {stats ? (
          <StatsEditor profile={stats.profile} onChange={stats.onChange} />
        ) : !hideStats && (
          <div className="stat-tiles small-tiles">
            <StatTile icon={statusIcon('HP')} label="HP" value={String(profile.basic_stats.hp)} />
            <StatTile icon={statusIcon('Attack')} label="ATK" value={String(profile.basic_stats.atk)} />
            <StatTile icon={statusIcon('Block')} label="Block" value={String(profile.basic_stats.initial_block)} />
          </div>
        )}
      </div>
      <ChipGroup label="Gear">
        {gear.map((r, i) => {
          const def = data.gear.get(r.id);
          return <Chip key={i} src={def?.icon ? imageUrl(def.icon) : ''} name={def?.name ?? r.id} extra={`+${r.tier ?? 0}`} color={rarityColor(r.rarity)} title={`${def?.name ?? r.id}: ${r.rarity} +${r.tier ?? 0}`} />;
        })}
      </ChipGroup>
      {artifact && (
        <ChipGroup label="Artifact">
          {(() => {
            const key = switchKey.artifact(g.weapon!.id);
            const toggle = toggleOf(key, artifact.name, artifactStars !== null);
            // Not owned but switched on for the fights here: it counts at 0★.
            const counted = artifactStars ?? (toggle?.on ? 0 : null);
            const title = counted === null ? `${artifact.name}: not owned, so it does nothing` : `${artifact.name}: ${artifact.main_stat.text} +${artifactMainStat(data.config!, artifact, counted).amount}%`;
            const extra = counted === null ? '-' : <Stars n={counted} />;
            const pic = <LockPic locked={artifactStars === null} icon={artifact.icon} size={22} alt={artifact.name} />;
            return [
              toggle ? (
                <Chip key="artifact" pic={pic} name={artifact.name} extra={extra} title={title} toggle={toggle} />
              ) : (
                <span key="artifact" className={`chip${counted === null ? ' not-owned' : ''}`} title={title}>
                  {pic}
                  <span className="chip-name">{artifact.name}</span>
                  <span className="chip-extra">{extra}</span>
                </span>
              ),
            ];
          })()}
        </ChipGroup>
      )}
      {(() => {
        // Groups with something in them as chips; the empty ones on one line (no "none" walls).
        const groups: [string, ReactNode[]][] = [
          [
            'Blessings',
            blessings.map((x, i) => (
              <Chip key={i} name={data.blessings.get(x.id)?.name ?? x.id} extra={blessingValue(data, x)} color={rarityColor(x.rarity)} title={`${data.blessings.get(x.id)?.name ?? x.id}: ${blessingValue(data, x)} (${x.rarity})`} toggle={toggleOf(x.key, data.blessings.get(x.id)?.name ?? x.id)} />
            )),
          ],
          [
            'Pets',
            profile.pets.map((pt) => {
              const def = data.pets.get(pt.id);
              return <Chip key={pt.id} src={assetUrl(def?.icon)} name={def?.name ?? pt.id} extra={<Stars n={pt.stars} />} dim={!pt.active} title={pt.active || switches?.onPet ? undefined : 'Not active'} toggle={switches?.onPet && { on: pt.active, label: `${def?.name ?? pt.id} on`, note: 'in your build', onChange: (on) => switches.onPet!(pt.id, on) }} />;
            }),
          ],
          [
            'Skins',
            skins.map((id) => {
              const def = data.skins.get(id);
              const done = (profile.skin_quests_done ?? []).includes(id);
              return <Chip key={id} src={assetUrl(def?.icon)} name={def?.skill?.name ?? def?.name ?? id} extra={<Stars n={profile.skins.find((x) => x.id === id)?.stars ?? 0} />} title={done ? 'Quest done' : undefined} toggle={toggleOf(switchKey.skin(id), def?.name ?? id)} />;
            }),
          ],
          [
            'Auras',
            auras.map((a) => {
              const def = data.auras.get(a.id);
              return <Chip key={a.id} src={assetUrl(def?.icon)} name={def?.name ?? a.id} extra={<Stars n={a.stars} />} toggle={toggleOf(switchKey.aura(a.id), def?.name ?? a.id)} />;
            }),
          ],
        ];
        const empty = groups.filter(([l, c]) => !c.length && !(l === 'Auras' && profile.auras.length)).map(([l]) => l.toLowerCase());
        return (
          <>
            {groups
              .filter(([, c]) => c.length)
              .map(([label, chips]) => (
                <ChipGroup key={label} label={label}>
                  {chips}
                </ChipGroup>
              ))}
            {empty.length > 0 && <div className="small muted empty-groups">No {empty.length > 1 ? `${empty.slice(0, -1).join(', ')} or ${empty.at(-1)}` : empty[0]}</div>}
          </>
        );
      })()}
    </div>
  );
}
