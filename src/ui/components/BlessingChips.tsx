/** A hero's blessings in one row of small tiles: the picture, the value, and the rarity as the edge's colour (Discord suggestion, 2027-01-02). */
import type { CSSProperties } from 'react';
import type { GameData, Hero } from '../../engine/loader';
import type { OwnedHero } from './setupTypes';
import { assetUrl, heroPic, skillPic } from '../assets';
import { blessingValue } from '../state/blessingText';
import { rarityColor } from './BagGrid';

export function BlessingChips({ data, hero, equipped, slots }: { data: GameData; hero: Hero; equipped: NonNullable<OwnedHero['blessings']>['equipped']; slots: number }) {
  const chip = (i: number) => {
    const b = equipped[i];
    if (!b) return <span key={i} className="blessing-chip empty">+</span>;
    const def = data.blessings.get(b.id);
    /** The game's own sign for a tag: a white drawing of 8 by 8. */
    const sign = !!def?.icon?.startsWith('07_UI/');
    const picture = def?.icon ? assetUrl(sign ? def.icon : `images/${def.icon}`) : def?.buffs_skill ? skillPic(hero, def.buffs_skill) : heroPic(hero);
    return (
      <span key={i} className="blessing-chip" style={{ ['--rc' as string]: rarityColor(b.rarity) } as CSSProperties} title={`${def?.name ?? b.id} ${blessingValue(data, b)}`}>
        <img className={sign ? 'tag-sign' : undefined} src={picture} alt={def?.name ?? b.id} />
        {blessingValue(data, b)}
      </span>
    );
  };
  // Two halves: one line where they fit, else the second goes under the first (3 and 2, not 4 and 1: Discord suggestion, 2027-01-02).
  const all = Array.from({ length: slots }, (_, i) => i);
  const half = Math.ceil(slots / 2);
  return (
    <span className="blessing-chips">
      {[all.slice(0, half), all.slice(half)].map((part) => (
        <span key={part[0]} className="blessing-half" style={{ ['--n' as string]: part.length } as CSSProperties}>
          {part.map(chip)}
        </span>
      ))}
    </span>
  );
}
