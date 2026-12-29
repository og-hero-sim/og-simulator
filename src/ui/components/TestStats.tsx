/**
 * The Stats tab of the Items box (tester, 2026-12-28): the build's stats, which can be typed over to try things out
 * ("the required haste to achieve 1.8s staff"), above what each item does with them. The typed numbers are never
 * saved: they count on every page until they're reverted or the site is opened again.
 */
import type { GameData } from '../../engine/loader';
import type { StatsResult } from '../../engine/stats';
import { formatShown } from '../../engine/numbers';
import { NumInput } from './NumInput';

export type StatTotals = Readonly<Record<string, number>>;

const shown = (n: number) => String(Math.round(n * 100) / 100);

interface Props {
  data: GameData;
  /** The build's own stats, without the typed ones. */
  own: StatTotals;
  tests: StatTotals;
  /** The items' numbers, with the typed stats. */
  stats: StatsResult;
  onChange: (tests: StatTotals) => void;
}

export function TestStats({ data, own, tests, stats, onChange }: Props) {
  // Not HP % and ATK % (the typed-in HP and ATK have them already), nor a stat that does nothing yet.
  const list = [...data.stats.values()].filter((s) => s.group === 'detailed' && s.in_stat_details !== false);
  // The ones this build has come first; typing in one doesn't move it.
  const rows = [...list.filter((s) => own[s.id]), ...list.filter((s) => !own[s.id])];
  const revert = (id: string) => onChange(Object.fromEntries(Object.entries(tests).filter(([k]) => k !== id)));
  const items = [...stats.items.values()].filter((s) => s.damage || s.cooldown);
  return (
    <div className="test-stats">
      <div className="row small test-stats-head">
        <span className="muted">Type over a stat to try it. Your build isn't changed.</span>
        <button className="small" disabled={!Object.keys(tests).length} onClick={() => onChange({})}>
          Revert all
        </button>
      </div>
      <div className="test-stats-list" role="group" aria-label="Stats to try">
        {rows.map((s) => {
          const now = own[s.id] ?? 0;
          const changed = s.id in tests;
          return (
            <label key={s.id} className={`test-stat small${changed ? ' changed' : ''}${now || changed ? '' : ' none'}`} title={changed ? `${s.name}: ${shown(now)} in your build` : s.name}>
              <span className="name">{s.name}</span>
              {changed && (
                <button type="button" className="icon-btn" aria-label={`Revert ${s.name}`} title={`Back to ${shown(now)}`} onClick={() => revert(s.id)}>
                  ↺
                </button>
              )}
              <NumInput
                aria-label={s.name}
                step={1}
                value={tests[s.id] ?? Math.round(now * 100) / 100}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (e.target.value === '' || !Number.isFinite(v)) return;
                  if (shown(v) === shown(now)) revert(s.id);
                  else onChange({ ...tests, [s.id]: v });
                }}
              />
              <span className="unit muted">{s.unit === 'pct' ? '%' : ''}</span>
            </label>
          );
        })}
      </div>
      {items.length > 0 && (
        <div className="test-stats-items">
          <table className="stats" aria-label="Items with these stats">
            <thead>
              <tr>
                <th>Item</th>
                <th>DMG/hit</th>
                <th>CD</th>
                <th>Acc</th>
                <th>Crit</th>
              </tr>
            </thead>
            <tbody>
              {items.map((s) => (
                <tr key={s.instanceId}>
                  <td>{s.name}</td>
                  <td>{s.damage ? formatShown(s.damage.perHit) : '—'}</td>
                  <td>{s.cooldown ? `${s.cooldown.final.toFixed(2)}s` : '—'}</td>
                  <td>{s.accuracy ? `${s.accuracy.total}%` : '—'}</td>
                  <td>{s.critChance ? `${s.critChance.capped}%` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** "2 stats changed for testing [Revert]": wherever the typed stats count but their boxes aren't in view. */
export function TestStatsChip({ tests, onRevert }: { tests: StatTotals; onRevert: () => void }) {
  const n = Object.keys(tests).length;
  if (!n) return null;
  return (
    <span className="test-chip small" role="status" title="Typed in the Stats tab of the Items box, only to try things out. Fights use them; your build and profile don't have them.">
      <b>{n === 1 ? '1 test stat' : `${n} test stats`}</b>
      <button className="small" onClick={onRevert}>
        Revert
      </button>
    </span>
  );
}
