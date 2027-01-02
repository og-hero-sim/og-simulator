/**
 * Detailed stats (Battle tab, user 2026-10-20): HP / ATK / Block and every calculated stat, then every item in
 * the bag with its final numbers; click an item for its breakdown and synergies.
 */
import { useMemo, useState } from 'react';
import { buildSynergyReport } from '../../engine/effects/synergy';
import type { Loadout } from '../../engine/loadout';
import { aggregateStats } from '../../engine/stats';
import { BuildStats } from './BuildStats';
import { ItemDetail } from './StatsPanel';
import { ItemNumberCells, ItemNumberHeads } from './ItemNumbers';

/** Phones: folded under its side. Both sides open and close together so they can be compared (tester, 2026-10-20). */
export function DetailedStats({ loadout, label, shown, onShown }: { loadout: Loadout; label: string; shown: boolean; onShown: (open: boolean) => void }) {
  return (
    <details
      className="detailed-stats"
      open={shown}
      onToggle={(e) => {
        const now = e.currentTarget.open;
        if (now !== shown) onShown(now);
      }}
    >
      <summary>Detailed stats</summary>
      <StatsBody loadout={loadout} label={label} />
    </details>
  );
}

/** One side's stats and items. */
export function StatsBody({ loadout, label }: { loadout: Loadout; label: string }) {
  return (
    <>
      <AccountStats loadout={loadout} />
      <ItemStats loadout={loadout} label={label} />
    </>
  );
}

export const AccountStats = ({ loadout }: { loadout: Loadout }) => (
  <>
    <h3>Stats</h3>
    <BuildStats data={loadout.data} profile={loadout.profile} update={() => {}} readOnly open />
  </>
);

/** Every item's final numbers; a click on one shows where they come from. */
export function ItemStats({ loadout, label }: { loadout: Loadout; label: string }) {
  const stats = useMemo(() => aggregateStats(loadout), [loadout]);
  const synergy = useMemo(() => buildSynergyReport(loadout), [loadout]);
  const [open, setOpen] = useState<string | null>(null);
  const items = [...stats.items.values()];
  const sel = open ? stats.items.get(open) : undefined;
  return (
    <>
      <h3>Items</h3>
      {items.length === 0 ? (
        <div className="small muted">The bag is empty.</div>
      ) : (
        <div className="x-scroll">
        <table className="stats compact" aria-label={`${label} items`}>
          <thead>
            <tr>
              <ItemNumberHeads />
              <th>Crit DMG</th>
            </tr>
          </thead>
          <tbody>
            {items.map((s) => (
              <tr key={s.instanceId} className={`clickable${s.instanceId === open ? ' sel' : ''}`} onClick={() => setOpen(s.instanceId === open ? null : s.instanceId)} title="Click for its breakdown and synergies">
                <ItemNumberCells s={s} />
                <td>{s.critDamage ? `+${Number(s.critDamage.total.toFixed(1))}%` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      )}
      {sel && (
        <div className="hero-card" style={{ marginTop: 6 }}>
          <b>{sel.name}</b>
          <ItemDetail s={sel} syn={synergy.get(sel.instanceId)} names={(id) => stats.items.get(id)?.name ?? id} />
        </div>
      )}
    </>
  );
}
