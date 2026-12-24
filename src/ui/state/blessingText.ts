/** A blessing's value with its own unit: most are %, but some are seconds (Outlaw Tactics) or a plain number (Parting Rose). */
import type { GameData } from '../../engine/loader';

export function blessingValue(data: Pick<GameData, 'blessings'>, b: { id: string; value: number }): string {
  const unit = data.blessings.get(b.id)?.unit;
  return `${Number(b.value.toFixed(2))}${unit === 'pct' ? '%' : unit === 'seconds' ? 's' : ''}`;
}
