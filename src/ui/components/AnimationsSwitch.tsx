/** The switch that plays a fight like in the game once it has run: beside Run battle, and with a puzzle's fights (Discord suggestion, 2027-01-02). */
import { replayIcon } from '../assets';
import { setSettings, useSettings } from '../settings';
import { Chip } from './Chips';

export function AnimationsSwitch() {
  const { battleAnimations } = useSettings();
  return (
    <Chip
      src={replayIcon()}
      name="Animations"
      title="Watch the fight after it has run"
      toggle={{ on: battleAnimations, label: 'Battle animations', onChange: (on) => setSettings({ battleAnimations: on }) }}
    />
  );
}
