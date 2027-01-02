/** One item's numbers at the moment the battle animation shows (tester, 2027-01-01), over its fighter's picture so no bag is covered. */
import type { Side } from '../../engine/combat/types';
import { formatShown } from '../../engine/numbers';
import { nextAct } from '../state/replay';
import { Thumb } from './Chips';
import { type Battle, type Names, fmt } from './ReplayLanes';

interface Props {
  battle: Battle;
  /** The frame shown, and the clock (between two frames it runs on). */
  at: number;
  time: number;
  side: Side;
  id: string;
  names: Names;
  onClose: () => void;
}

export function ReplayItem({ battle, at, time, side, id, names, onClose }: Props) {
  const s = battle.frames[at]![side];
  const now = s.numbers[s.items.indexOf(id)];
  const next = nextAct(battle, at, id);
  const seconds = (n: number) => `${n.toFixed(2)} s`;
  const rows: [string, string | null][] = [
    ['Next in', next === null ? null : seconds(Math.max(0, next - time))],
    ['Cooldown', now?.cooldown != null ? seconds(now.cooldown) : null],
    ['Haste', now?.hastePct != null ? `${formatShown(now.hastePct)}%` : null],
    ['DMG/hit', now?.damage ? fmt(now.damage) : null],
    ['Accuracy', now?.accuracy != null ? `${formatShown(now.accuracy)}%` : null],
    ['Crit Rate', now?.critChancePct != null ? `${formatShown(now.critChancePct)}%` : null],
  ];
  const shown = rows.filter((r) => r[1] !== null);
  const pic = names.pic(id);
  return (
    <div className="rp-card" role="group" aria-label={`${names.name(id)} now`}>
      <div className="rp-card-head">
        {pic && <Thumb src={pic} size={18} />}
        <b title={names.name(id)}>{names.name(id)}</b>
        <button className="link" aria-label="Close" onClick={onClose}>
          ✕
        </button>
      </div>
      {shown.length ? (
        <dl>
          {shown.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="small muted">Works all the time.</p>
      )}
    </div>
  );
}
