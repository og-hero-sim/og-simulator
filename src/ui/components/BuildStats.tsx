/** A build's stats: the ones typed in, and the ones calculated. */
import { computeAccountStats } from '../../engine/accountStats';
import type { GameData } from '../../engine/loader';
import type { Profile } from '../../engine/model';
import type { Update } from './setupTypes';
import { AbbrevInput } from './AbbrevInput';

/** HP, ATK and Block as typed in, and every other stat as calculated from gear, blessings and auras. */
export function BuildStats({ data, profile, update, account: mine = false, readOnly = false, open }: { data: GameData; profile: Profile; update: Update; account?: boolean; readOnly?: boolean; open?: boolean }) {
  const account = computeAccountStats(data, profile, profile.active_hero);
  const fmtStat = (n: number) => String(Math.round(n * 100) / 100);
  const stats = [...data.stats.values()];
  const shown = stats.filter((s) => s.group === 'detailed' && s.id !== 'hp_pct' && s.id !== 'atk_pct').filter((s) => (account.detailed[s.id] ?? 0) !== 0);
  return (
    <>
      {mine && <div className="small muted">HP, ATK and Block are your account's (type them on the Battle page), as the game's Stat Details screen shows them: the same in every build.</div>}
      <div className="row small" title="As the game's Stat Details screen shows them">
        {stats
          .filter((s) => s.group === 'basic')
          .map((s) => {
            const key = s.id === 'initial_block' ? 'initial_block' : (s.id as 'hp' | 'atk');
            return (
              <label key={s.id} className="muted">
                {s.name === 'Initial Block' ? 'Block' : s.name}{' '}
                {readOnly ? <b>{String(profile.basic_stats[key])}</b> : <AbbrevInput label={s.name} value={profile.basic_stats[key]} onCommit={(v) => update((p) => void (p.basic_stats[key] = v))} width={70} />}
              </label>
            );
          })}
      </div>
      <details style={{ marginTop: 6 }} open={open}>
        <summary className="small">
          Calculated stats <span className="muted">({shown.length}, from gear, blessings and auras)</span>
        </summary>
        <table className="stats" aria-label="Calculated stats">
          <tbody>
            {shown.map((s) => (
              <tr key={s.id}>
                <td title={s.notes}>{s.name}</td>
                <td>
                  {fmtStat(account.detailed[s.id] ?? 0)}
                  {s.unit === 'pct' ? '%' : ''}
                </td>
                <td className="small muted">
                  {[s.default ? `base ${s.default}` : '', ...account.parts.filter((p) => p.stat === s.id).map((p) => `${p.label} ${p.amount >= 0 ? '+' : ''}${fmtStat(p.amount)}`)].filter(Boolean).join(' · ')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      {account.notes.map((n) => (
        <div key={n} className="issue warning small">
          {n}
        </div>
      ))}
    </>
  );
}
