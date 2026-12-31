/** Stats panel (SPEC §8): player stats and per-item final stats with where each bonus came from. */
import { IconText } from '../keywordIcons';
import { Panel } from './Panel';
import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { LoadoutIssue } from '../../engine/loadout';
import type { SynergyEntry } from '../../engine/effects/synergy';
import { formatShown } from '../../engine/numbers';
import type { ItemFinalStats, PctStat, StatsResult } from '../../engine/stats';

const sign = (n: number) => `${n >= 0 ? '+' : ''}${Number(n.toFixed(2))}`;

function Parts({ stat }: { stat: PctStat }) {
  if (stat.parts.length === 0) return null;
  return (
    <div className="breakdown">
      {stat.parts.map((c, i) => (
        <div key={i}>
          {sign(c.amount)} {c.label}
        </div>
      ))}
    </div>
  );
}

export function ItemDetail({ s, syn, names }: { s: ItemFinalStats; syn: SynergyEntry | undefined; names: (id: string) => string }) {
  return (
    <div>
      <h3>
        {s.name} <span className="muted small">[{s.instanceId}]</span>
      </h3>
      {s.damage && (
        <>
          <div>
            DMG <b>{formatShown(s.damage.perHit)}</b> per hit{s.damage.hits > 1 ? ` × ${s.damage.hits}` : ''}
          </div>
          <div className="breakdown">
            {s.damage.ratio.ratio !== null ? Number(s.damage.ratio.ratio.toFixed(4)) : '?'}x ATK = {formatShown(s.damage.base)}
            {s.damage.ratio.range && (
              <>
                {' '}
                (observed {s.damage.ratio.range.lo.toFixed(3)}–{s.damage.ratio.range.hi.toFixed(3)}, ±{(s.damage.ratio.uncertainty! * 100).toFixed(2)}%)
              </>
            )}
            <br />× {s.damage.modifier.toFixed(3)} (type {sign(s.damage.typePct.total)}%, all {sign(s.damage.allPct.total)}%)
          </div>
          <Parts stat={s.damage.typePct} />
          <Parts stat={s.damage.allPct} />
        </>
      )}
      {s.cooldown && (
        <>
          <div>
            Cooldown <b>{s.cooldown.final.toFixed(3)}s</b> <span className="muted small">(base {s.cooldown.base}s, haste {sign(s.cooldown.haste.total)}%{s.cooldown.clamped ? ', clamped' : ''})</span>
          </div>
          <Parts stat={s.cooldown.haste} />
        </>
      )}
      {s.accuracy && (
        <>
          <div>
            Accuracy <b>{s.accuracy.total}%</b> <span className="muted small">(before evasion)</span>
          </div>
          <Parts stat={s.accuracy} />
        </>
      )}
      {s.critChance && (
        <>
          <div>
            Crit <b>{s.critChance.capped}%</b>
          </div>
          <Parts stat={s.critChance} />
        </>
      )}
      {s.critDamage && (
        <>
          <div>
            Crit DMG <b>+{s.critDamage.total}%</b>
          </div>
          <Parts stat={s.critDamage} />
        </>
      )}
      {Object.entries(s.effectValues).map(([k, v]) => (
        <div key={k}>
          {k}: <b>{v.value !== null ? formatShown(v.value) : '?'}</b>{' '}
          <span className="muted small">
            ({v.ratio.ratio !== null ? Number(v.ratio.ratio.toFixed(4)) : '?'}x {v.scalesWith.toUpperCase()})
          </span>
        </div>
      ))}
      {syn && (
        <>
          {syn.gives.length > 0 && <h3>Gives</h3>}
          {syn.gives.map((g, i) => (
            <div key={i} className="small">
              <IconText text={g.text} /> → {g.targets.map(names).join(', ') || <span className="muted">nothing</span>}
            </div>
          ))}
          {syn.receives.length > 0 && <h3>Receives</h3>}
          {syn.receives.map((r, i) => (
            <div key={i} className="small">
              <IconText text={r.text} /> ← {r.fromName}
            </div>
          ))}
          {syn.textOnly && (
            <>
              <h3>{syn.partial ? 'Rest of the effect (text only)' : 'Effect (text only, not simulated yet)'}</h3>
              <div className="small" style={{ whiteSpace: 'pre-wrap' }}>
                {syn.textOnly}
              </div>
              {syn.dotTargets.length > 0 && <div className="small muted">Dots touch: {syn.dotTargets.map(names).join(', ')}</div>}
            </>
          )}
        </>
      )}
    </div>
  );
}

interface Props {
  stats: StatsResult;
  synergy: Map<string, SynergyEntry>;
  selected: string | null;
  onSelect: (id: string) => void;
}

export function StatsPanel(p: Props) {
  const { stats } = p;
  return (
    <div className="panel">
      <h2>Stats</h2>
      <div className="small">
        HP <b>{formatShown(stats.player.hp)}</b> · ATK <b>{formatShown(stats.player.atk)}</b> · Initial Block <b>{formatShown(stats.player.initialBlock)}</b>
      </div>
      <ItemStats {...p} />
    </div>
  );
}

/** Each attacking item's final numbers; a click opens its breakdown in the side panel. */
export function ItemStats({ stats, selected, onSelect }: Props) {
  const sel = selected ? stats.items.get(selected) : undefined;
  const dmgItems = [...stats.items.values()].filter((s) => s.damage || s.cooldown);
  return (
    <>
      {stats.issues.map((i, k) => (
        <IssueLine key={k} issue={i} />
      ))}
      {dmgItems.length > 0 && (
        <table className="stats" style={{ marginTop: 8 }}>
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
            {dmgItems.map((s) => (
              <tr key={s.instanceId} className={`clickable${s.instanceId === selected ? ' sel' : ''}`} onClick={() => onSelect(s.instanceId)}>
                <td>{s.name}</td>
                <td>{s.damage ? formatShown(s.damage.perHit) : '—'}</td>
                <td>{s.cooldown ? `${s.cooldown.final.toFixed(2)}s` : '—'}</td>
                <td>{s.accuracy ? `${s.accuracy.total}%` : '—'}</td>
                <td>{s.critChance ? `${s.critChance.capped}%` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="muted small" style={{ marginTop: 8 }}>
        {sel ? `${sel.name} is open in the side panel.` : 'Click an item (here or in the bag) for its breakdown, synergies and value.'}
      </div>
    </>
  );
}

/** A one-click fix shown on a check (user, 2026-12-12: "move it into starting equipment"). */
export interface IssueAction {
  label: string;
  run: () => void;
}

export function IssueLine({ issue, onClick, action, actions, choose = false, onGo }: { issue: LoadoutIssue; onClick?: () => void; /** Takes the player to what the check is about. */ onGo?: () => void; action?: IssueAction | null; /** Several fixes: the player picks one (user, 2026-12-14). */ actions?: IssueAction[]; /** Fix all left this one for the player to pick. */ choose?: boolean }) {
  const all = actions ?? (action ? [action] : []);
  return (
    <div className={`issue ${issue.level}${onClick ? ' clickable' : ''}${choose ? ' choose' : ''}`} onClick={onClick}>
      {onGo && (
        <button
          className="issue-go"
          aria-label="Show me where"
          title="Show me where"
          onClick={(e) => {
            e.stopPropagation();
            onGo();
          }}
        >
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
            <path d="M5 12h13M12.5 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      )}
      {issue.message}
      {all.length > 0 && (
        <span className="issue-fixes">
          {all.length > 1 && <span className="issue-fixes-or small">Fix:</span>}
          {all.map((a) => (
            <button
              key={a.label}
              className="issue-fix small"
              onClick={(e) => {
                e.stopPropagation();
                a.run();
              }}
            >
              {a.label}
            </button>
          ))}
        </span>
      )}
    </div>
  );
}

/** The error and warning counts, like a code editor's problems bar. */
function CheckCounts({ errors, warnings }: { errors: number; warnings: number }) {
  return (
    <span className="check-counts" aria-label={`${errors} error${errors === 1 ? '' : 's'}, ${warnings} warning${warnings === 1 ? '' : 's'}`}>
      <span className={`check-count error${errors ? '' : ' none'}`} title="Errors">
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M5.6 5.6l4.8 4.8M10.4 5.6l-4.8 4.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
        {errors}
      </span>
      <span className={`check-count warn${warnings ? '' : ' none'}`} title="Warnings">
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 1.8l6.6 11.7H1.4z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /><path d="M8 6.2v3.4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /><circle cx="8" cy="11.6" r="0.9" fill="currentColor" /></svg>
        {warnings}
      </span>
    </span>
  );
}

/**
 * The build's checks as a pill beside the build value (user, 2026-12-13: no Checks box): the error and warning
 * counts; a click opens the full list over the page, a click outside or Escape closes it.
 */
export function IssuesPanel({ issues, onSelect, extra, actionsFor, onFixAll, onGo, floatOver }: { /** Takes the player to what a check is about; the list closes. */ onGo?: (issue: LoadoutIssue) => void; /** Wide screens: the list opens as a big box over this element's side (a selector, e.g. the Items box). */ floatOver?: string; issues: LoadoutIssue[]; onSelect: (id: string) => void; /** Shown under the checks (a note about the data). */ extra?: ReactNode; /** One-click fixes for a check (several: the player picks). */ actionsFor?: (issue: LoadoutIssue) => IssueAction[]; /** Applies every check's only fix; returns how many checks still need a pick. */ onFixAll?: () => number }) {
  const errors = issues.filter((i) => i.level === 'error').length;
  const warnings = issues.length - errors;
  const [open, setOpen] = useState(false);
  // After Fix all: the checks with several fixes are marked, waiting for a pick.
  const [choose, setChoose] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  // As wide as there's room for and never past the window's bottom: it scrolls instead (tester, 2026-12-14).
  const [box, setBox] = useState<CSSProperties | null>(null);
  useLayoutEffect(() => {
    if (!open) return setBox(null);
    const place = () => {
      const r = ref.current?.getBoundingClientRect();
      if (!r) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      // Wide screens (user, 2026-12-14): a big box over the Items side, from level with the top of the box the
      // pill is in down as far as it needs, then it scrolls inside.
      const over = floatOver ? document.querySelector(floatOver)?.getBoundingClientRect() : undefined;
      const home = ref.current?.closest('.panel')?.getBoundingClientRect();
      if (over && over.width > 0 && vw >= 1100) {
        const right = Math.min(over.right, vw - 8);
        const width = Math.min(760, right - Math.max(8, r.right + 12));
        const top = Math.max(8, home?.top ?? r.bottom + 6);
        setBox({ position: 'fixed', left: right - width, top, width, maxHeight: vh - top - 12 });
        return;
      }
      const width = Math.min(640, vw - 16);
      const left = Math.max(8, Math.min(r.left, vw - 8 - width)) - r.left;
      setBox({ left, width, maxHeight: Math.max(160, vh - r.bottom - 6 - 10) });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);
  useEffect(() => {
    if (!open) return setChoose(false);
    const down = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', down);
      document.removeEventListener('keydown', key);
    };
  }, [open]);
  const fixes = issues.map((i) => actionsFor?.(i) ?? []);
  const fixable = fixes.some((f) => f.length > 0);
  const left = fixes.filter((f) => f.length > 1).length;
  return (
    <span ref={ref} className="checks-wrap" role="region" aria-label="Checks" data-tour="battle.checks">
      <button className={`checks-pill${errors ? ' has-errors' : warnings ? ' has-warnings' : ''}${open ? ' open' : ''}`} aria-label={`${open ? 'Hide' : 'Show'} Checks`} aria-expanded={open} title="Checks: click to see the list" onClick={() => setOpen((o) => !o)}>
        <CheckCounts errors={errors} warnings={warnings} />
      </button>
      {open && (
        <div className="checks-pop" style={box ?? undefined}>
          <div className="checks-pop-title">
            <span>Checks</span>
            {choose && left > 0 && <span className="small warn-text">Pick a fix for {left === 1 ? 'the one' : `the ${left}`} left</span>}
            {fixable && onFixAll && (
              <button className="small primary checks-fix-all" title="Apply every check's fix; where there's more than one way, you pick" onClick={() => setChoose(onFixAll() > 0)}>
                Fix all
              </button>
            )}
          </div>
          {issues.length === 0 && !extra && <div className="small muted">✓ valid</div>}
          {issues.map((i, k) => (
            <IssueLine key={k} issue={i} actions={fixes[k]} choose={choose && fixes[k]!.length > 1} onGo={onGo && (() => (setOpen(false), onGo(i)))} onClick={i.instanceIds?.[0] ? () => onSelect(i.instanceIds![0]!) : undefined} />
          ))}
          {extra}
        </div>
      )}
    </span>
  );
}
