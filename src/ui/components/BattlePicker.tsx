/**
 * The battles a score comes from, one chip each: pick any to see its breakdown (owner, 2026-12-30: "show me breakdowns for any
 * build i select in the sim. Let me pick any of the battles you run"). Opens on the first one lost.
 */
import { useMemo, useState } from 'react';
import type { BattleResult } from '../../engine/combat/types';
import type { GameData } from '../../engine/loader';
import { BattleBreakdown } from './BattleBreakdown';

export interface BattleChip {
  /** Absent where there's nothing to win (a target dummy). */
  won?: boolean;
  /** On the chip: how long it took, or the damage. */
  text: string;
}

/** `key` it by what was fought: the battles don't change while it's open. */
export function BattlePicker({ data, battles, run, enemy, all }: { data: GameData; battles: readonly BattleChip[]; run: (i: number) => BattleResult; enemy: string; /** When there were more than the ones to pick from. */ all?: { share: number; of: number } }) {
  const lost = battles.findIndex((b) => b.won === false);
  const [picked, setPicked] = useState(Math.max(0, lost));
  const at = Math.min(picked, battles.length - 1);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const single = useMemo(() => run(at), [at]);
  const names = useMemo(() => ({ status: (id: string) => data.statuses.get(id)?.name ?? id, stat: (id: string) => data.stats.get(id)?.name ?? id }), [data]);
  const wins = battles.filter((b) => b.won).length;
  const goal = battles.some((b) => b.won !== undefined);
  return (
    <>
      <div className="battle-chips-head">
        <b>{all && all.of > battles.length ? `${Math.round(all.share * 100)}% of ${all.of} won` : goal ? `${wins} of ${battles.length} won` : `${battles.length} fights`}</b>
        <span className="small muted">{all && all.of > battles.length ? `Pick one of the first ${battles.length}` : 'Pick a battle'}</span>
      </div>
      <div className="battle-chips" role="listbox" aria-label="Battles">
        {battles.map((b, i) => (
          <button
            key={i}
            role="option"
            aria-selected={i === at}
            className={`battle-chip${b.won === undefined ? '' : b.won ? ' good' : ' bad'}${i === at ? ' shown' : ''}`}
            title={`Battle ${i + 1}${b.won === undefined ? '' : b.won ? ': won' : ': lost'}, ${b.text}`}
            onClick={() => setPicked(i)}
          >
            {b.text}
          </button>
        ))}
      </div>
      <BattleBreakdown key={at} single={single} names={names} data={data} enemyTitle={`⚔ ${enemy}`} />
    </>
  );
}
