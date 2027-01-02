/**
 * The button with what an arena build costs and how achievable it is, and the box it opens: how a good player gets the build, in
 * pictures (Discord suggestion, 2027-01-02: not in a notification, "add more visual", "make it fancy and understandable, explain the
 * routing"). What it shows is worked out in engine/arena/realism.ts and shop-run.ts.
 */
import { type CSSProperties, useState } from 'react';
import { createPortal } from 'react-dom';
import { type Realism, priceText, realismText } from '../../engine/arena/realism';
import { RUNS, type RouteStep } from '../../engine/arena/shop-run';
import type { GameData } from '../../engine/loader';
import { coinIcon } from '../assets';
import { imageUrl } from '../staticData';
import { type Shown, winTone } from './ArenaPics';
import { rarityColor } from './BagGrid';
import { StatTile } from './Chips';
import { Dialog } from './Dialog';

const pct = (x: number) => `${Math.round(100 * x)}%`;
/** An item the trips get less often than this is one to be lucky with. */
const LUCKY = 0.5;
/** The shops are told apart as early, middle and late. */
const PARTS = 3;

/** One button everywhere. `suggested`: what to aim for while there's no score (a bag that isn't allowed), null while it's being worked out. */
export function AchievableButton({ data, r, suggested = null, small }: { data: GameData; r: Realism | null; suggested?: number | null; small?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={`real-button${small ? ' small' : ''}${r ? ` ${winTone(r.realism)}` : ''}`} disabled={!r} title={r ? realismText(data, r) : 'What the items cost, about the most to aim for with this class and Mimic, and how much of it a good player gets'} onClick={() => setOpen(true)}>
        <img src={coinIcon()} alt="Coins" /> {r ? <><span className={r.cost > r.suggested ? 'over' : ''}>{r.cost}</span> / ~{r.suggested}</> : suggested === null ? '…' : `- / ~${suggested}`}
        {r && <span className="real-share">{pct(r.realism)}{!small && <span className="real-word"> achievable</span>}</span>}
      </button>
      {/* On the page itself: the line this button is in lies under the bag's items, and so would a box inside it. */}
      {open && r && createPortal(<AchievableBox data={data} r={r} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

/** The items by when they turn up: early, middle and late shops, and the ones most trips never get. */
export function stagesOf(r: Pick<Realism, 'route' | 'start' | 'rerolls'>): { from: number; to: number; steps: RouteStep[] }[] {
  const given = [...r.start];
  const steps = [...r.route]
    .sort((a, b) => a.shop - b.shop || b.got - a.got)
    .filter((s) => {
      // Starting equipment that's in the build as it is shows at the start.
      const at = s.shop === 0 && s.got > 0 ? given.indexOf(s.id) : -1;
      if (at >= 0) given.splice(at, 1);
      return at < 0;
    });
  const shops = Math.max(PARTS, Math.round(r.rerolls) + 1);
  const end = (k: number) => Math.round((shops * k) / PARTS);
  const often = steps.filter((s) => s.got >= LUCKY);
  return Array.from({ length: PARTS }, (_, k) => ({
    from: end(k) + 1,
    to: end(k + 1),
    steps: often.filter((s) => (k === 0 || s.shop > end(k)) && (k === PARTS - 1 || s.shop <= end(k + 1))),
  })).filter((s) => s.steps.length);
}

function Pics({ pics }: { pics: Shown[] }) {
  return (
    <span className="route-pics">
      {pics.map((p) => (
        <span key={p.key} className="slot-tile" title={p.label} style={{ ['--rc' as string]: p.color } as CSSProperties}>
          <img src={p.src} alt={p.label} />
          {p.badge && <span className="slot-badge">{p.badge}</span>}
        </span>
      ))}
    </span>
  );
}

function AchievableBox({ data, r, onClose }: { data: GameData; r: Realism; onClose: () => void }) {
  const pic = (id: string, key: string, s?: RouteStep): Shown => {
    const i = data.items.get(id)!;
    const often = s && s.got < 0.995 ? pct(s.got) : undefined;
    return { key, label: `${i.name}${s && s.shop > 0 ? `: there after about ${Math.round(s.shop)} shops` : ''}${often ? `, in ${often} of the runs` : ''}`, src: i.image ? imageUrl(i.image) : undefined, color: rarityColor(i.rarity), badge: often };
  };
  const pics = (steps: RouteStep[]) => steps.map((s, i) => pic(s.id, `${s.id} ${i}`, s));
  const stages = stagesOf(r);
  const lucky = r.route.filter((s) => s.got < LUCKY).sort((a, b) => b.got - a.got);
  const merged = [...new Set(r.route.filter((s) => s.made >= 0.5).map((s) => s.id))].filter((id) => data.items.get(id)!.components.length);
  const price = priceText(data, r);
  const tone = winTone(r.realism);
  return (
    <Dialog title="How achievable this build is" className="achievable" cancelLabel="Close" actions={[]} onCancel={onClose}>
      <div className={`achieve-top ${tone}`}>
        <b className="achieve-share">{pct(r.realism)}</b>
        <div>
          <div className="achieve-coins">
            A good player gets <b>{r.max}</b> of <b>{r.cost}</b> <img src={coinIcon()} alt="coins" />
          </div>
          <div className="achieve-bar" role="img" aria-label={`${pct(r.realism)} of the build`}>
            <span style={{ width: pct(r.realism) }} />
          </div>
        </div>
      </div>
      <div className="stat-tiles achieve-tiles">
        <StatTile icon={coinIcon()} label="Cost" value={r.cost} sub={`aim for ~${r.suggested}`} tone={r.cost > r.suggested ? 'bad' : undefined} />
        <StatTile label="Whole build" value={pct(r.done)} sub="of the runs" />
        <StatTile label="Rerolls" value={`~${Math.round(r.rerolls)}`} sub="in a run" />
        <StatTile label="Merging" value={`+${Math.round(r.earned)}`} sub="coins in a run" />
      </div>
      {price && <p className="small muted">The cost: {price}.</p>}
      {r.cost > r.suggested && <p className="small warn">Aim for about {r.suggested} coins or less with this class and {r.earns}.</p>}
      <h3>The way there</h3>
      <ol className="route">
        <li>
          <span className="route-when">
            <b>Start</b> {r.coins} <img src={coinIcon()} alt="coins" />
          </span>
          <Pics pics={r.start.map((id, i) => pic(id, `${id} ${i}`))} />
        </li>
        {stages.map((s) => (
          <li key={s.from}>
            <span className="route-when">
              <b>{s.from === s.to ? `Shop ${s.from}` : `Shops ${s.from}-${s.to}`}</b>
            </span>
            <Pics pics={pics(s.steps)} />
          </li>
        ))}
        {lucky.length > 0 && (
          <li className="lucky">
            <span className="route-when">
              <b>With luck</b>
            </span>
            <Pics pics={pics(lucky)} />
          </li>
        )}
      </ol>
      {merged.length > 0 && (
        <>
          <h3>Usually merged, not bought</h3>
          <div className="route-merges">
            {merged.map((id) => (
              <span key={id} className="route-merge">
                <Pics pics={data.items.get(id)!.components.map((c, i) => pic(c, `${c} ${i}`))} />
                <span aria-label="make">→</span>
                <Pics pics={[pic(id, id)]} />
              </span>
            ))}
          </div>
        </>
      )}
      <h3>{RUNS} simulated runs, best to worst</h3>
      <div className="achieve-runs" role="img" aria-label={`${pct(r.done)} of the runs get the whole build`}>
        {r.shares.map((s, i) => (
          <span key={i} className={winTone(s)} style={{ height: pct(Math.max(0.04, s)) }} />
        ))}
      </div>
      <p className="small muted">The simulator goes shopping for this build {RUNS} times. A lower percentage only means more tries: your score stays the same.</p>
    </Dialog>
  );
}
