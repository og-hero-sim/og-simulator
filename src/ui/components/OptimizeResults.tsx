/** Optimize's results: the builds tried, what the shown one is good at, and its charts. */
import type { OptimizeSetup } from '../state/optimizeSetup';
import type { Candidate, OptimizeResult } from '../../engine/optimize';
import { fmt, dealtBy, gain, num, pct } from '../state/optimizeText';

export function CandidatesTable({ result, view, sel, onSel }: { result: OptimizeResult; view: OptimizeSetup; sel: number | null; onSel: (id: number) => void }) {
  const dmg = view.goal === 'damage';
  const arena = view.against === 'builds';
  return (
    <div className="panel">
      <h3>Builds tried ({result.candidates.length})</h3>
      <div className="small muted">✓ = kept as the new current build. Click a row to see it.</div>
      <div style={{ maxHeight: 420, overflow: 'auto' }}>
        <table className="stats small">
          <thead>
            <tr>
              <th>#</th>
              {result.candidates.some((c) => c.run) && <th title="Which search seed (run) it came from">Run</th>}
              <th>Change</th>
              {dmg && <th title="Average damage dealt in one battle">Damage</th>}
              <th title={dmg ? 'Damage compared with the starting build' : 'Mean match score: my HP % left minus the enemy\'s'}>{dmg ? 'vs. start' : 'Score'}</th>
              {arena && <th title="What the search maximises: winning a won matchup by more counts less (diminishing returns above 0), so lost matchups weigh more">Balanced</th>}
              {!dmg && <th>Wins</th>}
              {arena && <th title="Matches where my Celestial Shield was still unused">Shield kept</th>}
              {view.shopItems && <th>Value</th>}
              <th />
            </tr>
          </thead>
          <tbody>
            {result.candidates.map((c) => (
              <tr key={c.id} className={`clickable${c.id === sel ? ' sel' : ''}`} onClick={() => onSel(c.id)}>
                <td>{c.id}</td>
                {result.candidates.some((x) => x.run) && <td>{c.run ?? ''}</td>}
                <td>
                  {c.change}
                  {c.reason && <div className="muted">{c.reason}</div>}
                </td>
                {dmg && <td>{fmt(dealtBy(c))}</td>}
                <td>
                  <b style={c.id === result.best.id ? { color: 'var(--good, #16a34a)' } : undefined}>{dmg ? gain(c.meanScore) : num(c.meanScore)}</b>
                </td>
                {arena && <td>{num(c.objective)}</td>}
                {!dmg && <td>{pct(c.winRate)}</td>}
                {arena && <td>{pct(c.opponents.reduce((a, o) => a + o.myShieldLeftRate, 0) / Math.max(1, c.opponents.length))}</td>}
                {view.shopItems && <td>{c.value}</td>}
                <td>{c.accepted ? '✓' : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** What the shown build is good and bad at (the search uses this to pick item swaps). */
export function DiagnosisPanel({ c, start, view }: { c: Candidate; start: Candidate; view: OptimizeSetup }) {
  const dmg = view.goal === 'damage';
  const arena = view.against === 'builds';
  const d = c.diagnosis;
  const list = (xs: { source: string; share: number }[]) => xs.map((x) => `${x.source} ${(x.share * 100).toFixed(0)}%`).join(' · ') || '—';
  return (
    <div className="panel">
      <h3>{dmg ? 'Where the damage comes from' : 'What this build is good and bad at'}</h3>
      <table className="stats small">
        <tbody>
          <tr>
            <td>My damage comes from</td>
            <td>{list(d.strengths)}</td>
          </tr>
          {arena && (
            <tr>
              <td>Worst matchup</td>
              <td>{d.worst ? `${d.worst.opponent} (score ${num(d.worst.score)})` : '—'}</td>
            </tr>
          )}
          {!dmg && (
            <tr>
              <td>What hurts me{arena ? ' there' : ''}</td>
              <td>{d.worst ? list(d.worst.threats) : '—'}</td>
            </tr>
          )}
          {view.shopItems && (
            <tr>
              <td>Items doing the least</td>
              <td>{d.weakItems.map((w) => `${w.name} (${fmt(w.contribution)})`).join(' · ') || '—'}</td>
            </tr>
          )}
          {c.id !== start.id && (
            <tr>
              <td>Starting build</td>
              <td className="muted">
                damage from {list(start.diagnosis.strengths.slice(0, 3))}
                {!dmg && `; hurt by ${start.diagnosis.worst ? list(start.diagnosis.worst.threats.slice(0, 3)) : '—'}`}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {!dmg && <div className="small muted">
        Item swaps aim here: when losing, at a counter to what hurts most in the worst matchup (e.g. buff removal against Spike, Block / damage reduction
        against weapon hits, Cleanse against Burn / Poison); otherwise at more of the main damage source. The item doing the least is swapped out, and the new
        one goes where its dots link with the most items. "Doing the least" counts damage, healing, Block and status / removed stacks (a stack ≈ 0.1x ATK).
      </div>}
    </div>
  );
}

export function Comparison({ start, shown, view }: { start: Candidate; shown: Candidate; view: OptimizeSetup }) {
  const all: [string, (o: Candidate['opponents'][number]) => string, ('arena' | 'win')?][] = [
    ['Match score', (o) => num(o.meanScore), 'win'],
    ['Win rate', (o) => pct(o.winRate), 'win'],
    ['My HP left', (o) => `${num(o.myHpPct)}%`, 'win'],
    ['Opponent HP left', (o) => `${num(o.foeHpPct)}%`, 'win'],
    ['My Celestial Shield unused', (o) => pct(o.myShieldLeftRate), 'arena'],
    ['Opponent shield unused', (o) => pct(o.foeShieldLeftRate), 'arena'],
    ['Fight length', (o) => `${num(o.duration)} s`, 'win'],
    ['My DPS', (o) => fmt(o.dps)],
    ['Damage dealt', (o) => fmt(o.dealt)],
    ['Damage taken', (o) => fmt(o.taken), 'win'],
  ];
  const rows = all.filter(([, , only]) => !only || (only === 'arena' ? view.against === 'builds' : view.goal === 'win'));
  return (
    <div className="panel">
      <h3>{view.against === 'builds' ? 'Against each opponent' : 'Before and after'}</h3>
      <div className="small muted">Means over the seeds: starting build → this build.</div>
      <div style={{ overflowX: 'auto' }}>
        <table className="stats small">
          <thead>
            <tr>
              <th />
              {shown.opponents.map((o) => (
                <th key={o.name}>{o.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, f]) => (
              <tr key={label}>
                <td>{label}</td>
                {shown.opponents.map((o, i) => (
                  <td key={o.name}>
                    <span className="muted">{f(start.opponents[i]!)}</span> → <b>{f(o)}</b>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Histogram of match scores, 10-point bins from −150 to 150 (shield weight can push past ±100); `tight` fits the bins to the scores (damage differs by a few %). */
export function Histogram({ a, b, tight = false }: { a: Candidate; b: Candidate; tight?: boolean }) {
  const scores = (c: Candidate) => c.opponents.flatMap((o) => o.matches.map((m) => m.score));
  const sa = scores(a);
  const sb = scores(b);
  const all = [...sa, ...sb];
  const spread = Math.max(0, ...all) - Math.min(0, ...all);
  const step = tight ? ([1, 2, 5, 10, 20, 50, 100].find((x) => spread / x <= 24) ?? spread / 24) : 10;
  const edge = tight ? step : 100;
  const lo = Math.floor(Math.min(-edge, ...all) / step) * step;
  const hi = Math.ceil(Math.max(edge, ...all) / step) * step;
  const bins = Math.max(1, Math.round((hi - lo) / step));
  const count = (xs: number[]) => {
    const out = new Array(bins).fill(0) as number[];
    for (const x of xs) {
      const k = Math.min(bins - 1, Math.max(0, Math.floor((x - lo) / step)));
      out[k] = (out[k] ?? 0) + 1;
    }
    return out.map((n) => n / Math.max(1, xs.length));
  };
  const ca = count(sa);
  const cb = count(sb);
  const max = Math.max(0.01, ...ca, ...cb);
  const W = 520;
  const H = 150;
  const bw = W / bins;
  const y = (f: number) => H - 18 - (f / max) * (H - 30);
  const x0 = ((0 - lo) / (hi - lo)) * W;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Match score distribution">
      {ca.map((f, i) => (
        <rect key={`a${i}`} x={i * bw + 1} y={y(f)} width={bw - 2} height={H - 18 - y(f)} fill="var(--muted, #888)" opacity={0.35} />
      ))}
      {cb.map((f, i) => (
        <rect key={`b${i}`} x={i * bw + bw * 0.25} y={y(f)} width={bw * 0.5} height={H - 18 - y(f)} fill="var(--accent)" />
      ))}
      <line x1={x0} x2={x0} y1={6} y2={H - 18} stroke="currentColor" strokeDasharray="3 3" opacity={0.5} />
      <text x={2} y={H - 4} fontSize={10} fill="currentColor">
        {lo}
      </text>
      <text x={x0 - 4} y={H - 4} fontSize={10} fill="currentColor">
        0
      </text>
      <text x={W - 24} y={H - 4} fontSize={10} fill="currentColor">
        {hi}
      </text>
      <text x={W - 150} y={14} fontSize={10} fill="currentColor">
        {`mean ${num(a.meanScore)} → ${num(b.meanScore)}`}
      </text>
    </svg>
  );
}

/** Mean score of every build in the order tried; kept builds joined by a line, best ringed. */
export function ScoreTrace({ result, sel, onSel }: { result: OptimizeResult; sel: number; onSel: (id: number) => void }) {
  const cs = result.candidates;
  const ys = cs.map((c) => c.meanScore);
  const lo = Math.min(...ys);
  const hi = Math.max(...ys);
  const W = 520;
  const H = 150;
  const px = (i: number) => 10 + (i / Math.max(1, cs.length - 1)) * (W - 20);
  const py = (v: number) => (hi === lo ? H / 2 : H - 14 - ((v - lo) / (hi - lo)) * (H - 28));
  const kept = cs.filter((c) => c.accepted);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Score of every build tried">
      <polyline points={kept.map((c) => `${px(c.id)},${py(c.meanScore)}`).join(' ')} fill="none" stroke="var(--accent)" strokeWidth={1.5} />
      {cs.map((c) => (
        <circle key={c.id} cx={px(c.id)} cy={py(c.meanScore)} r={c.id === sel ? 5 : 3} fill={c.accepted ? 'var(--accent)' : 'var(--muted, #888)'} style={{ cursor: 'pointer' }} onClick={() => onSel(c.id)}>
          <title>{`#${c.id} ${c.change}: ${num(c.meanScore)}`}</title>
        </circle>
      ))}
      <circle cx={px(result.best.id)} cy={py(result.best.meanScore)} r={8} fill="none" stroke="var(--good, #16a34a)" strokeWidth={2} />
      <text x={4} y={12} fontSize={10} fill="currentColor">
        {num(hi)}
      </text>
      <text x={4} y={H - 2} fontSize={10} fill="currentColor">
        {num(lo)}
      </text>
    </svg>
  );
}
