/** An arena build to look at (nothing to click): its bag as big as fits, and its gear, pets and links as pictures. */
import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { type ArenaEntry, type Limits, blessingOf, blessingText, gearIds, linkInfo, soldGear, tallyText } from '../../engine/arena/league';
import { pieceOf } from '../../engine/arena/account';
import type { GameData } from '../../engine/loader';
import type { Loadout } from '../../engine/loadout';
import { assetUrl, dragonGem } from '../assets';
import { gearPic, heroPic } from './ArenaSlots';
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
  /** Under that text, in the picture's colour: a rarity. */
  sub?: string;
}

export function PicRow({ label, pics, children }: { label: string; pics: Shown[]; children?: ReactNode }) {
  if (!pics.length && !children) return null;
  return (
    <div className="best-row">
      <span className="small muted">{label}</span>
      <span className="best-pics">
        {pics.map((t) => {
          const tile = (
            <span key={t.key} className={`slot-tile${t.dim ? ' dim' : ''}`} title={t.label} style={t.color ? ({ ['--rc' as string]: t.color } as CSSProperties) : undefined}>
              <img src={t.src} alt={t.label} />
              {t.badge && <span className={`slot-badge${t.level ? ' gear-level' : ''}`}>{t.badge}</span>}
            </span>
          );
          return t.text ? (
            <span key={t.key} className="best-named" title={t.label}>
              {tile}
              <span className="small">
                {t.text}
                {t.sub && <small style={{ color: t.color }}>{t.sub}</small>}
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

/**
 * `levels`: the weapon's +x is always on its picture, +0 as well (the build ladder: the builds there have different ones).
 * `full`: everything by name, with rarities, the artifact, the PvP auras and what each blessing gives.
 */
export function BuildPics({ data, limits, entry, levels, full }: { data: GameData; limits: Limits; entry: ArenaEntry; levels?: boolean; full?: boolean }) {
  const sold = soldGear(entry);
  const gear = gearIds(entry.gear).map((id, i): Shown => {
    const gone = sold.includes(i);
    const g = data.gear.get(id)!;
    const { rarity, tier } = pieceOf(limits, entry, id, i);
    const level = !!levels && i === 0 && !!entry.gear.weapon;
    return { key: `${id}${i}`, label: `${g.name}, ${cap(rarity)}${tier || level ? ` +${tier}` : ''}${gone ? ': not in the bag, sold' : ''}`, src: gearPic(g), dim: gone, color: rarityColor(rarity), badge: tier || level ? `+${tier}` : undefined, level, ...(full ? { text: g.name, sub: `${cap(rarity)}${gone ? ', sold' : ''}` } : {}) };
  });
  const pets = entry.pets.map((id): Shown => {
    const p = data.pets.get(id)!;
    return { key: id, label: `${p.name} ${limits.pet(id)}★`, src: assetUrl(p.icon), color: rarityColor(p.rarity), badge: `${limits.pet(id)}★`, ...(full ? { text: p.name } : {}) };
  });
  const links = entry.links.map((l): Shown => {
    const { name, hero, stars } = linkInfo(data, l);
    return { key: l, label: `${name}, linked from ${hero?.name} (${stars}★)`, src: hero && heroPic(hero), badge: `${stars}★`, text: name };
  });
  const skins = (entry.skins ?? []).map((id): Shown => {
    const s = data.skins.get(id)!;
    return { key: id, label: `${s.skill?.name} (${s.name}) ${limits.skin(id)}★`, src: assetUrl(s.icon), color: rarityColor(s.rarity ?? 'legendary'), badge: `${limits.skin(id)}★`, ...(full ? { text: s.name } : {}) };
  });
  const weapon = entry.gear.weapon ? data.gear.get(entry.gear.weapon) : undefined;
  const art = weapon?.artifact && !limits.noArtifact && { name: weapon.artifact.name, icon: weapon.artifact.icon, stars: limits.artifact(weapon.id) };
  const more = [...(art ? [art] : []), ...limits.auras.flatMap((a) => (data.auras.get(a.id) ? [{ ...data.auras.get(a.id)!, stars: a.stars }] : []))];
  return (
    <>
      <PicRow label="Gear" pics={gear} />
      <PicRow label={skins.length ? 'Pets, skins' : 'Pets'} pics={[...pets, ...skins]} />
      <PicRow label="Links" pics={links} />
      {full && <PicRow label="Artifact, auras" pics={more.map((x) => ({ key: x.name, label: `${x.name} ${x.stars}★`, src: assetUrl(x.icon), badge: `${x.stars}★`, text: x.name }))} />}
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
        <div className="best-row">
          <span className="small muted">Blessings</span>
          <span className="best-blessings small" title={entry.blessings.map((b) => blessingText(data, limits, b)).join(', ')}>
            <img src={dragonGem(data.heroes.get(entry.hero)!.class)} alt="" />
            {tallyText(entry.blessings.map((b) => `${data.blessings.get(b)?.kind === 'unique' ? '★ ' : ''}${data.blessings.get(b)?.name ?? b}`))}
          </span>
        </div>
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
