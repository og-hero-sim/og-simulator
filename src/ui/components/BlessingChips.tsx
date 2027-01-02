/** A hero's blessings in one row of small tiles: the picture, the value, and the rarity as the edge's colour (Discord suggestion, 2027-01-02). */
import type { CSSProperties } from 'react';
import type { GameData, Hero } from '../../engine/loader';
import type { OwnedHero } from './setupTypes';
import { assetUrl, heroPic, skillPic } from '../assets';
import { imageUrl } from '../staticData';
import { blessingValue } from '../state/blessingText';
import { rarityColor } from './BagGrid';

export function BlessingChips({ data, hero, equipped, slots }: { data: GameData; hero: Hero; equipped: NonNullable<OwnedHero['blessings']>['equipped']; slots: number }) {
  return (
    <span className="blessing-chips">
      {Array.from({ length: slots }, (_, i) => {
        const b = equipped[i];
        if (!b) return <span key={i} className="blessing-chip empty">+</span>;
        const def = data.blessings.get(b.id);
        return (
          <span key={i} className="blessing-chip" style={{ ['--rc' as string]: rarityColor(b.rarity) } as CSSProperties} title={`${def?.name ?? b.id} ${blessingValue(data, b)}`}>
            <img src={def?.icon ? (def.icon.startsWith('items/') ? imageUrl(def.icon) : assetUrl(`images/${def.icon}`)) : def?.buffs_skill ? skillPic(hero, def.buffs_skill) : heroPic(hero)} alt={def?.name ?? b.id} />
            {blessingValue(data, b)}
          </span>
        );
      })}
    </span>
  );
}
