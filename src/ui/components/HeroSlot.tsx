/**
 * The hero as a picture that opens the same box of pictures as the pets, skins, links and gear do (Discord suggestion, 2027-01-02: "Hero
 * panel is the only odd one out"): the heroes by class, then the picked one's stars.
 */
import type { ReactNode } from 'react';
import type { GameData, Hero } from '../../engine/loader';
import { CLASSES, type Profile } from '../../engine/model';
import { heroPic } from '../assets';
import { cap } from '../words';
import { rarityColor } from './BagGrid';
import type { Update } from './setupTypes';
import { PicGroups, type PicOption, SlotHost, StarChips } from './SlotPopout';
import { SlotTiles, useOpenSlot } from './SlotTiles';

/** Every hero as a picture, grouped by class; `more` adds what the place knows about each (stars, a lock). */
export const heroGroups = (data: GameData, more: (h: Hero) => Partial<PicOption> = () => ({})) =>
  CLASSES.map((c) => ({
    name: cap(c),
    options: [...data.heroes.values()].filter((h) => h.class === c).map((h): PicOption => ({ value: h.id, label: h.name, src: heroPic(h), color: rarityColor(h.rarity), ...more(h) })),
  }));

interface Props {
  data: GameData;
  profile: Profile;
  value: string | null;
  onPick: (id: string | null) => void;
  /** Names the slot for a screen reader: "Second hero". */
  label: string;
  /** In place of the name while it's empty. */
  placeholder: string;
  /** Over the name: which of the two heroes it is. */
  caption?: ReactNode;
  /** Under the name: "Not in your Profile". */
  note?: ReactNode;
  /** The second hero can't be of this class, the first one's: greyed, not hidden. */
  noClass?: string;
  /** Opens the Profile page, where heroes are added: the box says so while there are none (user, 2026-12-24). */
  onProfile?: () => void;
  /** Changes the account: the stars are its own, the same on the Profile page and in every build (Discord suggestion, 2026-12-29). */
  update?: Update;
  /** Max Everything is on: the stars stay at the most. */
  maxed?: boolean;
}

export function HeroSlot({ data, profile, value, onPick, label, placeholder, caption, note, noClass, onProfile, update, maxed = false }: Props) {
  const [open, setOpen] = useOpenSlot();
  const hero = value ? data.heroes.get(value) : undefined;
  const starsOf = (id: string) => profile.heroes.find((h) => h.id === id)?.stars;
  const stars = hero && starsOf(hero.id);
  const max = data.config!.heroes.max_stars;
  const setStars = (id: string, to: number) =>
    update?.((p) => {
      const h = p.heroes.find((x) => x.id === id);
      if (h) h.stars = to;
      // Picking stars for a hero that isn't in the Profile adds it.
      else p.heroes.push({ id, stars: to, links: [], skin: null });
    });
  const groups = heroGroups(data, (h) => {
    const has = starsOf(h.id);
    if (has === undefined) return { locked: true, title: `${h.name}: not in your Profile` };
    const taken = noClass === h.class && h.id !== value;
    return { badge: `${has}★`, disabled: taken, title: taken ? `${h.name}: same class as the first hero` : `${h.name} ${has}★` };
  });
  return (
    <SlotHost
      className="hero-slot-host"
      tiles={
        <div className="hero-pick">
          <SlotTiles
            label={label}
            tiles={[
              hero
                ? { key: 'hero', label: `${hero.name} ${stars === undefined ? '(not in your Profile)' : `${stars}★`}`, src: heroPic(hero), color: rarityColor(hero.rarity), dim: stars === undefined, badge: stars === undefined ? '-' : `${stars}★` }
                : { key: 'hero', label: 'No hero', empty: true, glyph: 'skin' },
            ]}
            open={open}
            onOpen={setOpen}
          />
          <div className="hero-pick-text">
            {caption && <span className="small muted hero-pick-caption">{caption}</span>}
            {/* The name opens it too; the picture is the one for the keyboard. */}
            <button type="button" tabIndex={-1} className={hero ? 'hero-pick-name' : 'hero-pick-name muted'} onClick={() => setOpen(open ? null : 'hero')}>
              {hero?.name ?? placeholder}
            </button>
            {note}
          </div>
        </div>
      }
      open={!!open}
      title={`Pick the ${label === 'Second hero' ? 'second hero' : 'hero'}`}
      onClose={() => setOpen(null)}
    >
      {onProfile && profile.heroes.length === 0 ? (
        <div className="hero-none small">
          <span>You haven't saved any heroes yet. Add them in the Profile tab.</span>
          <button type="button" className="small primary" onClick={onProfile}>
            Open Profile
          </button>
        </div>
      ) : (
        <PicGroups label="Heroes" value={value} groups={groups} onPick={onPick} onNone={value ? () => onPick(null) : undefined} noneLabel="No hero" />
      )}
      {hero && update && (
        <div className="popout-details">
          <div className="row small">
            <b>{hero.name}</b>
            {maxed ? <span className="muted">{stars ?? max}★, Max Everything is on</span> : <StarChips label={`${hero.name}'s stars`} max={max} value={stars ?? -1} onPick={(s) => setStars(hero.id, s)} />}
          </div>
        </div>
      )}
    </SlotHost>
  );
}
