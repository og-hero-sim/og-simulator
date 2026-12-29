/**
 * Max everything for an opponent (Discord suggestion, 2026-12-28): its heroes, pets and skins all go to max stars in one
 * click, for the opponent's own profile only. A second click puts the stars back as they were.
 */
import { useRef } from 'react';
import type { GameData } from '../../engine/loader';
import type { Profile } from '../../engine/model';
import { isMaxed, maxedProfile, unmaxProfile } from '../state/maxAll';

export function MaxFoeButton({ data, profile, onChange }: { data: GameData; profile: Profile; onChange: (p: Profile) => void }) {
  /** Its profile before the click; gone once this box closes. */
  const before = useRef<Profile | null>(null);
  const maxed = isMaxed(data, profile);
  const back = maxed ? before.current : null;
  return (
    <button
      className={`small max-foe${maxed ? ' on' : ''}`}
      disabled={maxed && !back}
      title={back ? 'Put its stars back as they were' : maxed ? 'Every hero, pet and skin is at max stars' : "The opponent's heroes, pets and skins all at max stars"}
      onClick={() => {
        if (back) onChange(unmaxProfile(data, back, profile));
        else {
          before.current = profile;
          onChange(maxedProfile(data, profile));
        }
      }}
    >
      {back ? 'Undo max' : maxed ? 'Everything is max' : 'Max Everything'}
    </button>
  );
}
