/**
 * The battle animations (owner, 2026-12-31): the fight that was run, played like in the game. Both bags with their items
 * charging and acting, the fighters between them with HP, Block and statuses, a timeline to drag, and four
 * running columns with each side's attacks and defence. What shows at a moment comes from state/replay.ts.
 */
import { type CSSProperties, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { BagSnapshot, BattleFrame, BattleResult, Side } from '../../engine/combat/types';
import type { GameData } from '../../engine/loader';
import type { EnemyInput } from '../../engine/combat/setup';
import { formatShown } from '../../engine/numbers';
import { type Pose, assetUrl, classIcon, heroPose, statusIcon } from '../assets';
import { ANIMATION_SPEEDS, setSettings, useSettings } from '../settings';
import { imageUrl } from '../staticData';
import { LANES, type Note, type Pop, type Streak, type Track, beatAt, beatsOf, formsAt, frameAt, momentAt, nextMoment, runAt, stripOf, tracks } from '../state/replay';
import { Sprite, spriteOf } from './BagGrid';
import { StatusIcon, Thumb } from './Chips';

/** How long a number, a jump or a streak stays (seconds on the clock, whatever the speed). */
const LIFE = 0.8;
const fmt = (n: number) => formatShown(n);
const stacks = (n: number) => String(Math.round(n * 10) / 10);

type Def = Parameters<typeof spriteOf>[0] & { name: string; image?: string };
type Battle = BattleResult & { frames: BattleFrame[] };

interface Names {
  name: (id: string) => string;
  pic: (id: string) => string | undefined;
}

export function BattleReplay({ result, data, heroes, enemies }: { result: BattleResult; data: GameData; heroes: string[]; enemies: EnemyInput[] }) {
  const { animationSpeed: speed } = useSettings();
  const battle = result as Battle;
  const { frames, log } = battle;
  const end = frames.at(-1)!.t;
  const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(!calm);
  const box = useRef<HTMLDivElement>(null);
  const clock = useRef(0);
  const go = (t: number) => {
    clock.current = Math.max(0, Math.min(end, t));
    setTime(clock.current);
  };

  // The run's button is below the bags: bring the animation into view when it starts.
  // (In braces: newer browsers return a promise from it, which React would call as the clean-up.)
  useEffect(() => {
    const el = box.current;
    // Taller than a phone: its top first.
    el?.scrollIntoView?.({ block: el.offsetHeight > innerHeight - 140 ? 'start' : 'nearest' });
  }, []);

  useEffect(() => {
    if (!playing) return;
    let id = 0;
    let last: number | null = null;
    const tick = (now: number) => {
      // Another page is open (this one stays mounted): wait there.
      if (last !== null && box.current?.offsetParent !== null) {
        // After a pause of the browser itself (another tab) it goes on where it was.
        go(clock.current + (Math.min(100, now - last) / 1000) * speed);
        if (clock.current >= end) return setPlaying(false);
      }
      last = now;
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, speed, end]);

  const at = frameAt(frames, time);
  const frame = frames[at]!;
  const window = LIFE * speed;
  const forms = useMemo(() => formsAt(log, frame.events), [log, frame.events]);
  const age = (a: number | undefined) => (a === undefined ? 1 : Math.min(1, a / window));

  const enemy = enemies[frame.fight] ?? enemies[0]!;
  const bagOf = (side: Side) => battle.bags.find((b) => b.side === side && (side === 'player' || b.fight === frame.fight));
  const mine = bagOf('player');
  const theirs = bagOf('enemy');
  const names = useMemo<Names>(() => {
    const items = new Map(battle.bags.flatMap((b) => b.items.map((i) => [i.id, i.itemId] as const)));
    const def = (id: string) => {
      const item = forms.get(id) ?? items.get(id);
      return item ? ((data.items.get(item) ?? data.gear.get(item)) as Def | undefined) : undefined;
    };
    // A monster's weapons and tools, in the order the battle numbers them (enemy:1, enemy:tool1).
    const monster = (id: string) => {
      const m = /^enemy\d*:(tool)?(\d+)$/.exec(id);
      if (!m) return undefined;
      const list = m[1] ? ('tools' in enemy ? (enemy.tools as { image?: string }[] | undefined) : undefined) : enemy.attacks;
      return list?.[Number(m[2]) - 1] as { image?: string } | undefined;
    };
    return {
      name: (id) => def(id)?.name ?? battle.items[id]?.name ?? id,
      pic: (id) => {
        const image = def(id)?.image ?? monster(id)?.image;
        return image ? imageUrl(image) : undefined;
      },
    };
  }, [battle, data, forms, enemy]);

  const now = useMemo(() => momentAt(battle, at, window, time, names.name), [battle, at, window, time, names]);

  const cell = useCell(box, mine, theirs);
  const line = useMemo(() => tracks(frames, (s) => data.statuses.get(s)?.behaviour === 'stun'), [frames, data]);
  const jump = (dir: 1 | -1) => {
    setPlaying(false);
    go(frames[nextMoment(frames, at, dir)]!.t);
  };

  const side = (s: Side, bag: BagSnapshot | undefined) => (
    <div className={`rp-side ${s}`} data-side={s}>
      {bag ? (
        <Bag bag={bag} frame={frame} side={s} cell={cell} data={data} names={names} forms={forms} acted={now.acted} age={age} />
      ) : (
        <Weapons frame={frame} side={s} names={names} acted={now.acted} age={age} />
      )}
      <div className="rp-over">
        {now.itemPops
          .filter((p) => frame[s].items.includes(p.item))
          .map((p, _, all) => (
            // '--under': how many newer ones the same item has, so each keeps a line of its own.
            <span key={p.key} className="rp-item-pop" data-at={p.item} style={{ ...placeOf(bag, frame, s, p.item, cell), '--a': age(p.age), '--under': all.filter((q, k) => q.item === p.item && (q.age < p.age || (q.age === p.age && k > all.indexOf(p)))).length } as CSSProperties}>
              +{stacks(p.amount)}
              <StatusIcon data={data} id={p.status} size={14} />
            </span>
          ))}
      </div>
    </div>
  );
  const fighter = (s: Side) => (
    <Fighter
      side={s}
      name={s === 'player' ? 'You' : (battle.fights[frame.fight]?.enemy ?? enemy.name)}
      pics={s === 'player' ? heroes.map((h) => heroPic(data, h)) : enemyPics(data, enemy)}
      frame={frame}
      data={data}
      names={names}
      pops={now.pops[s]}
      attacked={age(now.attacked[s])}
      hurt={age(now.hurt[s])}
      age={age}
    />
  );

  return (
    <div className="replay" ref={box} role="group" aria-label="Battle animation">
      <div className="rp-stage">
        {side('player', mine)}
        <div className="rp-fighters">
          {fighter('player')}
          {fighter('enemy')}
        </div>
        {side('enemy', theirs)}
        <Streaks streaks={now.streaks} age={age} cell={cell} frame={frame} bags={{ player: mine, enemy: theirs }} />
      </div>
      <Timeline line={line} end={end} time={time} frames={frames} onTime={(t) => (setPlaying(false), go(t))} />
      <div className="rp-controls">
        <button className="small" aria-label="Previous moment" title="Back to the last time something happened" onClick={() => jump(-1)} disabled={at === 0}>
          <Sign d="M4 3v10M13 3L6 8l7 5z" />
        </button>
        <button
          className="small primary"
          aria-label={playing ? 'Pause' : 'Play'}
          onClick={() => {
            if (!playing && clock.current >= end) go(0);
            setPlaying(!playing);
          }}
        >
          <Sign d={playing ? 'M4 3h3v10H4zM9 3h3v10H9z' : 'M4 2.5L13 8l-9 5.5z'} />
        </button>
        <button className="small" aria-label="Next moment" title="On to the next time something happens" onClick={() => jump(1)} disabled={at === frames.length - 1}>
          <Sign d="M12 3v10M3 3l7 5-7 5z" />
        </button>
        <b className="rp-time">
          {time.toFixed(2)} <span className="muted">/ {end.toFixed(1)} s</span>
        </b>
        <span className="rp-speeds" role="radiogroup" aria-label="Speed">
          {ANIMATION_SPEEDS.map((v) => (
            <button key={v} role="radio" aria-checked={v === speed} className={`small${v === speed ? ' active' : ''}`} onClick={() => setSettings({ animationSpeed: v })}>
              {v}×
            </button>
          ))}
        </span>
      </div>
      <Lanes battle={battle} time={time} foe={battle.fights[frame.fight]?.enemy ?? enemy.name} data={data} names={names} age={age} />
    </div>
  );
}

const Sign = ({ d }: { d: string }) => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    <path d={d} fill="currentColor" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
  </svg>
);

/** Cells as big as both bags have room for, with the whole animation still fitting the window. */
function useCell(box: React.RefObject<HTMLDivElement | null>, mine: BagSnapshot | undefined, theirs: BagSnapshot | undefined): number {
  const [cell, setCell] = useState(30);
  const across = Math.max(mine?.width ?? 1, theirs?.width ?? 1);
  const down = Math.max(mine?.height ?? 1, theirs?.height ?? 1);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth - 24;
      if (w <= 0) return;
      const stacked = w < 760;
      const wide = stacked ? w / across : (w - Math.max(340, w * 0.3)) / 2 / across;
      setCell(Math.max(16, Math.min(stacked ? 26 : 56, Math.floor(Math.min(wide, stacked ? Infinity : (innerHeight - 225 - lanesHeight()) / down)))));
    };
    measure();
    if (typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      removeEventListener('resize', measure);
    };
  }, [box, across, down]);
  return cell;
}

/** The size of a monster's weapon tiles, and how many are in a row. */
const TILE = 48;
const TILES = 4;

/** Where an item's middle is in its side's box. */
function placeOf(bag: BagSnapshot | undefined, frame: BattleFrame, side: Side, id: string, cell: number): { left: number; top: number } | undefined {
  if (!bag) {
    const i = frame[side].items.indexOf(id);
    return i < 0 ? undefined : { left: (i % TILES) * TILE + TILE / 2, top: Math.floor(i / TILES) * TILE + TILE / 2 };
  }
  const it = bag.items.find((x) => x.id === id);
  if (!it) return undefined;
  const xs = it.cells.map((c) => c.x);
  const ys = it.cells.map((c) => c.y);
  return { left: ((Math.min(...xs) + Math.max(...xs) + 1) / 2) * cell, top: ((Math.min(...ys) + Math.max(...ys) + 1) / 2) * cell };
}

const Cells = memo(function Cells({ bag, cell }: { bag: BagSnapshot; cell: number }) {
  return bag.rows.flatMap((row, y) => [...row].map((c, x) => <div key={`${x},${y}`} className={`pv-cell${c === '1' ? '' : ' off'}`} style={{ left: x * cell, top: y * cell, width: cell, height: cell }} />));
});

function Bag({ bag, frame, side, cell, data, names, forms, acted, age }: { bag: BagSnapshot; frame: BattleFrame; side: Side; cell: number; data: GameData; names: Names; forms: Map<string, string>; acted: Map<string, number>; age: (a: number | undefined) => number }) {
  const s = frame[side];
  const px = (n: number) => n * cell;
  const pics = useMemo(
    () =>
      new Map(
        bag.items.map((it) => {
          const now = forms.get(it.id) ?? it.itemId;
          const def = (data.items.get(now) ?? data.gear.get(now)) as Def | undefined;
          return [it.id, def ? spriteOf(def, it.rotation) : null];
        }),
      ),
    [bag, forms, data],
  );
  return (
    <div className="bag-preview rp-bag" role="img" aria-label={side === 'player' ? 'Your bag' : "The opponent's bag"} style={{ width: px(bag.width), height: px(bag.height) }}>
      <Cells bag={bag} cell={cell} />
      {bag.items.map((it) => {
        const i = s.items.indexOf(it.id);
        if (i < 0) return null;
        const sealed = s.sealed.includes(it.id);
        const a = age(acted.get(it.id));
        const charge = s.charge[i]!;
        const top = Math.min(...it.cells.map((c) => c.y));
        const tall = Math.max(...it.cells.map((c) => c.y)) + 1 - top;
        // Dark until its cooldown is over, from the top down, like in the game.
        const dark = charge < 0 ? 0 : (1 - charge) * tall;
        const mid = placeOf(bag, frame, side, it.id, cell)!;
        const sprite = pics.get(it.id);
        return (
          <div key={it.id} className={`rp-item${a < 1 ? ' acting' : ''}${sealed ? ' sealed' : ''}`} data-item={it.id} title={names.name(it.id)} style={{ transform: a < 1 ? `scale(${1 + 0.22 * (1 - a) ** 2})` : undefined, transformOrigin: `${mid.left}px ${mid.top}px` }}>
            {it.cells.map((c) => (
              <div key={`${c.x},${c.y}`} className="rp-tile" style={{ left: px(c.x), top: px(c.y), width: cell, height: cell, '--glow': `${Math.round(75 * (1 - a))}%` } as CSSProperties} />
            ))}
            {sprite ? <Sprite s={sprite} cells={it.cells} px={px} size={cell} z={2} /> : null}
            {it.cells.map((c) => {
              const h = Math.max(0, Math.min(1, dark - (c.y - top)));
              return h > 0 ? <div key={`d${c.x},${c.y}`} className="rp-dark" style={{ left: px(c.x), top: px(c.y), width: cell, height: h * cell }} /> : null;
            })}
            {sealed && (
              <span className="rp-seal" style={mid}>
                <Thumb src={statusIcon('Seal')} size={Math.min(28, cell)} />
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** A monster has no bag to show: its weapons and tools as tiles. */
function Weapons({ frame, side, names, acted, age }: { frame: BattleFrame; side: Side; names: Names; acted: Map<string, number>; age: (a: number | undefined) => number }) {
  const s = frame[side];
  return (
    <div className="rp-weapons" style={{ width: TILE * Math.min(TILES, Math.max(1, s.items.length)) }}>
      {s.items.map((id, i) => {
        const a = age(acted.get(id));
        const sealed = s.sealed.includes(id);
        return (
          <div key={id} className={`rp-weapon${a < 1 ? ' acting' : ''}`} data-item={id} title={names.name(id)} style={{ width: TILE, height: TILE, transform: a < 1 ? `scale(${1 + 0.22 * (1 - a) ** 2})` : undefined }}>
            <Thumb src={names.pic(id) ?? statusIcon('Attack')} size={36} />
            {s.charge[i]! >= 0 && <span className="rp-dark" style={{ left: 0, top: 0, width: '100%', height: `${100 * (1 - s.charge[i]!)}%` }} />}
            {sealed && (
              <span className="rp-seal" style={{ left: TILE / 2, top: TILE / 2 }}>
                <Thumb src={statusIcon('Seal')} size={24} />
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

type Pics = Record<Pose, string> & { small: boolean };
const heroPic = (data: GameData, id: string): Pics => {
  const hero = data.heroes.get(id);
  const icon = hero?.icon;
  const pose = (p: Pose) => heroPose(icon, p);
  if (pose('idle')) return { idle: pose('idle'), attack: pose('attack'), dead: pose('dead'), small: false };
  const src = icon ? assetUrl(icon) : hero ? classIcon(hero.class) : statusIcon('HP');
  return { idle: src, attack: src, dead: src, small: true };
};
function enemyPics(data: GameData, enemy: EnemyInput): Pics[] {
  const hero = enemy.build?.profile.active_hero;
  if (hero) return [heroPic(data, hero)];
  const def = data.enemies.get(enemy.id ?? '');
  if (def?.poses) return [{ idle: assetUrl(def.poses.idle), attack: assetUrl(def.poses.attack), dead: assetUrl(def.poses.dead), small: false }];
  const src = def?.image ? imageUrl(def.image) : statusIcon('Attack');
  return [{ idle: src, attack: src, dead: src, small: true }];
}

function Fighter({ side, name, pics, frame, data, names, pops, attacked, hurt, age }: { side: Side; name: string; pics: Pics[]; frame: BattleFrame; data: GameData; names: Names; pops: Pop[]; attacked: number; hurt: number; age: (a: number) => number }) {
  const s = frame[side];
  const endless = s.maxHp >= 1e18;
  const pct = (n: number) => `${Math.max(0, Math.min(100, (100 * n) / Math.max(1, s.maxHp)))}%`;
  const dead = s.hp <= 0;
  const pose: Pose = dead ? 'dead' : attacked < 0.6 ? 'attack' : 'idle';
  const stunned = Object.keys(s.statuses).some((id) => data.statuses.get(id)?.behaviour === 'stun');
  // The newest last, so a number keeps its place while the ones above it fade.
  const shown = [...pops].sort((a, b) => b.age - a.age).slice(-4);
  return (
    <div className={`rp-fighter ${side}${dead ? ' dead' : ''}`}>
      <b className="rp-name" title={name}>
        {name}
      </b>
      <div className="rp-body" data-fighter={side}>
        {pics.map((p, i) => (
          <img key={i} src={p[pose]} alt="" draggable={false} className={`${p.small ? 'small' : ''}${stunned && !dead ? ' stunned' : ''}`} style={hurt < 0.15 && !dead ? { filter: 'sepia(1) saturate(4) hue-rotate(-50deg)' } : undefined} />
        ))}
        {stunned && !dead && (
          <span className="rp-stun">
            <Thumb src={statusIcon('Stun')} size={26} />
          </span>
        )}
        {s.berserk > 0 && !dead && <span className="rp-berserk">Berserk {s.berserk}</span>}
        <div className="rp-pops" aria-hidden="true">
          {shown.map((p) => (
            <span key={p.key} className={`rp-pop ${p.kind}${p.crit ? ' crit' : ''}`} style={{ '--a': age(p.age) } as CSSProperties}>
              {p.status ? <StatusIcon data={data} id={p.status} size={16} /> : p.source && names.pic(p.source) ? <Thumb src={names.pic(p.source)} size={16} /> : null}
              {p.kind === 'miss' ? `Miss${p.amount > 1 ? ` ×${p.amount}` : ''}` : `${p.kind === 'heal' || p.kind === 'block' ? '+' : p.kind === 'unblock' ? '−' : ''}${fmt(p.amount)}`}
              {(p.kind === 'block' || p.kind === 'unblock') && <Thumb src={statusIcon('Block')} size={14} />}
            </span>
          ))}
        </div>
      </div>
      <div className="rp-bar block" title={`Block ${fmt(s.block)}`}>
        <span style={{ width: pct(s.block) }} />
        <em>
          <Thumb src={statusIcon('Block')} size={12} /> {fmt(Math.max(0, s.block))}
        </em>
      </div>
      <div className="rp-bar hp" title={`HP ${fmt(s.hp)} of ${endless ? '∞' : fmt(s.maxHp)}`}>
        <span style={{ width: pct(s.hp) }} />
        <em>
          <Thumb src={statusIcon('HP')} size={12} /> {endless ? '∞' : fmt(Math.max(0, s.hp))}
        </em>
      </div>
      <div className="rp-statuses" aria-label={`${name}: statuses`}>
        {Object.entries(s.statuses)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([id, n]) => {
            const def = data.statuses.get(id);
            return (
              <span key={id} className={def?.polarity ?? ''} title={def?.name ?? id}>
                <StatusIcon data={data} id={id} size={16} />
                {def?.stacking === false ? '' : stacks(n)}
              </span>
            );
          })}
      </div>
    </div>
  );
}

/** Lines over the whole stage: who hits whom, which item set off which. */
function Streaks({ streaks, age, cell, frame, bags }: { streaks: Streak[]; age: (a: number) => number; cell: number; frame: BattleFrame; bags: Record<Side, BagSnapshot | undefined> }) {
  const ref = useRef<SVGSVGElement>(null);
  const [at, setAt] = useState<Record<string, { x: number; y: number }>>({});
  // Where the bags and the fighters are: measured when the size changes, not on every frame.
  useLayoutEffect(() => {
    const stage = ref.current?.parentElement;
    if (!stage) return;
    const measure = () => {
      const o = stage.getBoundingClientRect();
      const out: typeof at = {};
      for (const s of ['player', 'enemy'] as const) {
        const bag = stage.querySelector(`[data-side="${s}"]`)?.getBoundingClientRect();
        const body = stage.querySelector(`[data-fighter="${s}"]`)?.getBoundingClientRect();
        if (bag) out[`bag:${s}`] = { x: bag.left - o.left, y: bag.top - o.top };
        if (body) out[`fighter:${s}`] = { x: body.left - o.left + body.width / 2, y: body.top - o.top + body.height * 0.55 };
      }
      setAt(out);
    };
    measure();
    if (typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(measure);
    ro.observe(stage);
    return () => ro.disconnect();
  }, [cell, frame.fight]);
  const item = (id: string) => {
    for (const s of ['player', 'enemy'] as const) {
      const p = placeOf(bags[s], frame, s, id, cell);
      const o = at[`bag:${s}`];
      if (p && o) return { x: o.x + p.left, y: o.y + p.top };
    }
    return undefined;
  };
  return (
    <svg className="rp-streaks" ref={ref} aria-hidden="true">
      {streaks.map((s) => {
        // A pet or a hero skill isn't in the bag: it comes from the fighter.
        const a = item(s.from) ?? at[`fighter:${s.side}`];
        const b = 'item' in s.to ? item(s.to.item) : at[`fighter:${s.to.fighter}`];
        const p = age(s.age);
        if (!a || !b || p >= 1) return null;
        const head = Math.min(1, p * 3 + 0.25);
        const tail = Math.max(0, p * 1.4 - 0.4);
        const on = (k: number) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });
        const [from, to] = [on(tail), on(head)];
        return (
          <g key={s.key} className={`${s.kind} ${s.side}`} opacity={1 - p * p}>
            <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
            <circle cx={to.x} cy={to.y} r={4} />
          </g>
        );
      })}
    </svg>
  );
}

/** Both sides' HP over the whole battle, Stuns as yellow stretches; drag anywhere to go there. */
function Timeline({ line, end, time, frames, onTime }: { line: Track[]; end: number; time: number; frames: BattleFrame[]; onTime: (t: number) => void }) {
  return (
    <div className="rp-timeline">
      <TimelinePicture line={line} end={end} frames={frames} />
      <span className="rp-now" style={{ left: `${(100 * time) / Math.max(end, 0.01)}%` }} />
      <input type="range" aria-label="Time in the battle" min={0} max={end} step={0.02} value={time} aria-valuetext={`${time.toFixed(2)} seconds`} onChange={(e) => onTime(Number(e.target.value))} />
    </div>
  );
}

const TimelinePicture = memo(function TimelinePicture({ line, end, frames }: { line: Track[]; end: number; frames: BattleFrame[] }) {
  const x = (t: number) => (1000 * t) / Math.max(end, 0.01);
  const starts = frames.filter((f, i) => i > 0 && f.fight !== frames[i - 1]!.fight).map((f) => f.t);
  return (
    <>
      <svg viewBox="0 0 1000 40" preserveAspectRatio="none" aria-hidden="true">
        {line.map((l, i) => {
          const base = i ? 40 : 19;
          const path = l.hp.map(([t, p]) => `L${x(t).toFixed(1)} ${(base - (p / 100) * 18).toFixed(1)}`).join('');
          return (
            <g key={l.side} className={l.side}>
              <path d={`M0 ${base}${path}L1000 ${base}z`} />
              {l.stunned.map(([a, b]) => (
                <rect key={a} className="stun" x={x(a)} width={Math.max(1.5, x(b) - x(a))} y={base - 4} height={4} />
              ))}
            </g>
          );
        })}
        {starts.map((t) => (
          <line key={t} x1={x(t)} x2={x(t)} y1={0} y2={40} />
        ))}
      </svg>
      {[...new Set(line.flatMap((l) => l.berserk))].map((t) => (
        <span key={t} className="rp-mark" style={{ left: `${x(t) / 10}%` }}>
          Berserk
        </span>
      ))}
    </>
  );
});

/** Height of the columns: a quarter of the window. */
const lanesHeight = () => Math.round(Math.max(170, Math.min(300, innerHeight * 0.26)));
/** One note, and how far the strip runs in a quiet second. */
const NOTE = { height: 26, width: 104 };
const PER_SECOND = 60;
/** The mark is this far down: what comes is above it, what has happened below. */
const MARK = 0.36;

/** Attack and defence of both sides, running down together like in a rhythm game: each lands on the mark when it happens. */
function Lanes({ battle, time, foe, data, names, age }: { battle: Battle; time: number; foe: string; data: GameData; names: Names; age: (a: number) => number }) {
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
