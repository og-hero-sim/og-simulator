/**
 * Optimize page: improve my build for the game mode it's opened under (state/optimizeSetup.ts): against other
 * players' builds (Arena), against the Battle page's enemy (Chapters, sandbox), or for damage (Raid, target dummy).
 * Runs the engine's local search in time slices, then shows every build tried, the best one, its stats against
 * each opponent and the spread of scores.
 */
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import type { LoadoutIssue } from '../../engine/loadout';
import { type KeyAction, moveBy, reachShift, rotateCw } from '../state/layoutOps';
import { resolveEnemies } from '../../engine/combat/montecarlo';
import { MonsterSummary, type Section } from './BattleTab';
import { type OptimizeSetup, bagForMode, optimizeSetup } from '../state/optimizeSetup';
import { buildSynergyReport } from '../../engine/effects/synergy';
import type { GameData } from '../../engine/loader';
import { type Loadout, buildLoadout, buildValue } from '../../engine/loadout';
import type { EnemyBuild, LayoutData, Profile } from '../../engine/model';
import { formatShown } from '../../engine/numbers';
import { type Candidate, type OptimizeOptions, type RunPlan, optimizeStaged, type OptimizeProgress, type OptimizeResult, type Opponent, optimize, optimizeMany, skinQuestGuard, withMyBaseStats } from '../../engine/optimize';
import { checkSkinQuest } from '../../engine/skinQuests';
import { freshSeed } from '../../engine/rng';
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

type Battle = NonNullable<LayoutData['battle']>;
type Placement = LayoutData['placements'][number];
type Inline = Exclude<NonNullable<Battle['enemy']>, string>;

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
const pct = (x: number) => `${(x * 100).toFixed(0)}%`;
const num = (x: number, d = 1) => x.toFixed(d);
const fmt = (n: number) => formatShown(n);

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

/** "+8.4%", against the starting build's damage. */
const gain = (x: number) => `${x >= 0 ? '+' : ''}${num(x)}%`;
const dealtBy = (c: Candidate) => c.opponents.reduce((a, o) => a + o.dealt, 0) / Math.max(1, c.opponents.length);
/** A build's result in the mode's own terms. */
const scoreText = (m: OptimizeSetup, c: Candidate) =>
  m.goal === 'damage' ? `${fmt(dealtBy(c))} damage (${gain(c.meanScore)})` : m.against === 'builds' ? `score ${num(c.meanScore)} (balanced ${num(c.objective)}) · ${pct(c.winRate)} wins` : `score ${num(c.meanScore)} · ${pct(c.winRate)} wins`;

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
  // valueBudget null = the current build's value (follows the build until set by hand).
  const [opts, setOpts] = useState({
    seeds: 20,
    iterations: 60,
    shieldWeight: 50,
    temperature: 5,
    allowItemChanges: true,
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
  });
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

  const set = <K extends keyof typeof opts>(k: K, v: (typeof opts)[K]) => setOpts((o) => ({ ...o, [k]: v }));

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
              <span>{mode.shopItems ? 'replace or add shop items and starting equipment' : 'swap or add starting equipment'}</span>
            </label>
            {mode.shopItems && <label htmlFor="opt-budget">Value up to</label>}
            {mode.shopItems && <span className="row">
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
              <select id="opt-plan" aria-label="Several runs" value={opts.runPlan} onChange={(e) => set('runPlan', e.target.value as typeof opts.runPlan)}>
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

function CandidatesTable({ result, view, sel, onSel }: { result: OptimizeResult; view: OptimizeSetup; sel: number | null; onSel: (id: number) => void }) {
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
function DiagnosisPanel({ c, start, view }: { c: Candidate; start: Candidate; view: OptimizeSetup }) {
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

function Comparison({ start, shown, view }: { start: Candidate; shown: Candidate; view: OptimizeSetup }) {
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
function Histogram({ a, b, tight = false }: { a: Candidate; b: Candidate; tight?: boolean }) {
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
function ScoreTrace({ result, sel, onSel }: { result: OptimizeResult; sel: number; onSel: (id: number) => void }) {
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
