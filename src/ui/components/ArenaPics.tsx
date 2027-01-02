/** An arena build to look at (nothing to click): its bag as big as fits, and its gear, pets and links as pictures. */
import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { type ArenaEntry, type Limits, blessingOf, blessingText, gearIds, linkInfo, soldGear, tallyText } from '../../engine/arena/league';
import { pieceOf } from '../../engine/arena/account';
import type { GameData, Gear, Hero, Pet, Skin } from '../../engine/loader';
import type { Rarity } from '../../engine/model/common';
import type { Loadout } from '../../engine/loadout';
import { assetUrl, dragonGem, heroPic, skillPic } from '../assets';
import { gearPic } from './ArenaSlots';
import { rarityColor } from './BagGrid';
import { BagPreview } from './BagPreview';
import { Chip } from './Chips';
import { cap } from '../words';

/** The league's builds as faces, six in a row or more: they never take a third row, which the breakdown under them needs. */
export const twoRows = (n: number) => ({ '--per': Math.max(6, Math.ceil(n / 2)) }) as CSSProperties;

/** Green for a sure win, red for a sure loss. */
export const winTone = (x: number) => (x >= 0.6 ? 'good' : x > 0.4 ? 'even' : 'bad');

export interface Shown {
  key: string;
  label: string;
  src?: string;
  color?: string;
  badge?: string;
  /** The badge is the weapon's +x, which small pictures show too. */
  level?: boolean;
  /** Greyed: not in the bag. */
  dim?: boolean;
  /** Written beside the picture, where the picture alone doesn't say what it is. */
  text?: string;
}

/** `onName`: the pictures have no words beside them; pointing at one or tapping it says its name somewhere else. */
export function PicRow({ label, pics, onName, children }: { label: string; pics: Shown[]; onName?: (name: string) => void; children?: ReactNode }) {
  if (!pics.length && !children) return null;
  return (
    <div className="best-row">
      <span className="small muted">{label}</span>
      <span className="best-pics">
        {pics.map((t) => {
          const inside = (
            <>
              <img src={t.src} alt={t.label} />
              {t.badge && <span className={`slot-badge${t.level ? ' gear-level' : ''}`}>{t.badge}</span>}
            </>
          );
          const look = { className: `slot-tile${t.dim ? ' dim' : ''}`, title: t.label, style: t.color ? ({ ['--rc' as string]: t.color } as CSSProperties) : undefined };
          if (onName)
            return (
              <button key={t.key} type="button" {...look} onMouseEnter={() => onName(t.label)} onFocus={() => onName(t.label)} onClick={() => onName(t.label)}>
                {inside}
              </button>
            );
          const tile = (
            <span key={t.key} {...look}>
              {inside}
            </span>
          );
          return t.text ? (
            <span key={t.key} className="best-named" title={t.label}>
              {tile}
              <span className="small">
                {t.text}
              </span>
            </span>
          ) : (
            tile
          );
        })}
      </span>
      {children}
    </div>
  );
}

/** One tile each, for a league's build and for any other build alike. `level`: the weapon's +x shows at +0 too. */
export const heroTile = (h: Hero, stars: number | undefined): Shown => ({ key: h.id, label: `${h.name}${stars === undefined ? '' : ` ${stars}★`}`, src: heroPic(h), color: rarityColor(h.rarity), badge: stars === undefined ? undefined : `${stars}★` });
export function gearTile(g: Gear, { rarity, tier }: { rarity: Rarity; tier: number }, { key, level, sold }: { key: string; level?: boolean; sold?: boolean }): Shown {
  const plus = tier || level ? `+${tier}` : undefined;
  return { key, label: `${g.name}, ${cap(rarity)}${plus ? ` ${plus}` : ''}${sold ? ': not in the bag, sold' : ''}`, src: gearPic(g), dim: sold, color: rarityColor(rarity), badge: plus, level };
}
export const petTile = (p: Pet, stars: number): Shown => ({ key: p.id, label: `${p.name} ${stars}★`, src: assetUrl(p.icon), color: rarityColor(p.rarity), badge: `${stars}★` });
export const skinTile = (s: Skin, stars: number): Shown => ({ key: s.id, label: `${s.skill?.name} (${s.name}) ${stars}★`, src: assetUrl(s.icon), color: rarityColor(s.rarity ?? 'legendary'), badge: `${stars}★` });
export function linkTile(data: GameData, link: string): Shown {
  const { name, hero, stars } = linkInfo(data, link);
  return { key: link, label: `${name}, linked from ${hero?.name} (${stars}★)`, src: hero && skillPic(hero, link), badge: `${stars}★`, text: name };
}

/** The blessings in one line, with the class's gem. */
export function BlessingRow({ heroClass, title, text }: { heroClass: string; title: string; text: string }) {
  return (
    <div className="best-row">
      <span className="small muted">Blessings</span>
      <span className="best-blessings small" title={title}>
        <img src={dragonGem(heroClass)} alt="" />
        {text}
      </span>
    </div>
  );
}

/**
 * `levels`: the weapon's +x is always on its picture, +0 as well (the build ladder: the builds there have different ones).
 * `full`: also the artifact, the PvP auras and what each blessing gives. Pictures only, with one line for the name of the one pointed at or
 * tapped (Discord suggestion, 2027-01-02: "No need for the name of the gear").
 */
export function BuildPics({ data, limits, entry, levels, full }: { data: GameData; limits: Limits; entry: ArenaEntry; levels?: boolean; full?: boolean }) {
  const [named, setNamed] = useState<string | null>(null);
  const names = full ? { onName: setNamed } : {};
  const sold = soldGear(entry);
  const gear = gearIds(entry.gear).map((id, i): Shown => {
    const gone = sold.includes(i);
    const g = data.gear.get(id)!;
    const { rarity, tier } = pieceOf(limits, entry, id, i);
    const level = !!levels && i === 0 && !!entry.gear.weapon;
    return gearTile(g, { rarity, tier }, { key: `${id}${i}`, level, sold: gone });
  });
  const pets = entry.pets.map((id): Shown => {
    return petTile(data.pets.get(id)!, limits.pet(id));
  });
  const links = entry.links.map((l) => linkTile(data, l));
  const skins = (entry.skins ?? []).map((id): Shown => {
    return skinTile(data.skins.get(id)!, limits.skin(id));
  });
  const weapon = entry.gear.weapon ? data.gear.get(entry.gear.weapon) : undefined;
  const art = weapon?.artifact && !limits.noArtifact && { name: weapon.artifact.name, icon: weapon.artifact.icon, stars: limits.artifact(weapon.id) };
  const more = [...(art ? [art] : []), ...limits.auras.flatMap((a) => (data.auras.get(a.id) ? [{ ...data.auras.get(a.id)!, stars: a.stars }] : []))];
  return (
    <>
      <PicRow label="Gear" pics={gear} {...names} />
      <PicRow label={skins.length ? 'Pets, skins' : 'Pets'} pics={[...pets, ...skins]} {...names} />
      <PicRow label="Links" pics={links} {...names} />
      {full && <PicRow label="Artifact, auras" pics={more.map((x) => ({ key: x.name, label: `${x.name} ${x.stars}★`, src: assetUrl(x.icon), badge: `${x.stars}★` }))} {...names} />}
      {full && <p className={`small best-name-line${named ? '' : ' muted'}`}>{named ?? 'Point at a picture or tap it for its name.'}</p>}
      {full && !!entry.blessings?.length && (
        <div className="best-row">
          <span className="small muted">Blessings</span>
          <span className="best-pics">
            {[...new Set(entry.blessings)].map((id) => (
              <Chip key={id} name={blessingText(data, limits, id)} extra={entry.blessings!.filter((x) => x === id).length > 1 ? `×${entry.blessings!.filter((x) => x === id).length}` : undefined} color={rarityColor(blessingOf(data, limits, id)?.rarity ?? 'common')} />
            ))}
          </span>
        </div>
      )}
      {!full && !!entry.blessings?.length && (
        <BlessingRow
          heroClass={data.heroes.get(entry.hero)!.class}
          title={entry.blessings.map((b) => blessingText(data, limits, b)).join(', ')}
          text={tallyText(entry.blessings.map((b) => `${data.blessings.get(b)?.kind === 'unique' ? '★ ' : ''}${data.blessings.get(b)?.name ?? b}`))}
        />
      )}
    </>
  );
}

/** The bag as big as the room between the name and the gear. */
export function Bag({ loadout }: { loadout: Loadout }) {
  const box = useRef<HTMLDivElement>(null);
  const [cell, setCell] = useState(18);
  const { width, height } = loadout.bag;
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const fit = () => el.clientWidth && setCell(Math.max(14, Math.min(64, Math.floor(Math.min(el.clientWidth / width, el.clientHeight / height)))));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [width, height]);
  return (
    <div className="best-bag" ref={box}>
      <BagPreview loadout={loadout} cell={cell} />
    </div>
  );
}
