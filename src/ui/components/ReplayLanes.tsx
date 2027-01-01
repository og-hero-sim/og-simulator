/** The replay's lanes: attack and defence of both sides, running down together. */
import { type CSSProperties, memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { BattleFrame, BattleResult, Side } from '../../engine/combat/types';
import { formatShown } from '../../engine/numbers';
import type { GameData } from '../../engine/loader';
import { statusIcon } from '../assets';
import { LANES, type Note, beatAt, beatsOf, runAt, stripOf } from '../state/replay';
import { StatusIcon, Thumb } from './Chips';

export const fmt = (n: number) => formatShown(n);
export type Battle = BattleResult & { frames: BattleFrame[] };
export interface Names {
  name: (id: string) => string;
  pic: (id: string) => string | undefined;
}

/** Height of the columns: a quarter of the window. */
export const lanesHeight = () => Math.round(Math.max(170, Math.min(300, innerHeight * 0.26)));
/** One note, and how far the strip runs in a quiet second. */
const NOTE = { height: 26, width: 104 };
const PER_SECOND = 60;
/** The mark is this far down: what comes is above it, what has happened below. */
const MARK = 0.36;

/** Attack and defence of both sides, running down together like in a rhythm game: each lands on the mark when it happens. */
export function Lanes({ battle, time, foe, data, names, age }: { battle: Battle; time: number; foe: string; data: GameData; names: Names; age: (a: number) => number }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ height: 200, across: 1 });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => el.clientWidth && setSize({ height: el.clientWidth < 700 ? 280 : lanesHeight(), across: Math.max(1, Math.floor(el.clientWidth / 4 / NOTE.width)) });
    measure();
    if (typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      removeEventListener('resize', measure);
    };
  }, []);
  const { height, across } = size;
  const beats = useMemo(() => {
    const kinds = new Map(battle.bags.flatMap((b) => b.items.map((i) => [i.id, i.itemId] as const)));
    return beatsOf(battle.log, (id) => kinds.get(id) ?? id);
  }, [battle]);
  const heights = useMemo(() => beats.map((b) => Math.max(...b.lanes.map((l) => Math.ceil(l.length / across))) * NOTE.height + 4), [beats, across]);
  const strip = useMemo(() => stripOf(beats, heights, PER_SECOND), [beats, heights]);
  const run = runAt(beats, strip, time, PER_SECOND);
  const now = beatAt(beats, time);
  const mark = Math.round(height * MARK);
  const place = (i: number) => {
    const top = mark - (strip[i]! - run) - heights[i]! / 2;
    // A line too tall for the room above the mark (many items at once on a phone) starts at the top.
    return i === now ? Math.max(top, Math.min(0, height - heights[i]!)) : top;
  };
  // Lines fade in and out at the edges, never cut through; the one on the mark always shows.
  const room = (i: number) => Math.min(place(i), height - place(i) - heights[i]!);
  const shown = beats.map((_, i) => i).filter((i) => i === now ? place(i) + heights[i]! <= height : room(i) > 0);
  const title = (side: Side) => (side === 'player' ? 'You' : foe);
  return (
    <div className="rp-lanes" ref={box}>
      {(['player', 'enemy'] as const).map((s) => (
        <b key={s} className={`rp-lanes-who ${s}`}>
          {title(s)}
        </b>
      ))}
      {LANES.map(({ side, act }, i) => {
        const t = beats[now]?.tally[i];
        return (
          <div key={i} className={`rp-lane-head ${side}`} role="group" aria-label={`${title(side)}: ${act === 'atk' ? 'attack' : 'defence'} so far`}>
            <span className="rp-lane-name">
              <Thumb src={statusIcon(act === 'atk' ? 'Attack' : 'Block')} size={14} /> {act === 'atk' ? 'ATK' : 'DEF'}
            </span>
            {act === 'atk' ? (
              <>
                <span title="Hits">
                  <Verdict hit /> {t?.hits ?? 0}
                </span>
                <span title="Misses">
                  <Verdict /> {t?.misses ?? 0}
                </span>
                <span title="Damage" className="bad">
                  {fmt(t?.damage ?? 0)}
                </span>
              </>
            ) : (
              <>
                <span title="Block gained">
                  <Thumb src={statusIcon('Block')} size={12} /> {fmt(t?.block ?? 0)}
                </span>
                <span title="HP healed">
                  <Thumb src={statusIcon('HP')} size={12} /> {fmt(t?.heal ?? 0)}
                </span>
              </>
            )}
          </div>
        );
      })}
      <div className="rp-strip" style={{ height }}>
        {LANES.map(({ side }, i) => (
          <span key={i} className={`rp-lane ${side}`} style={{ left: `${i * 25}%` }} />
        ))}
        <span className="rp-hitline" style={{ top: mark }} />
        {shown.map((i) => (
          <div key={i} className={`rp-beat${i > now ? ' coming' : ''}`} style={{ height: heights[i], transform: `translateY(${place(i).toFixed(1)}px)`, opacity: Math.min(i > now ? 0.6 : 1, Math.max(i === now ? 0.5 : 0, room(i) / 16)), '--a': i > now ? 1 : age(time - beats[i]!.t) } as CSSProperties}>
            {beats[i]!.lanes.map((notes, lane) => (
              <div key={lane} style={{ gridTemplateColumns: `repeat(${Math.min(across, Math.max(1, notes.length))}, auto)` }}>
                {notes.map((n) => (
                  <LaneNote key={n.key} n={n} data={data} names={names} />
                ))}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

const Verdict = ({ hit }: { hit?: boolean }) => (
  <svg className={`rp-verdict ${hit ? 'hit' : 'miss'}`} viewBox="0 0 16 16" width="12" height="12" role="img" aria-label={hit ? 'Hit' : 'Miss'}>
    <path d={hit ? 'M2.5 8.5l4 4 7-9' : 'M3 3l10 10M13 3L3 13'} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const LaneNote = memo(function LaneNote({ n, data, names }: { n: Note; data: GameData; names: Names }) {
  const status = n.status ? (data.statuses.get(n.status)?.name ?? n.status) : '';
  const who = n.source ? names.name(n.source) : status;
  const times = n.times > 1 ? ` ×${n.times}` : '';
  const what = { hit: `${fmt(n.amount)} DMG`, dot: `${fmt(n.amount)} ${status} DMG`, miss: 'Miss', unblock: `removes ${fmt(n.amount)} Block`, block: `+${fmt(n.amount)} Block`, heal: `+${fmt(n.amount)} HP`, seal: `seals ${n.item ? names.name(n.item) : ''}` }[n.kind];
  const pic = n.source && names.pic(n.source);
  return (
    <span className={`rp-note of-${n.kind}${n.crits ? ' crit' : ''}`} title={`${who}: ${what}${times}${n.crits ? ' (Crit)' : ''}`}>
      {pic ? <Thumb src={pic} size={18} /> : n.status ? <StatusIcon data={data} id={n.status} size={16} /> : <Thumb src={statusIcon('Attack')} size={16} />}
      {(n.kind === 'hit' || n.kind === 'miss') && <Verdict hit={n.kind === 'hit'} />}
      {n.kind === 'unblock' || n.kind === 'block' ? <Thumb src={statusIcon('Block')} size={12} /> : n.kind === 'heal' ? <Thumb src={statusIcon('HP')} size={12} /> : n.kind === 'seal' ? <Thumb src={statusIcon('Seal')} size={14} /> : null}
      {n.kind === 'seal' ? n.item && names.pic(n.item) && <Thumb src={names.pic(n.item)} size={18} /> : n.kind === 'miss' ? null : <b>{`${n.kind === 'unblock' ? '−' : n.kind === 'block' || n.kind === 'heal' ? '+' : ''}${fmt(n.amount)}`}</b>}
      {n.times > 1 && <small>×{n.times}</small>}
    </span>
  );
});
