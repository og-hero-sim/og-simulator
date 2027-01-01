/** Optimize's settings: what a search starts with, and the Advanced settings that change it. */
import { freshSeed } from '../../engine/rng';
import { NumInput } from './NumInput';

export const START_OPTIONS = {
  seeds: 20,
  iterations: 60,
  shieldWeight: 50,
  temperature: 5,
  allowItemChanges: true,
  /** null = the current build's value (follows the build until set by hand). */
  valueBudget: null as number | null,
  searchSeed: 1,
  keepSkinQuests: true,
  matchStats: false,
  balance: true,
  /** Shake up when stuck: after this many builds without a better best, this many changes at once (kept even if worse). */
  shake: false,
  shakePatience: 15,
  shakeSize: 3,
  /** Several runs: how many in the first stage. */
  searchRuns: 3,
  /** Several runs: one, parallel, series, or one kind then the other from each run's best (user, 2026-10-20). */
  runPlan: 'one' as 'one' | 'parallel' | 'series' | 'parallel-series' | 'series-parallel',
  /** With a combined plan: runs of the second kind from each first run. */
  secondRuns: 3,
  /** Weight the opponents: beating a heavier one counts more. */
  weighted: false,
  weights: {} as Record<string, number>,
  /** With matchStats: opponents get my base stats × this. */
  statMultiple: 1,
};
export type Options = typeof START_OPTIONS;

export function OptimizeAdvanced({ opts, set, arena, shopItems, budget, startValue, runCount }: {
  opts: Options;
  set: <K extends keyof Options>(k: K, v: Options[K]) => void;
  arena: boolean;
  shopItems: boolean;
  /** The most the shop items may cost. */
  budget: number;
  /** What my build's cost now. */
  startValue: number;
  runCount: number;
}) {
  return (
    <details className="small" style={{ marginTop: 8 }}>
      <summary>Advanced settings</summary>
      {arena && <div className="opt-grid small" style={{ marginTop: 6 }}>
        <label htmlFor="opt-weighted" title="Each opponent gets a weight next to it: 3 counts three times as much as 1; 0 leaves it out">Weights</label>
        <label className="check-line">
          <input id="opt-weighted" type="checkbox" checked={opts.weighted} onChange={(e) => set('weighted', e.target.checked)} />
          <span>prioritize beating some builds</span>
        </label>
        <label htmlFor="opt-match" title="1 = a fair test of the builds; 2 = twice my HP, ATK and Block. Off: each build's own stats">Opponents' stats</label>
        <span className="row" title="Every opponent gets my base HP, ATK, Block and Stat Details; its hero, gear, pets, skins and bag stay its own">
          <label className="check-line">
            <input id="opt-match" type="checkbox" checked={opts.matchStats} onChange={(e) => set('matchStats', e.target.checked)} />
            <span>the same as mine ×</span>
          </label>
          <NumInput
            min={0.1}
            step={0.1}
            aria-label="Multiple of my base stats"
            disabled={!opts.matchStats}
            value={opts.statMultiple}
            onChange={(e) => set('statMultiple', Math.max(0.1, Number(e.target.value) || 1))}
            style={{ width: 56 }}
          />
        </span>
      </div>}
      <div className="opt-grid small" style={arena ? undefined : { marginTop: 6 }}>
        <label htmlFor="opt-seeds" title="Battles against each opponent for every build tried (more = steadier scores, slower)">{arena ? 'Seeds per opponent' : 'Battles per build'}</label>
        <NumInput id="opt-seeds" min={1} value={opts.seeds} onChange={(e) => set('seeds', Math.max(1, Number(e.target.value) || 1))} style={{ width: 80 }} />
        <label htmlFor="opt-iter" title="How many changed builds it tries after yours. 0 = just test your build as it is">Builds to try</label>
        <NumInput
          id="opt-iter"
          min={0}
          value={opts.iterations}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (e.target.value !== '' && Number.isFinite(v)) set('iterations', Math.max(0, Math.round(v)));
          }}
          style={{ width: 80 }}
        />
        <label htmlFor="opt-items">Change items too</label>
        <label className="check-line">
          <input id="opt-items" type="checkbox" checked={opts.allowItemChanges} onChange={(e) => set('allowItemChanges', e.target.checked)} />
          <span>{shopItems ? 'replace or add shop items and starting equipment' : 'swap or add starting equipment'}</span>
        </label>
        {shopItems && <label htmlFor="opt-budget">Value up to</label>}
        {shopItems && <span className="row">
          <NumInput
            id="opt-budget"
            min={0}
            disabled={!opts.allowItemChanges}
            value={budget}
            onChange={(e) => set('valueBudget', e.target.value === '' ? null : Math.max(0, Number(e.target.value) || 0))}
            style={{ width: 80 }}
          />
          <span className="muted">coins (your build: {startValue})</span>
          {opts.valueBudget !== null && (
            <button className="small" onClick={() => set('valueBudget', null)} title="Follow the build's value again">
              reset
            </button>
          )}
        </span>}
      </div>
      <div className="form-grid" style={{ gridTemplateColumns: '140px 1fr', marginTop: 6 }}>
        {arena && <label title="Score points for an unused once-per-battle save (Celestial Shield) at the end: + for mine, − for the opponent's">Shield left weight</label>}
        {arena && <NumInput min={0} value={opts.shieldWeight} onChange={(e) => set('shieldWeight', Math.max(0, Number(e.target.value) || 0))} />}
        <label title="Early on, a change may be kept even if the score drops by up to this much (it shrinks to 0); helps escape dead ends">Temperature</label>
        <NumInput min={0} value={opts.temperature} onChange={(e) => set('temperature', Math.max(0, Number(e.target.value) || 0))} />
        <label title="Search seed: a different one tries different changes">Search seed</label>
        <span className="row">
          <NumInput aria-label="Search seed" value={opts.searchSeed} onChange={(e) => set('searchSeed', Number(e.target.value) || 0)} />
          <button className="small" title="A new random search seed" aria-label="New random search seed" onClick={() => set('searchSeed', freshSeed())}>
            🎲
          </button>
        </span>
        <label htmlFor="opt-plan" title="Run the search several times, with the seed above, +1, +2 …, and keep every build in one list">Several runs</label>
        <span className="row small" style={{ flexWrap: 'wrap', gap: 4 }}>
          <select id="opt-plan" aria-label="Several runs" value={opts.runPlan} onChange={(e) => set('runPlan', e.target.value as Options['runPlan'])}>
            <option value="one">no, one run</option>
            <option value="parallel">parallel: every run starts from my build</option>
            <option value="series">series: each run starts from the one before's best</option>
            <option value="parallel-series">parallel, then series from each</option>
            <option value="series-parallel">series, then parallel from each</option>
          </select>
          {opts.runPlan !== 'one' && (
            <>
              <NumInput min={1} aria-label="Runs in the first stage" value={opts.searchRuns} onChange={(e) => set('searchRuns', Math.max(1, Math.round(Number(e.target.value) || 1)))} style={{ width: 52 }} />
              {opts.runPlan.includes('-') ? (opts.runPlan.startsWith('parallel') ? 'parallel, each then' : 'in series, each then') : 'runs'}
              {opts.runPlan.includes('-') && (
                <>
                  <NumInput min={1} aria-label="Runs from each first run" value={opts.secondRuns} onChange={(e) => set('secondRuns', Math.max(1, Math.round(Number(e.target.value) || 1)))} style={{ width: 52 }} />
                  {opts.runPlan.startsWith('parallel') ? 'in series' : 'in parallel'} <span className="muted">= {runCount} runs</span>
                </>
              )}
            </>
          )}
        </span>
        <label title="For long runs: when the best build stops improving, try a bigger jump that may score worse for a while, to escape a dead end and reach a higher best">Shake up when stuck</label>
        <span className="small">
          <label className="check-line">
            <input type="checkbox" checked={opts.shake} onChange={(e) => set('shake', e.target.checked)} />
            <span>
              after{' '}
              <NumInput
                min={2}
                aria-label="Builds without a better best before a shake-up"
                disabled={!opts.shake}
                value={opts.shakePatience}
                onChange={(e) => set('shakePatience', Math.max(2, Math.round(Number(e.target.value) || 2)))}
                style={{ width: 52 }}
              />{' '}
              builds without a better best, make{' '}
              <NumInput
                min={2}
                aria-label="Changes per shake-up"
                disabled={!opts.shake}
                value={opts.shakeSize}
                onChange={(e) => set('shakeSize', Math.max(2, Math.round(Number(e.target.value) || 2)))}
                style={{ width: 44 }}
              />{' '}
              changes at once (kept even if worse; one more each time it's stuck again)
            </span>
          </label>
        </span>
        <label title="Equipped skins whose quest the build meets now (e.g. Dream Eater's 30 Creature value) keep it: builds that would break it aren't tried">Keep skin quests</label>
        <label className="check-line small">
          <input type="checkbox" checked={opts.keepSkinQuests} onChange={(e) => set('keepSkinQuests', e.target.checked)} />
          <span>skip builds that break an equipped skin's quest</span>
        </label>
      </div>
      {arena && <label className="check-line small" style={{ marginTop: 4 }} title="Winning a matchup you already win by more counts less (diminishing returns above 0), so value moves toward the matchups you lose">
        <input type="checkbox" checked={opts.balance} onChange={(e) => set('balance', e.target.checked)} />
        <span>Balance matchups (help the fights I lose before padding the ones I win)</span>
      </label>}
      <div className="small muted" style={{ marginTop: 4 }}>
        Gear is moved but never replaced.
      </div>
    </details>
  );
}
