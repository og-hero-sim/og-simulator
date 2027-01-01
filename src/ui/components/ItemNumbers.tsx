/** The columns that every table of the bag's items has: its name and final numbers. */
import { formatShown } from '../../engine/numbers';
import type { ItemFinalStats } from '../../engine/stats';

export const ItemNumberHeads = () => (
  <>
    <th>Item</th>
    <th>DMG/hit</th>
    <th>CD</th>
    <th>Acc</th>
    <th>Crit</th>
  </>
);

export const ItemNumberCells = ({ s }: { s: ItemFinalStats }) => (
  <>
    <td>{s.name}</td>
    <td>{s.damage ? formatShown(s.damage.perHit) : '—'}</td>
    <td>{s.cooldown ? `${s.cooldown.final.toFixed(2)}s` : '—'}</td>
    <td>{s.accuracy ? `${s.accuracy.total}%` : '—'}</td>
    <td>{s.critChance ? `${s.critChance.capped}%` : '—'}</td>
  </>
);
