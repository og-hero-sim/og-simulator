/** An arena build to look at (nothing to click): its bag as big as fits, and its gear, pets and links as pictures. */
import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { type ArenaEntry, type Limits, gearIds, linkInfo } from '../../engine/arena/league';
import type { GameData } from '../../engine/loader';
import type { Loadout } from '../../engine/loadout';
import { assetUrl } from '../assets';
import { gearPic, heroPic } from './ArenaSlots';
import { rarityColor } from './BagGrid';
import { BagPreview } from './BagPreview';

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
  /** Written beside the picture, where the picture alone doesn't say what it is. */
  text?: string;
}

export function PicRow({ label, pics, children }: { label: string; pics: Shown[]; children?: ReactNode }) {
  if (!pics.length && !children) return null;
  return (
    <div className="best-row">
      <span className="small muted">{label}</span>
      <span className="best-pics">
        {pics.map((t) => {
          const tile = (
            <span key={t.key} className="slot-tile" title={t.label} style={t.color ? ({ ['--rc' as string]: t.color } as CSSProperties) : undefined}>
              <img src={t.src} alt={t.label} />
              {t.badge && <span className="slot-badge">{t.badge}</span>}
            </span>
          );
          return t.text ? (
            <span key={t.key} className="best-named" title={t.label}>
              {tile}
              <span className="small">{t.text}</span>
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

export function BuildPics({ data, limits, entry }: { data: GameData; limits: Limits; entry: ArenaEntry }) {
  const gear = gearIds(entry.gear).map((id, i): Shown => {
    const g = data.gear.get(id)!;
    const mythic = entry.mythic.includes(id);
    return { key: `${id}${i}`, label: `${g.name}, ${cap(mythic ? 'mythic' : limits.rarity(id))}`, src: gearPic(g), color: rarityColor(mythic ? 'mythic' : limits.rarity(id)) };
  });
  const pets = entry.pets.map((id): Shown => {
    const p = data.pets.get(id)!;
    return { key: id, label: `${p.name} ${limits.pet(id)}★`, src: assetUrl(p.icon), color: rarityColor(p.rarity), badge: `${limits.pet(id)}★` };
  });
  const links = entry.links.map((l): Shown => {
    const { name, hero, stars } = linkInfo(data, l);
    return { key: l, label: `${name}, linked from ${hero?.name} (${stars}★)`, src: hero && heroPic(hero), badge: `${stars}★`, text: name };
  });
  return (
    <>
      <PicRow label="Gear" pics={gear} />
      <PicRow label="Pets" pics={pets} />
      <PicRow label="Links" pics={links} />
    </>
  );
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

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
