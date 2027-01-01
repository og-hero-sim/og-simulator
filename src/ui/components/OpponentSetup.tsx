/**
 * What an opponent's build fights with, edited right on the Battle page (its hero and stars, blessings, gear,
 * artifact, pets, skins, skill links and auras) with the Build page's picture slots, so an opponent is changed
 * without turning my own build into it first. Everything belongs to the opponent: my account stays as it is.
 */
import { artifactStarsOf, setArtifactStars } from '../../engine/artifacts';
import { type FightFlags, statApplies } from '../../engine/combat/relevance';
import type { GameData, Hero } from '../../engine/loader';
import type { Loadout } from '../../engine/loadout';
import { CLASSES, type EnemyBuild } from '../../engine/model';
import { assetUrl, classIcon, petCostIcon } from '../assets';
import { editProfile, gearOutside, pickHero, placeAllGear, swapGear } from '../state/opponentEdit';
import { rarityColor } from './BagGrid';
import { BlessingsEditor } from './BlessingsEditor';
import { GearEditor } from './GearEditor';
import { LinksEditor } from './LinksEditor';
import { petPoints, PetsEditor } from './PetsEditor';
import { SkinsEditor } from './SkinsEditor';
import type { Update } from './setupTypes';
import { Thumb } from './Chips';
import { Chips, PicGroups, SlotHost, StarChips } from './SlotPopout';
import { type SlotTile, SlotTiles, useOpenSlot } from './SlotTiles';
import type { ReactNode } from 'react';

const heroPic = (h: Hero) => (h.icon ? assetUrl(h.icon) : classIcon(h.class));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function Group({ label, aside, children }: { label: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <div className="foe-group" role="group" aria-label={`Opponent ${label.toLowerCase()}`}>
      <div className="chip-label">
        {label} {aside}
      </div>
      {children}
    </div>
  );
}

/** Things that are owned or not and only have stars (an artifact, auras): a slot each, opening the stars. */
function StarSlots({ label, items }: { label: string; items: { id: string; name: string; icon?: string; color?: string; stars: number | null; max: number; onStars: (stars: number | null) => void }[] }) {
  const [open, setOpen] = useOpenSlot();
  const it = items.find((x) => x.id === open);
  const NONE = -1;
  return (
    <SlotHost
      tiles={
        <SlotTiles
          label={`${label} slots`}
          tiles={items.map((x): SlotTile => ({ key: x.id, label: `${x.name} ${x.stars === null ? '(not owned)' : `${x.stars}★`}`, src: assetUrl(x.icon), color: x.stars === null ? undefined : x.color, badge: x.stars === null ? '-' : `${x.stars}★`, dim: x.stars === null, locked: x.stars === null }))}
          open={open}
          onOpen={setOpen}
        />
      }
      open={!!it}
      title={it?.name ?? ''}
      onClose={() => setOpen(null)}
    >
      {it && (
        <Chips
          label={`${it.name} stars`}
          className="star-chips"
          options={[{ value: NONE, label: '-', muted: true, title: 'Not owned' }, ...Array.from({ length: it.max + 1 }, (_, s) => ({ value: s, label: `${s}★` }))]}
          value={it.stars ?? NONE}
          onPick={(s) => it.onStars(s === NONE ? null : s)}
        />
      )}
    </SlotHost>
  );
}

/** Its hero: any hero in the game, at any stars. */
function HeroSlot({ data, build, onEdit }: { data: GameData; build: EnemyBuild; onEdit: (fn: (b: EnemyBuild) => EnemyBuild) => void }) {
  const [open, setOpen] = useOpenSlot();
  const { profile } = build;
  const hero = profile.active_hero ? data.heroes.get(profile.active_hero) : undefined;
  const owned = profile.heroes.find((h) => h.id === hero?.id);
  return (
    <SlotHost
      className="foe-hero-host"
      tiles={
        <SlotTiles
          label="Opponent hero slot"
          tiles={[hero ? { key: 'hero', label: `Opponent hero: ${hero.name} ${owned ? `${owned.stars}★` : '(not owned)'}`, src: heroPic(hero), color: rarityColor(hero.rarity), badge: owned ? `${owned.stars}★` : '-' } : { key: 'hero', label: 'Opponent hero: none', empty: true, glyph: 'skin' }]}
          open={open}
          onOpen={setOpen}
        />
      }
      open={!!open}
      title="Opponent's hero"
      onClose={() => setOpen(null)}
    >
      <PicGroups
        label="Heroes"
        value={hero?.id ?? null}
        groups={CLASSES.map((c) => ({
          name: cap(c),
          options: [...data.heroes.values()].filter((h) => h.class === c).map((h) => ({ value: h.id, label: h.name, src: heroPic(h), color: rarityColor(h.rarity) })),
        }))}
        onPick={(id) => onEdit((b) => pickHero(data, b, id))}
      />
      {hero && (
        <div className="popout-details">
          <div className="row small">
            <b>{hero.name}</b>
            <StarChips
              label="Hero stars"
              max={data.config!.heroes.max_stars}
              value={owned?.stars ?? -1}
              onPick={(s) => onEdit((b) => editProfile(pickHero(data, b, hero.id), (p) => void (p.heroes.find((h) => h.id === hero.id)!.stars = s)))}
            />
          </div>
        </div>
      )}
    </SlotHost>
  );
}

export function OpponentSetup({ data, build, loadout, flags, stats, onEdit }: { data: GameData; build: EnemyBuild; loadout: Loadout; flags?: FightFlags; /** Its HP / ATK / Block tiles, beside the hero like on my side. */ stats: ReactNode; onEdit: (fn: (b: EnemyBuild) => EnemyBuild) => void }) {
  const { profile } = build;
  const update: Update = (fn) => onEdit((b) => editProfile(b, fn));
  const hero = profile.active_hero ? data.heroes.get(profile.active_hero) : undefined;
  const owned = profile.heroes.find((h) => h.id === hero?.id);
  const weapon = profile.gear.weapon ? data.gear.get(profile.gear.weapon.id) : undefined;
  const artifact = weapon?.artifact;
  const pets = petPoints(data, profile);
  const outside = gearOutside(data, build);
  const auras = [...data.auras.values()].filter((a) => !flags || statApplies(a.ownership?.stat, flags));
  return (
    <div className="foe-setup">
      <div className="side-heroes">
        <div className="foe-hero">
          <HeroSlot data={data} build={build} onEdit={onEdit} />
          <div>
            <b>{hero?.name ?? 'No hero'}</b>
            {hero && (
              <div className="small muted">
                <Thumb src={classIcon(hero.class)} size={12} /> {hero.class}
              </div>
            )}
          </div>
        </div>
        {stats}
      </div>
      {hero && <BlessingsEditor hero={hero} owned={owned ?? { id: hero.id, stars: 0, links: [], skin: null }} profile={profile} data={data} update={update} popout />}
      <div className="foe-groups">
        <Group label="Gear">
          <GearEditor data={data} profile={profile} update={update} loadout={loadout} stored={(build.storage ?? []).map((s) => s.item)} onSwap={(from, to) => onEdit((b) => swapGear(data, b, from, to))} compact />
        </Group>
        <div className="foe-rest">
          {artifact && weapon && (
            <Group label="Artifact">
              <StarSlots
                label="Artifact"
                items={[{ id: weapon.id, name: artifact.name, icon: artifact.icon, stars: artifactStarsOf(profile, weapon.id), max: data.config!.gear.artifact.max_stars, onStars: (s) => update((p) => void (p.artifacts = setArtifactStars(p.artifacts, weapon.id, s))) }]}
              />
            </Group>
          )}
          <Group
            label="Pets"
            aside={
              <span className={`pet-points${pets.used > pets.max ? ' over' : ''}`} title={`Active pets cost ${pets.used} / ${pets.max} points`}>
                <img src={petCostIcon()} alt="Pet points" />
                {pets.used} / {pets.max}
              </span>
            }
          >
            <PetsEditor data={data} profile={profile} update={update} compact />
          </Group>
          {hero && (
            <Group label="Skins">
              <SkinsEditor data={data} profile={profile} update={update} compact />
            </Group>
          )}
          {hero && (
            <Group label="Skill links">
              <LinksEditor data={data} profile={profile} update={update} compact anyLink />
            </Group>
          )}
          {auras.length > 0 && (
            <Group label="Auras">
              <StarSlots
                label="Aura"
                items={auras.map((a) => ({
                  id: a.id,
                  name: a.name,
                  icon: a.icon,
                  color: rarityColor(a.rarity),
                  stars: profile.auras.find((x) => x.id === a.id)?.stars ?? null,
                  max: a.ownership!.by_stars.length,
                  onStars: (s) => update((p) => void (p.auras = [...p.auras.filter((x) => x.id !== a.id), ...(s === null ? [] : [{ id: a.id, stars: s }])])),
                }))}
              />
            </Group>
          )}
        </div>
      </div>
      {outside.length > 0 && (
        <div className="issue warning small foe-outside">
          Not in its bag, so not fighting: {outside.map((id) => data.gear.get(id)?.name ?? id).join(', ')}.{' '}
          {gearOutside(data, placeAllGear(data, build)).length < outside.length ? (
            <button className="small" onClick={() => onEdit((b) => placeAllGear(data, b))}>
              Place all gear
            </button>
          ) : (
            'Make room for it first.'
          )}
        </div>
      )}
    </div>
  );
}
