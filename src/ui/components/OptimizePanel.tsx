/**
 * Optimize page: improve my build for the game mode it's opened under (state/optimizeSetup.ts): against other
 * players' builds (Arena), against the Battle page's enemy (Chapters, sandbox), or for damage (Raid, target dummy).
 * Runs the engine's local search in time slices, then shows every build tried, the best one, its stats against
 * each opponent and the spread of scores.
 */
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { type LoadoutIssue, type Loadout, buildLoadout, buildValue } from '../../engine/loadout';
import { type KeyAction, moveBy, reachShift } from '../state/layoutOps';
import { resolveEnemies } from '../../engine/combat/montecarlo';
import { MonsterSummary } from './MonsterSummary';
import type { Inline, Section } from '../state/battleKinds';
import { type OptimizeSetup, bagForMode, optimizeSetup } from '../state/optimizeSetup';
import { buildSynergyReport } from '../../engine/effects/synergy';
import type { GameData } from '../../engine/loader';
import type { EnemyBuild, LayoutData, Profile } from '../../engine/model';
import { type OptimizeOptions, type RunPlan, optimizeStaged, type OptimizeProgress, type OptimizeResult, type Opponent, optimize, skinQuestGuard, withMyBaseStats } from '../../engine/optimize';
import { checkSkinQuest } from '../../engine/skinQuests';
import { enginePool } from '../workers/pool';
import { driveOptimizer } from '../workers/drive';
import { aggregateStats } from '../../engine/stats';
import { BagGrid } from './BagGrid';
import { BagPreview } from './BagPreview';
import { BuildPreview } from './BuildPreview';
import { type DragItem, useDragLook } from '../drag';
import { landing, lookOf, turnInBag } from '../state/bagEdit';
import { Dialog } from './Dialog';
import { Panel } from './Panel';
import { StatsPanel } from './StatsPanel';
import { NumInput } from './NumInput';
import { fmt, scoreText } from '../state/optimizeText';
import { OptimizeAdvanced, type Options, START_OPTIONS } from './OptimizeSettings';
import { CandidatesTable, DiagnosisPanel, Comparison, Histogram, ScoreTrace } from './OptimizeResults';

type Placement = LayoutData['placements'][number];

/** The enemy fields a build-based opponent needs; everything real comes from its build. */
const OPPONENT: Inline = {
  id: 'custom_enemy',
  name: 'Opponent',
  hp: '1M',
  atk: 0,
  block: 0,
  damage_reduction: 0,
  attacks: [],
  boss: false,
  starting_statuses: [],
  resistances: {},
  vulnerabilities: {},
  immunities: [],
  traits: [],
  kind: 'player',
};

const CURRENT_ENEMY = '__current_enemy__';
const STORE = 'og-optimize-opponents';

interface Props {
  data: GameData;
  /** My profile with this layout's setup applied (as the Build tab uses it). */
  profile: Profile;
  layout: LayoutData;
  layoutName: string;
  loadout: Loadout;
  layouts: string[];
  layoutAsBuild: (name: string) => Promise<EnemyBuild>;
  onApply: (placements: LayoutData['placements']) => void;
  /** The Build tab's build panel (load / save / new), shared so builds are set up the same way. */
  setup?: ReactNode;
  /** Force a skin's quest on (its skill works whatever the bag holds), as in the Build tab's Skins box. */
  onForceSkin?: (skinId: string, on: boolean) => void;
  /** The sidebar mode this page belongs to: it decides the rules, the opponent and what's better. */
  section?: Section;
  /** Opens the mode's Battle page (to pick the enemy there). */
  onBattlePage?: () => void;
}

/** The simple choice of how long to search (user, 2026-12-12); Advanced settings has the exact numbers. */
const EFFORTS = [
  { id: 'quick', label: 'Quick', seeds: 10, iterations: 25, title: 'Fewer battles: a rough pass' },
  { id: 'normal', label: 'Normal', seeds: 20, iterations: 60, title: 'A good default' },
  { id: 'thorough', label: 'Thorough', seeds: 40, iterations: 200, title: 'Slow, steadier results' },
] as const;

/** One line on what this mode's search is after. */
function aim(m: OptimizeSetup, layoutName: string): ReactNode {
  const build = <b>{layoutName || 'your build'}</b>;
  if (m.kind === 'arena') return <>Plays {build} against the builds you tick and tries changes to its layout, keeping the best.</>;
  if (m.kind === 'raid') return <>Finds the layout and starting equipment that deal the most damage in one raid with {build}.</>;
  if (m.kind === 'dummy') return <>Finds the changes to {build} that deal the most damage before time runs out.</>;
  if (m.problem && !m.pickOnBattlePage) return null;
  return <>Finds changes to {build} that beat the enemy picked on the Battle page with the most HP left.</>;
}

export function OptimizePanel({ data, profile: myProfile, layout, layoutName, loadout, layouts, layoutAsBuild, onApply, setup, onForceSkin, section = 'arena', onBattlePage }: Props) {
  const mode = useMemo(() => optimizeSetup(data, section, layout.battle), [data, section, layout.battle]);
  // No pets in raids (owner, 2026-12-25): the search doesn't keep room for their items either.
  const profile = useMemo(() => (mode.pets ? myProfile : { ...myProfile, pets: [] }), [mode.pets, myProfile]);
  const arena = mode.against === 'builds';
  const forDamage = mode.goal === 'damage';
  const bag = useMemo(() => bagForMode(data, mode, layout.placements), [data, mode, layout.placements]);
  /** My bag as this mode's search starts from it. */
  const bagLoadout = useMemo(() => (profile !== myProfile || bag.left.length ? buildLoadout(data, profile, { ...layout, placements: bag.placements }) : loadout), [bag, data, profile, myProfile, layout, loadout]);
  const startValue = useMemo(() => buildValue(loadout).total, [loadout]);
  const inline = layout.battle && typeof layout.battle.enemy === 'object' ? layout.battle.enemy : null;
  const [picked, setPicked] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(STORE) ?? '[]') as string[];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(STORE, JSON.stringify(picked));
    } catch {
      /* per-viewer convenience only */
    }
  }, [picked]);
  const [opts, setOpts] = useState<Options>(START_OPTIONS);
  const budget = opts.valueBudget ?? startValue;
  /** The runs to make (null = one). */
  const plan: RunPlan | null =
    opts.runPlan === 'one'
      ? null
      : { first: opts.runPlan.startsWith('series') ? 'series' : 'parallel', a: Math.max(1, opts.searchRuns), b: opts.runPlan.includes('-') ? Math.max(1, opts.secondRuns) : 0 };
  const runCount = opts.iterations === 0 || !plan ? 1 : plan.a + plan.a * plan.b;
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<OptimizeProgress | null>(null);
  const [result, setResult] = useState<OptimizeResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const [statSel, setStatSel] = useState<string | null>(null);
  const stop = useRef(false);
  const lastRun = useRef<{ opponents: Opponent[]; o: OptimizeOptions; base: LayoutData } | null>(null);
  /** The mode the last run was for: its results only show there (one run is kept at a time). */
  const [ranFor, setRanFor] = useState<OptimizeSetup | null>(null);
  const here = ranFor?.kind === mode.kind;
  const [edit, setEdit] = useState<Placement[] | null>(null);
  const [picked1, setPicked1] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  /** The shown build was taken into the Build tab (Use this build) since the run or my last edit. */
  const [kept, setKept] = useState(false);
  const [confirmRun, setConfirmRun] = useState(false);
  // A different build shown: drop unsaved edits to the previous one.
  useEffect(() => {
    setEdit(null);
    setPicked1(null);
  }, [sel]);
  const started = useRef(0);

  const set = <K extends keyof Options>(k: K, v: Options[K]) => setOpts((o) => ({ ...o, [k]: v }));

  // The opponent's build (Battle tab), with any edits made there (stats, bag, hero …). A saved layout of the
  // same name uses this edited build instead of the file, so changes made in the Build tab count here.
  const edited = inline?.build ? (inline.build.source_layout ?? inline.name) : null;
  const editedIsSaved = !!edited && layouts.includes(edited);
  const getBuild = async (name: string): Promise<EnemyBuild | undefined> =>
    name === CURRENT_ENEMY || (editedIsSaved && name === edited) ? inline?.build : await layoutAsBuild(name);
  const labelOf = (name: string) => (name === CURRENT_ENEMY ? `${inline?.name ?? 'Enemy'} (Battle tab's opponent)` : name);

  // Stats of me and of every opponent (as calculated, before the PvP HP / Block multiplier).
  const statLine = (lo: Loadout) => {
    const p = aggregateStats(lo).player;
    return `${lo.hero?.name ?? 'no hero'} · HP ${fmt(p.hp)} · ATK ${fmt(p.atk)} · Block ${fmt(p.initialBlock)}`;
  };
  const myStats = useMemo(() => statLine(loadout), [loadout]);
  const questNotes = useMemo(() => skinQuestGuard(data, profile, loadout, opts.keepSkinQuests).warnings, [data, profile, loadout, opts.keepSkinQuests]);
  const [oppStats, setOppStats] = useState<Record<string, string>>({});
  /** Each opponent's loadout, for the eye button's preview (user, 2026-12-12). */
  const [oppLoadouts, setOppLoadouts] = useState<Record<string, Loadout>>({});
  const [previewing, setPreviewing] = useState<string | null>(null);
  const optionNames = [...(inline?.build && !editedIsSaved ? [CURRENT_ENEMY] : []), ...layouts.filter((n) => n !== layoutName)];
  const optionKey = optionNames.join('|');
  useEffect(() => {
    let live = true;
    void (async () => {
      const out: Record<string, string> = {};
      const los: Record<string, Loadout> = {};
      for (const n of optionNames) {
        try {
          const b = await getBuild(n);
          const prof = b && opts.matchStats ? withMyBaseStats(b, profile, opts.statMultiple).profile : b?.profile;
          if (b && prof) {
            los[n] = buildLoadout(data, prof, { placements: b.placements, bag: b.bag, enhanced_cells: b.enhanced_cells });
            out[n] = statLine(los[n]);
          }
        } catch {
          out[n] = "couldn't load";
        }
      }
      if (live) {
        setOppStats(out);
        setOppLoadouts(los);
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [optionKey, inline, data, opts.matchStats, opts.statMultiple, profile.basic_stats, profile.detailed_stats]);
  // What a run was made with: when it changes, the results are out of date.
  const signature = JSON.stringify([myStats, layout.placements, arena ? picked.map((n) => oppStats[n]) : mode.enemy, mode.mode, mode.durationS, opts]);
  const [ranWith, setRanWith] = useState<string | null>(null);

  const run = async (startPlacements?: Placement[]) => {
    setKept(false);
    setError(null);
    setResult(null);
    setSel(null);
    setEdit(null);
    try {
      const opponents: Opponent[] = [];
      if (mode.problem) throw new Error(mode.problem);
      if (mode.enemy) opponents.push({ name: mode.enemy.name, enemy: mode.enemy.fights });
      for (const name of arena ? picked.filter((n) => optionNames.includes(n)) : []) {
        const build = await getBuild(name);
        if (!build) continue;
        const label = labelOf(name);
        const fromBattle = name === CURRENT_ENEMY || (editedIsSaved && name === edited);
        // "Same base stats as me": the opponent's HP / ATK / Block (and Stat Details) become mine; its gear, hero and bag stay.
        const b = opts.matchStats ? withMyBaseStats(build, profile, opts.statMultiple) : build;
        const enemy = { ...OPPONENT, ...(fromBattle && inline ? inline : {}), name: label, kind: 'player' as const, build: b };
        opponents.push({ name: label, enemy: resolveEnemies(data, { mode: mode.mode, enemy } as never), weight: opts.weighted ? (opts.weights[name] ?? 1) : 1 });
      }
      if (opponents.length === 0) throw new Error('Pick at least one opponent build.');
      // 0 builds to try: only score my build as it is (no clean-up changes either).
      const testOnly = opts.iterations === 0;
      const o: OptimizeOptions = {
        ...opts,
        ...(testOnly ? { cleanup: false } : {}),
        // Weighing an unused Celestial Shield and evening out matchups only mean something against several player builds.
        ...(arena ? {} : { shieldWeight: 0, balance: false }),
        goal: mode.goal,
        shopItems: mode.shopItems,
        valueBudget: opts.allowItemChanges && mode.shopItems ? budget : undefined,
        shakeUp: opts.shake ? { patience: opts.shakePatience, size: opts.shakeSize } : undefined,
        seedBase: typeof layout.battle?.seed === 'number' ? layout.battle.seed : 1,
        mode: mode.mode,
        durationS: mode.durationS,
      };
      const base = { ...layout, placements: startPlacements ?? bag.placements };
      lastRun.current = { opponents, o, base };
      setRanFor(mode);
      const gen = !testOnly && plan ? optimizeStaged(data, profile, base, opponents, o, plan) : optimize(data, profile, base, opponents, o);
      setRanWith(signature);
      stop.current = false;
      started.current = Date.now();
      setRunning(true);
      // Each build's battles go to the worker pool (all CPU cores); the results are the same as on one thread.
      const pool = enginePool();
      const key = pool.startOptimize({ opponents: opponents.map((x) => ({ enemy: x.enemy })), opts: { mode: o.mode, durationS: o.durationS } });
      driveOptimizer(gen, (req) => pool.battles(key, req), {
        onProgress: setProgress,
        shouldStop: () => stop.current,
        onStopped: (p) => {
          // Stopped: finish with the builds scored so far.
          const cands = [...p.candidates];
          if (cands.length && p.best) {
            setResult({ candidates: cands, start: cands[0]!, best: p.best, warnings: p.warnings, damageRef: mode.goal === 'damage' ? cands[0]!.opponents[0]?.dealt : undefined });
            setSel(p.best.id);
          }
          setRunning(false);
        },
        onDone: (r) => {
          setResult(r);
          setSel(r.best.id);
          setRunning(false);
        },
        onError: (e) => {
          setError(e.message);
          setRunning(false);
        },
      });
    } catch (e) {
      setError((e as Error).message);
      setRunning(false);
    }
  };

  const shown = result && here && sel !== null ? result.candidates.find((c) => c.id === sel) ?? result.best : null;
  // My edits to the shown build (move, rotate, delete; never add): null = not edited.
  const working = edit ?? shown?.placements ?? null;
  const baseLayout = lastRun.current?.base ?? layout;
  const shownLoadout = useMemo(() => (working ? buildLoadout(data, profile, { ...baseLayout, placements: working }) : null), [working, data, profile, baseLayout]);
  const editIssues: LoadoutIssue[] = useMemo(
    () => (shownLoadout ? shownLoadout.layout.issues.map((i) => ({ level: 'error' as const, code: i.code, message: i.message, instanceIds: i.instanceIds, cells: i.cells })) : []),
    [shownLoadout],
  );
  const editValid = editIssues.length === 0;
  const change = (fn: (ps: Placement[]) => Placement[]) => {
    if (!working) return;
    setEdit(fn(working.map((p) => ({ ...p }))));
    setKept(false);
  };
  // A run found a better build (or I edited one) that isn't in the Build tab yet: a new run would lose it.
  const unsaved = !!result && !running && !kept && (result.best.id !== 0 || !!edit);
  /** Where an item moved to (x, y) ends up: never more than REACH cells outside the bag. */
  const within = (id: string, x: number, y: number) => {
    const it = shownLoadout?.layout.items.get(id);
    if (!it || !shownLoadout) return { x, y };
    const { dx, dy } = reachShift(it.cells.map((c) => ({ x: c.x - it.placement.x + x, y: c.y - it.placement.y + y })), shownLoadout.bag);
    return { x: x + dx, y: y + dy };
  };
  const onBagKey = (action: KeyAction) => {
    if (!picked1) return;
    const d = moveBy(action);
    if (d) change((ps) => ps.map((p) => (p.id === picked1 ? { ...p, ...within(p.id, p.x + d.dx, p.y + d.dy) } : p)));
    else if (action === 'rotate') change((ps) => ps.map((p) => (p.id === picked1 && shownLoadout ? { ...p, ...turnInBag(shownLoadout, { ...p, id: p.id ?? '' }) } : p)));
    else if (action === 'remove') {
      change((ps) => ps.filter((p) => p.id !== picked1));
      setPicked1(null);
    } else if (action === 'cancel') setPicked1(null);
  };
  const onBagDrop = (drag: DragItem, x: number, y: number) => {
    if (drag.kind !== 'placed' || !shownLoadout) return; // no adding items here: that's the Build tab
    const at = landing(shownLoadout, drag, x, y);
    if (!at) return;
    change((ps) => ps.map((p) => (p.id === drag.id ? { ...p, x: at.x, y: at.y, rotation: drag.rotation } : p)));
    setPicked1(drag.id);
  };
  useDragLook('optimize', (d) => (shownLoadout ? lookOf(shownLoadout, d) : null));
  /** Score my edited build on the same opponents, seeds and options as the run, and add it to the list. */
  const testScore = () => {
    const cfg = lastRun.current;
    if (!cfg || !working || !result || !shown) return;
    setTesting(true);
    const gen = optimize(data, profile, { ...cfg.base, placements: working }, cfg.opponents, { ...cfg.o, iterations: 0, cleanup: false, damageRef: result.damageRef });
    const pool = enginePool();
    const key = pool.startOptimize({ opponents: cfg.opponents.map((x) => ({ enemy: x.enemy })), opts: { mode: cfg.o.mode, durationS: cfg.o.durationS } });
    driveOptimizer(gen, (req) => pool.battles(key, req), {
      onDone: (r) => {
        const c = { ...r.start, id: result.candidates.length, parent: shown.id, change: 'my edit', reason: `edited from build #${shown.id} and tested`, accepted: false };
        const better = c.objective > result.best.objective;
        setResult({ ...result, candidates: [...result.candidates, c], best: better ? c : result.best });
        setSel(c.id);
        setEdit(null);
        setTesting(false);
      },
      onError: (e) => {
        setError(e.message);
        setTesting(false);
      },
    });
  };
  const shownStats = useMemo(() => (shownLoadout ? aggregateStats(shownLoadout) : null), [shownLoadout]);
  const shownSynergy = useMemo(() => (shownLoadout ? buildSynergyReport(shownLoadout) : new Map()), [shownLoadout]);
  const eta = progress && running && progress.battles > 0 ? ((Date.now() - started.current) / progress.battles) * (progress.totalBattles - progress.battles) : 0;


  return (
    <div className="main optimize">
      <div className="stack">
        {setup}
        <Panel id="optimize.settings" title={`${mode.label}: Optimize`}>
          <div className="small muted">{aim(mode, layoutName)}</div>
          {!arena && (mode.enemy || mode.problem) && <h3>Opponent</h3>}
          {mode.problem && (
            <div className={`issue small ${mode.pickOnBattlePage ? '' : 'warning'}`} role="status">
              {mode.problem}{' '}
              {mode.pickOnBattlePage && onBattlePage && (
                <button className="small" onClick={onBattlePage}>
                  Open the Battle page
                </button>
              )}
            </div>
          )}
          {!arena && !mode.problem && [...new Set(mode.enemy?.fights)].map((f, i) => <MonsterSummary key={i} enemy={f} data={data} picture={mode.enemy?.picture} />)}
          {!arena && !mode.problem && mode.kind !== 'raid' && onBattlePage && (
            <button className="small" style={{ marginTop: 6 }} onClick={onBattlePage}>
              Change it on the Battle page
            </button>
          )}
          {bag.left.length > 0 && !mode.problem && (
            <div className="issue warning small" style={{ marginTop: 6 }}>
              A raid bag has no shop items, so the {bag.left.length} in this build {bag.left.length === 1 ? 'is' : 'are'} left out.
            </div>
          )}
          {!mode.problem && (
          <>
          {arena && <h3>Opponents</h3>}
          {arena && optionNames.length === 0 && <div className="small muted">Save some builds first (Build tab → Save).</div>}
          {arena && optionNames.map((n) => (
            <label key={n} className="small" style={{ display: 'block', marginTop: 3 }}>
              <input type="checkbox" checked={picked.includes(n)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, n] : p.filter((x) => x !== n)))} />{' '}
              <b>{labelOf(n)}</b>
              <button
                type="button"
                className="small opp-preview"
                aria-label={`Preview ${labelOf(n)}`}
                title="See this build: its bag, hero, blessings, gear, artifact, pets, skins, aura and relics"
                disabled={!oppLoadouts[n]}
                onClick={(e) => {
                  e.preventDefault();
                  setPreviewing(n);
                }}
              >
                👁
              </button>
              {editedIsSaved && n === edited && <span className="badge">with the Build tab's edits</span>}
              {opts.weighted && (
                <span>
                  {' '}
                  weight{' '}
                  <NumInput
                    min={0}
                    step={0.5}
                    aria-label={`Weight of ${labelOf(n)}`}
                    value={opts.weights[n] ?? 1}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      if (e.target.value !== '' && Number.isFinite(v)) set('weights', { ...opts.weights, [n]: Math.max(0, v) });
                    }}
                    style={{ width: 56 }}
                  />
                </span>
              )}
              <div className="muted" style={{ marginLeft: 22 }}>
                {oppStats[n] ?? '…'}
              </div>
            </label>
          ))}
          {previewing && oppLoadouts[previewing] && (
            <Dialog title={labelOf(previewing)} onCancel={() => setPreviewing(null)} actions={[]} cancelLabel="Close" className="build-preview-dialog">
              <BuildPreview loadout={oppLoadouts[previewing]} />
            </Dialog>
          )}
          <h3>How long</h3>
          <div className="tabs effort" role="tablist" aria-label="How long to search">
            {EFFORTS.map((e) => (
              <button
                key={e.id}
                role="tab"
                aria-selected={opts.seeds === e.seeds && opts.iterations === e.iterations}
                className={opts.seeds === e.seeds && opts.iterations === e.iterations ? 'active' : ''}
                title={e.title}
                onClick={() => setOpts((o) => ({ ...o, seeds: e.seeds, iterations: e.iterations }))}
              >
                {e.label}
              </button>
            ))}
          </div>
          <OptimizeAdvanced opts={opts} set={set} arena={arena} shopItems={mode.shopItems} budget={budget} startValue={startValue} runCount={runCount} />
          {questNotes.map((w) => (
            <div key={w} className="issue warning small" style={{ marginTop: 4 }}>
              {w}
            </div>
          ))}
          {onForceSkin &&
            (profile.equipped_skins ?? []).map((id) => {
              const skin = data.skins.get(id);
              if (!skin?.skill || !skin.quest_check || skin.quest_check.type === 'run') return null;
              return (
                <label key={id} className="check-line small" style={{ marginTop: 4 }} title="Its skill works whatever the bag holds (the quest was met earlier in the run)">
                  <input type="checkbox" aria-label={`${skin.name} forced on`} checked={(profile.skin_quests_forced ?? []).includes(id)} onChange={(e) => onForceSkin(id, e.target.checked)} /> Force {skin.skill.name} ({skin.name})
                  on
                </label>
              );
            })}
          <div className="row" style={{ marginTop: 10 }}>
            <button className="primary" disabled={running || (arena && picked.length === 0)} onClick={() => (unsaved ? setConfirmRun(true) : void run())}>
              {opts.iterations === 0 ? 'Test my build' : 'Run optimization'}
            </button>
            {arena && picked.length === 0 ? (
              <span className="small muted">Tick at least one opponent first.</span>
            ) : (
              <span className="small muted">
                About {opts.seeds * (arena ? Math.max(1, picked.length) : 1) * (opts.iterations + 1) * runCount} battles{runCount > 1 ? ` in ${runCount} runs` : ' per run'}.
              </span>
            )}
            {running && <button onClick={() => (stop.current = true)}>Stop</button>}
          </div>
          </>
          )}
          {ranFor && !here && running && (
            <div className="issue small" role="status" style={{ marginTop: 6 }}>
              {ranFor.label}'s Optimize is running. It has to finish or be stopped first.
            </div>
          )}
          {confirmRun && (
            <Dialog
              title="Replace the last results?"
              onCancel={() => setConfirmRun(false)}
              actions={[
                {
                  label: opts.iterations === 0 ? 'Test anyway' : 'Run anyway',
                  kind: 'primary',
                  onClick: () => {
                    setConfirmRun(false);
                    void run();
                  },
                },
              ]}
            >
              <p className="small">
                {edit ? 'Your edited build' : `The best build from your last optimization${here || !ranFor ? '' : ` (${ranFor.label})`}`} isn't saved: it hasn't been taken into the Build tab with Use this build. A new run replaces these results.
              </p>
            </Dialog>
          )}
          {error && <div className="issue error">{error}</div>}
          {result && here && !running && ranWith && ranWith !== signature && (
            <div className="issue warning" style={{ marginTop: 8 }}>
              Stats, builds or settings changed since this run, so these results are out of date. Run it again.
            </div>
          )}
          {progress && running && (
            <div style={{ marginTop: 8 }}>
              <div className="progress">
                <div style={{ width: `${(100 * progress.battles) / Math.max(1, progress.totalBattles)}%` }} />
              </div>
              <div className="small muted">
                Build {progress.candidate + 1} / {(opts.iterations + 1) * runCount} · {progress.battles} / {progress.totalBattles} battles · about {Math.ceil(eta / 1000)} s left
                {progress.best && ` · best so far ${scoreText(ranFor ?? mode, progress.best)}`}
              </div>
            </div>
          )}
        </Panel>
        {result && here && <CandidatesTable result={result} view={ranFor!} sel={sel} onSel={setSel} />}
      </div>

      <div className="stack">
        {!(result && shown) && !(mode.problem && !mode.pickOnBattlePage) && (
          <div className="panel opt-placeholder" aria-label="Where the optimized bag appears">
            <h2 style={{ alignSelf: 'flex-start' }}>Your bag now</h2>
            <BagPreview loadout={bagLoadout} cell={24} />
            <div className="small muted">{running && here ? 'Searching…' : 'After a run, the best bag it finds appears here, with every build it tried on the left.'}</div>
          </div>
        )}
        {result && shown && (
          <>
            <div className="panel">
              <h2>
                {shown.id === result.best.id ? 'Best build' : shown.id === 0 ? 'Starting build' : `Build #${shown.id}`}{' '}
                <span className="small muted">
                  {scoreText(ranFor!, shown)}
                  {ranFor!.shopItems && ` · value ${shown.value}`}
                  {edit && ' · edited, not tested yet'}
                </span>
              </h2>
              <div className="small muted">{shown.change}</div>
              {shownLoadout &&
                (profile.equipped_skins ?? []).map((id) => {
                  const skin = data.skins.get(id);
                  if (!skin?.skill || !skin.quest_check || skin.quest_check.type === 'run') return null;
                  const q = checkSkinQuest(shownLoadout, skin);
                  return (
                    <div key={id} className={`small ${q.status === 'met' ? 'muted' : 'warn'}`}>
                      {skin.skill.name} quest: {q.status === 'met' ? 'met' : 'NOT met (skill off)'} · {q.detail}
                    </div>
                  );
                })}
              {shownLoadout && (
                <BagGrid
                  loadout={shownLoadout}
                  issues={editIssues}
                  selected={picked1}
                  hovered={null}
                  maskEdit={false}
                  onSelect={(id) => {
                    setPicked1(id);
                    if (id) setStatSel(id);
                  }}
                  onRotate={() => onBagKey('rotate')}
                  onHover={() => {}}
                  onToggleMask={() => {}}
                  onDrop={onBagDrop}
                  dropTarget={(d, x, y) => (shownLoadout ? landing(shownLoadout, d, x, y) : null)}
                  scope="optimize"
                  onKey={onBagKey}
                />
              )}
              <div className="row small" style={{ marginTop: 4, flexWrap: 'wrap', gap: 6 }}>
                <span className="muted">Click an item for its stats (again to rotate it); drag or use the arrow keys to move it, space rotates, Delete removes it.</span>
                {picked1 && (
                  <>
                    <button onClick={() => onBagKey('rotate')}>Rotate</button>
                    <button onClick={() => onBagKey('remove')}>Remove</button>
                  </>
                )}
                {edit && <button onClick={() => setEdit(null)}>Undo my edits</button>}
              </div>
              {edit && !editValid && <div className="issue error small">Items overlap or sit outside the bag: fix that before testing.</div>}
              <div className="row" style={{ marginTop: 6, flexWrap: 'wrap', gap: 6 }}>
                <button
                  disabled={shown.id === 0 && !edit}
                  onClick={() => {
                    onApply(working ?? shown.placements);
                    setKept(true);
                  }}
                >
                  Use this build
                </button>
                <button disabled={running || testing || !editValid} onClick={() => void run(working ?? shown.placements)} title="Run the optimization again, starting from this build (with my edits)">
                  Rerun from this build
                </button>
                <span style={{ flex: 1 }} />
                <button className="primary" disabled={!edit || !editValid || testing || running} onClick={testScore} title="Score my edited build on the same opponents and seeds; it's added to the list">
                  {testing ? 'Testing…' : 'Test score'}
                </button>
              </div>
            </div>
            <DiagnosisPanel c={shown} start={result.start} view={ranFor!} />
            <Comparison start={result.start} shown={shown} view={ranFor!} />
            <div className="panel">
              <h3>{forDamage ? 'Damage, battle by battle' : 'Match score distribution'}</h3>
              <div className="small muted">{forDamage ? "How often each result came up, as % more or less than the starting build's average." : 'How often each match score came up (all opponents, all seeds).'} Grey: starting build; colour: this build.</div>
              <Histogram a={result.start} b={shown} tight={forDamage} />
            </div>
            <div className="panel">
              <h3>{forDamage ? 'Damage of every build tried (% vs. your start)' : 'Score of every build tried'}</h3>
              <ScoreTrace result={result} sel={shown.id} onSel={setSel} />
            </div>
          </>
        )}
      </div>
      {shownStats && <StatsPanel stats={shownStats} synergy={shownSynergy} selected={statSel} onSelect={setStatSel} />}
    </div>
  );
}
