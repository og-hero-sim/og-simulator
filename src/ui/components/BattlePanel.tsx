/**
 * Battle panel pieces (SPEC §8, §8.1): the opponent (a monster from data/enemies, one typed in, or one of my
 * builds as a player) and the fight (mode, time limit, seed, Monte Carlo runs, Run battle, the results with my
 * breakdown and the opponent's side by side, the event log).
 */
import { useEffect, type ReactNode, useMemo, useState } from 'react';
import { BattleSetupError, runBattle } from '../../engine/combat/battle';
import { type MonteCarloResult, resolveEnemies, runMonteCarlo, runSeed } from '../../engine/combat/montecarlo';
import { freshSeed } from '../../engine/rng';
import { enginePool } from '../workers/pool';
import { setSettings, useSettings } from '../settings';
import { IMMUNITIES } from '../../engine/model';
import type { BattleResult } from '../../engine/combat/types';
import { type Loadout, buildHeroIds } from '../../engine/loadout';
import { ABBREV_RE, type EnemyBuild, type LayoutData } from '../../engine/model';
import { formatShown } from '../../engine/numbers';
import { type EnemyInput, enemyKind, hasPlayerItems } from '../../engine/combat/setup';
import { BattleBreakdown } from './BattleBreakdown';
import { BattleReplay } from './BattleReplay';
import { Chip, StatTile, StatusChip, StatusIcon, Thumb } from './Chips';
import { replayIcon, statusIcon } from '../assets';
import type { GameData } from '../../engine/loader';
import { Dialog } from './Dialog';
import { Panel } from './Panel';
import { NumInput } from './NumInput';
import { copyText } from './CodeDialogs';
import { downloadBlob } from '../bagImage';
import { logFileName, logLine, logText } from '../state/battleLog';

type Battle = NonNullable<LayoutData['battle']>;
type Inline = Exclude<NonNullable<Battle['enemy']>, string>;

export const NEW_ENEMY: Inline = {
  id: 'custom_enemy',
  name: 'Custom enemy',
  hp: '10M',
  atk: 0,
  block: 0,
  damage_reduction: 0,
  attacks: [{ damage: '100K', cooldown: 2, accuracy: 85, hits: 1, crit_chance: 0, on_hit: [] }],
  boss: false,
  starting_statuses: [],
  resistances: {},
  vulnerabilities: {},
  immunities: [],
  traits: [],
};

/** One of my builds as an opponent: a player with that bag, hero, gear, pets and blessings. */
export const playerEnemy = (name: string, build: EnemyBuild): Inline => ({ ...structuredClone(NEW_ENEMY), id: 'player_build', name, kind: 'player', attacks: [], build });

const DEFAULT_BATTLE: Battle = { mode: 'stage', seed: 1, runs: 1 };
const fmt = (n: number) => formatShown(n);
/** How the modes are called in the app. */
export const MODE_NAMES: Record<string, string> = { stage: 'Stage', gauntlet: 'Gauntlet', boss_rush: 'Boss rush', arena: 'Arena', raid: 'Raid', sandbox: 'Sandbox', target_dummy: 'Target dummy', endless_tower: 'Endless Tower', double_up: 'Double Up' };
const fmtStacks = (n: number) => String(Math.round(n * 10) / 10);
const hpPct = (c: { hp: number; maxHp: number }) => (c.maxHp >= 1e18 ? '∞' : `${Math.max(0, (100 * c.hp) / Math.max(1, c.maxHp)).toFixed(0)}%`);

/** p10 – p90 under a Monte Carlo number. */
function Spread({ d, f }: { d: { p10: number; p50: number; p90: number }; f: (n: number) => string }) {
  return (
    <span title={`p10 ${f(d.p10)} · median ${f(d.p50)} · p90 ${f(d.p90)}`}>
      {f(d.p10)} – {f(d.p90)} <span className="muted">(median {f(d.p50)})</span>
    </span>
  );
}

interface Props {
  loadout: Loadout;
  battle: Battle | undefined;
  onChange: (b: Battle) => void;
  /** Saved layouts, my current build, and a layout as a build: starting points for an enemy build. */
  layouts?: string[];
  myBuild?: () => EnemyBuild;
  layoutAsBuild?: (name: string) => Promise<EnemyBuild>;
  /** Switch the Build / Profile tabs to the enemy's build. */
  onEditEnemy?: () => void;
  /**
   * Which part to show: the opponent (enemy picker and editor), the fight (mode, runs, Run, results), or both.
   * The Battle tab shows the opponent beside my bag and the fight under both.
   */
  part?: 'all' | 'opponent' | 'fight';
  /** Shown under the opponent picker (the opponent's bag and setup). */
  opponentExtra?: ReactNode;
  /** Shown above the opponent picker (the chapter). */
  opponentHead?: ReactNode;
  /** The opponent box's title. */
  opponentTitle?: string;
  /** What the opponent can be (default: all of them). */
  choices?: ('monsters' | 'builds' | 'typed')[];
  /** The modes the fight offers (one: fixed, not shown). Default: every mode. */
  modes?: string[];
  /** The Gauntlet / Boss Rush list of enemies, one per fight (default shown). */
  showFights?: boolean;
  /** Why the battle can't be run now (the button is off and this is said instead). */
  blocked?: string;
  /** A run asked for from elsewhere (the Build tab's Fight button): changes to a new number each time (0 = none). */
  runRequest?: number;
  onRunRequestHandled?: () => void;
  /** The asked-for run waits for an opponent (true), or got one (false). */
  onNeedEnemy?: (waiting: boolean) => void;
  /** A battle run started. */
  onRun?: () => void;
}

const BUILD_OPTION = '__build:';

export function BattlePanel({
  loadout,
  battle,
  onChange,
  layouts = [],
  myBuild,
  layoutAsBuild,
  onEditEnemy,
  part = 'all',
  opponentExtra,
  opponentHead,
  opponentTitle,
  choices = ['monsters', 'builds', 'typed'],
  modes,
  showFights = true,
  blocked,
  runRequest = 0,
  onRunRequestHandled,
  onNeedEnemy,
  onRun,
}: Props) {
  const settings = useSettings();
  const showOpponent = part !== 'fight';
  const showFight = part !== 'opponent';
  const b = battle ?? DEFAULT_BATTLE;
  const { data } = loadout;
  const cfg = data.config!;
  const set = (patch: Partial<Battle>) => onChange({ ...b, ...patch });
  const [single, setSingle] = useState<BattleResult | null>(null);
  const [mc, setMc] = useState<MonteCarloResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [logFilter, setLogFilter] = useState('');
  /** "Copied" beside the log's Copy button for a moment. */
  const [logCopied, setLogCopied] = useState(0);
  const names = useMemo(() => ({ status: (id: string) => data.statuses.get(id)?.name ?? id, stat: (id: string) => data.stats.get(id)?.name ?? id }), [data]);
  /** The seed of the battle shown in detail (a Monte Carlo run can be picked). */
  const [shownSeed, setShownSeed] = useState<number | string | null>(null);
  /** Counts the battles shown: each starts its animation from the beginning. */
  const [runs, setRuns] = useState(0);
  /** Who fought in it, for the animations (the setup may change after the run). */
  const [cast, setCast] = useState<{ heroes: string[]; enemies: EnemyInput[] } | null>(null);
  const show = (enemies: EnemyInput[], seed: number | string) => {
    setSingle(runBattle(loadout, enemies, { mode: b.mode, durationS: b.duration_s, seed, log: true, frames: true }));
    setRuns((n) => n + 1);
    setCast({ heroes: buildHeroIds(loadout), enemies });
    setShownSeed(seed);
  };
  const showSeed = (seed: number | string) => {
    try {
      show(resolveEnemies(data, b), seed);
    } catch (e) {
      setError(`Battle failed: ${(e as Error).message}`);
    }
  };

  const inline = typeof b.enemy === 'object' ? b.enemy : null;
  const fights = cfg.modes[b.mode]?.fights ?? 1;
  const modeDefault = cfg.modes[b.mode]?.fight_seconds ?? cfg.modes[b.mode]?.total_seconds ?? 30;

  const ready = !blocked && (fights === 1 ? !!b.enemy : (b.enemies?.length ?? 0) === fights);
  const run = () => {
    setError(null);
    setRunning(true);
    onRun?.();
    // A new seed every run (setting): picked now, saved with the battle, and used for this run.
    const seed = settings.autoSeed ? freshSeed() : b.seed;
    if (seed !== b.seed) set({ seed });
    // Let the "Running…" state paint before a long Monte Carlo.
    setTimeout(async () => {
      try {
        const enemy = resolveEnemies(data, b);
        const opts = { mode: b.mode, durationS: b.duration_s, seed };
        if (b.runs <= 1) {
          show(enemy, seed);
          setMc(null);
        } else {
          // Spread over the CPU's cores (workers): the same result as one thread. If the workers fail, it runs here
          // (a real setup error then shows as usual).
          const r: MonteCarloResult = await enginePool()
            .monteCarlo(loadout, enemy, b.runs, opts)
            .catch(() => runMonteCarlo(loadout, enemy, b.runs, opts));
          setMc(r);
          show(enemy, seed);
        }
      } catch (e) {
        setError(e instanceof BattleSetupError ? e.message : `Battle failed: ${(e as Error).message}`);
      } finally {
        setRunning(false);
      }
    }, 10);
  };

  // The Build tab's Fight button: run now, or as soon as an opponent is picked (user, 2026-10-22).
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!runRequest || !showFight) return;
    onRunRequestHandled?.();
    if (ready) run();
    else {
      setWaiting(true);
      onNeedEnemy?.(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runRequest]);
  useEffect(() => {
    if (!waiting || !ready || running) return;
    setWaiting(false);
    onNeedEnemy?.(false);
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, ready]);

  const log = useMemo(
    () => (single?.log ?? []).filter((e) => !logFilter || (e.detail ?? e.type).toLowerCase().includes(logFilter.toLowerCase())),
    [single, logFilter],
  );
  /** The first line of a copied or saved log: who fought whom, and the seed (to run it again). */
  const logTitle = single ? `Battle log: seed ${String(shownSeed ?? b.seed)}${single.fights.length ? ` vs ${single.fights.map((f) => f.enemy).join(', ')}` : ''}${logFilter ? ` (lines with "${logFilter}")` : ''}` : '';

  const setInline = (patch: Partial<Inline>) => set({ enemy: { ...(inline ?? NEW_ENEMY), ...patch } });

  /** One of my saved builds as the opponent: it fights as a player, with my account. */
  const pickBuild = async (name: string) => {
    if (!layoutAsBuild) return;
    try {
      setError(null);
      const build = await layoutAsBuild(name);
      onChange({ ...b, enemy: playerEnemy(name, build) });
    } catch (e) {
      setError(`Couldn't load "${name}": ${(e as Error).message}`);
    }
  };
  const fromBuild = inline?.build?.source_layout && layouts.includes(inline.build.source_layout) && inline.name === inline.build.source_layout ? inline.build.source_layout : null;
  const enemyValue = fromBuild ? BUILD_OPTION + fromBuild : inline ? '__custom' : typeof b.enemy === 'string' ? b.enemy : '';

  const opponent = (
    <>
      <div className="form-grid" style={{ gridTemplateColumns: '110px 1fr' }}>
        <label>Enemy</label>
        <select
          aria-label="Enemy"
          value={enemyValue}
          onChange={(e) => {
            const v = e.target.value;
            if (v.startsWith(BUILD_OPTION)) return void pickBuild(v.slice(BUILD_OPTION.length));
            set({ enemy: v === '__custom' ? structuredClone(NEW_ENEMY) : v || undefined });
          }}
        >
          <option value="">— choose —</option>
          {choices.includes('monsters') && (
            <optgroup label="Monsters">
              {[...data.enemies.values()]
                .filter((en) => !en.raid)
                .map((en) => (
                  <option key={en.id} value={en.id}>
                    {en.name}
                    {en.boss ? ' (boss)' : ''}
                  </option>
                ))}
            </optgroup>
          )}
          {choices.includes('builds') && layoutAsBuild && layouts.length > 0 && (
            <optgroup label="My saved builds (as a player)">
              {layouts.map((n) => (
                <option key={n} value={BUILD_OPTION + n}>
                  {n}
                </option>
              ))}
            </optgroup>
          )}
          {choices.includes('typed') && <option value="__custom">{inline && !fromBuild ? `Typed in: ${inline.name}` : 'Type one in…'}</option>}
          {/* An opponent set elsewhere that this list doesn't offer (kept, not lost). */}
          {inline && !fromBuild && !choices.includes('typed') && <option value="__custom">{inline.name}</option>}
        </select>
      </div>
      {opponentExtra}
    </>
  );
  const modeList = Object.entries(cfg.modes).filter(([m]) => !modes || modes.includes(m));
  // Raids and the target dummy are about the damage dealt, not winning (config modes: score).
  const raid = cfg.modes[b.mode]?.score === 'damage';

  return (
    <Panel id={part === 'opponent' ? 'battle.opponent' : part === 'fight' ? 'battle.fight' : 'battle.battle'} title={part === 'opponent' ? (opponentTitle ?? 'Opponent') : part === 'fight' ? 'Fight' : 'Battle'}>
      {showOpponent && opponentHead}
      {showOpponent && opponent}
      {showFight && (
      <div className="fight-bar" style={{ marginTop: part === 'all' ? 4 : 0 }}>
        {modeList.length > 1 && (
          <div className="fight-field">
            <span className="fight-label">Fight type</span>
            <select aria-label="Mode" value={b.mode} onChange={(e) => set({ mode: e.target.value })}>
              {modeList.map(([m, def]) => (
                <option key={m} value={m} disabled={def.later}>
                  {MODE_NAMES[m] ?? m}
                  {def.later ? ' [later]' : def.fights > 1 ? ` (${def.fights} fights)` : ''}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="fight-field narrow">
          <span className="fight-label">
            <Thumb src={statusIcon('Cooldown')} size={12} /> Time limit (s)
          </span>
          <NumInput
            min={1}
            aria-label="Time limit"
            disabled={!!cfg.modes[b.mode]?.fixed_time}
            title={cfg.modes[b.mode]?.fixed_time ? `Always ${modeDefault} s in this mode` : undefined}
            placeholder={String(modeDefault)}
            value={b.duration_s ?? ''}
            onChange={(e) => set({ duration_s: e.target.value === '' ? undefined : Math.max(1, Number(e.target.value)) })}
          />
        </div>
        <div className="fight-field">
          <span className="fight-label">Seed</span>
          <span className="row">
            <input aria-label="Seed" value={String(b.seed)} onChange={(e) => set({ seed: /^-?\d+$/.test(e.target.value) ? Number(e.target.value) : e.target.value })} />
            <button className="small" title="A new random seed" aria-label="New random seed" onClick={() => set({ seed: freshSeed() })}>
              🎲
            </button>
            <label className="check-line small" title="Every run picks a new seed by itself">
              <input type="checkbox" checked={settings.autoSeed} onChange={(e) => setSettings({ autoSeed: e.target.checked })} /> new seed each run
            </label>
          </span>
        </div>
        <div className="fight-field narrow">
          <span className="fight-label">Runs</span>
          <NumInput min={1} max={100000} aria-label="Runs" value={b.runs} onChange={(e) => set({ runs: Math.max(1, Number(e.target.value) || 1) })} />
        </div>
        <span className="small muted fight-seeds">{b.runs > 1 ? `seeds ${String(runSeed(b.seed, 0))} … ${String(runSeed(b.seed, b.runs - 1))} (1 battle per seed)` : `seed ${String(b.seed)}`}</span>
      </div>
      )}

      {showOpponent && inline && (
        <EnemyEditor
          enemy={inline}
          statuses={[...data.statuses.values()].map((s) => s.id)}
          combatStats={[...data.stats.values()].filter((s) => s.group === 'combat').map((s) => s.id)}
          onChange={setInline}
          bossFixed={b.mode === 'boss_rush'}
          kindInfo={{ playerItems: hasPlayerItems(data, inline), modePvp: !!cfg.modes[b.mode]?.pvp, mode: b.mode, auto: enemyKind(inline, data) }}
          buildTools={
            myBuild && choices.includes('builds')
              ? {
                  layouts,
                  heroName: (id) => data.heroes.get(id ?? '')?.name ?? 'no hero',
                  gearName: (id) => data.gear.get(id)?.name ?? id,
                  start: () => onChange({ ...b, enemy: { ...inline, attacks: [], build: myBuild() } }),
                  load: async (name) => {
                    try {
                      setError(null);
                      onChange({ ...b, enemy: { ...inline, name, attacks: [], build: await layoutAsBuild!(name) } });
                    } catch (e) {
                      setError(`Couldn't load "${name}": ${(e as Error).message}`);
                    }
                  },
                  edit: () => onEditEnemy?.(),
                }
              : undefined
          }
        />
      )}
      {showOpponent && showFights && fights > 1 && (
        <div className="hero-card" style={{ marginTop: 8 }}>
          <div className="small muted">Enemies, in order ({b.mode}: {fights} fights{cfg.modes[b.mode]?.boss_fights.length ? `, bosses: ${cfg.modes[b.mode]!.boss_fights.join(', ')}` : ''})</div>
          {Array.from({ length: fights }, (_, i) => {
            const cur = b.enemies?.[i];
            const val = typeof cur === 'string' ? cur : cur ? '__inline' : '';
            return (
              <div key={i} className="row small" style={{ marginTop: 4 }}>
                <span className="muted">Fight {i + 1}</span>
                <select
                  aria-label={`Fight ${i + 1} enemy`}
                  value={val}
                  onChange={(e) => {
                    const list = [...(b.enemies ?? [])];
                    while (list.length < fights) list.push(list[0] ?? '');
                    list[i] = e.target.value === '__inline' ? structuredClone(inline ?? NEW_ENEMY) : e.target.value;
                    set({ enemies: list.filter((x) => x !== '') as Battle['enemies'] });
                  }}
                >
                  <option value="">— choose —</option>
                  {[...data.enemies.values()].map((en) => (
                    <option key={en.id} value={en.id}>
                      {en.name}
                    </option>
                  ))}
                  {inline && <option value="__inline">Typed-in: {inline.name}</option>}
                </select>
              </div>
            );
          })}
        </div>
      )}

      {showFight && (
      <div className="row" style={{ marginTop: 8 }}>
        <button className="primary" onClick={run} disabled={!!blocked || running || (fights === 1 ? !b.enemy : (b.enemies?.length ?? 0) !== fights)}>
          {running ? 'Running…' : b.runs > 1 ? `Run ${b.runs} battles` : 'Run battle'}
        </button>
        <Chip
          src={replayIcon()}
          name="Animations"
          title="Watch the fight after it has run"
          toggle={{ on: settings.battleAnimations, label: 'Battle animations', onChange: (battleAnimations) => setSettings({ battleAnimations }) }}
        />
        <span className="small muted">{blocked ?? (fights === 1 && !b.enemy ? 'Pick an opponent first.' : 'Saved with the build.')}</span>
      </div>
      )}
      {error && <div className="issue error" style={{ marginTop: 6 }}>{error}</div>}

      {showFight && mc && (
        <div className="mc" style={{ marginTop: 10 }}>
          <div className="stat-tiles">
            {raid ? (
              <StatTile
                icon={statusIcon('Attack')}
                label={`${MODE_NAMES[b.mode] ?? b.mode} damage`}
                value={fmt(mc.damage.mean)}
                sub={
                  <>
                    <span className="stat-range">
                      min {fmt(mc.damage.min)} – max {fmt(mc.damage.max)}
                    </span>
                    <span>average of {mc.runs} runs</span>
                  </>
                }
              />
            ) : (
              <StatTile
                label="Win rate"
                value={`${(mc.winRate * 100).toFixed(1)}%`}
                sub={
                  <>
                    <span className="winbar" aria-hidden="true">
                      <span style={{ width: `${mc.winRate * 100}%` }} />
                    </span>
                    {mc.wins} of {mc.runs} won{mc.timeouts ? ` · ${mc.timeouts} time-outs` : ''}
                  </>
                }
                tone={mc.winRate >= 0.5 ? 'good' : 'bad'}
              />
            )}
            {!raid && <StatTile icon={statusIcon('Attack')} label="Damage dealt" value={fmt(mc.damage.mean)} sub={<Spread d={mc.damage} f={fmt} />} />}
            <StatTile icon={statusIcon('DamageEnhance_Global')} label="DPS" value={fmt(mc.dps.mean)} sub={<Spread d={mc.dps} f={fmt} />} />
            <StatTile icon={statusIcon('Cooldown')} label="Duration" value={`${mc.duration.mean.toFixed(1)}s`} sub={<Spread d={mc.duration} f={(n) => `${n.toFixed(1)}s`} />} />
            <StatTile icon={statusIcon('HP')} label="HP left" value={`${mc.playerHpLeftPct.toFixed(1)}%`} sub={`enemy ${mc.enemyHpLeftPct.toFixed(1)}%`} />
          </div>
          <div className="small muted" style={{ margin: '8px 0 4px' }}>
            Each battle: click one to see it below. Shown: seed {String(shownSeed ?? b.seed)}.
          </div>
          <div className="run-chips">
            {mc.perRun.map((p) => (
              <button
                key={String(p.seed)}
                className={`run-chip ${p.winner === 'player' ? 'win' : 'loss'}${shownSeed === p.seed ? ' active' : ''}`}
                title={`Seed ${String(p.seed)}: ${p.winner === 'player' ? 'win' : 'loss'} after ${p.duration.toFixed(1)}s (${p.reason})`}
                onClick={() => showSeed(p.seed)}
              >
                {p.winner === 'player' ? 'W' : 'L'}
                <span>{p.duration.toFixed(0)}s</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {showFight && single && (
        <div style={{ marginTop: 12 }}>
          {raid ? (
            <div className="result-banner">
              <span className="badge good">{MODE_NAMES[b.mode] ?? b.mode}</span>
              <b>{fmt(single.player.damageDealt)} damage</b> in {single.duration.toFixed(1)}s <span className="small muted">({fmt(single.dps)} per second)</span>
            </div>
          ) : (
            <div className="result-banner">
              <span className={`badge ${single.winner === 'player' ? 'good' : 'bad'}`}>{single.winner === 'player' ? 'Win' : 'Loss'}</span>{' '}
              <b>after {single.duration.toFixed(1)}s</b>{' '}
              <span className="small muted">({single.reason === 'timeout' ? (cfg.modes[single.mode]?.timeout_winner === 'hp_pct' ? `time limit: ${single.winner === 'player' ? 'I' : 'the enemy'} had more HP % left` : 'time limit') : single.winner === 'player' ? 'enemy defeated' : 'I was defeated'})</span>
              <span className="banner-hp small">
                <Thumb src={statusIcon('HP')} size={14} /> me {hpPct(single.player)} · enemy {hpPct(single.enemy)}
              </span>
            </div>
          )}
          {single.fights.length > 1 && (
            <div className="run-chips" style={{ marginTop: 6 }}>
              {single.fights.map((f, i) => (
                <span key={i} className={`chip ${f.winner === 'player' ? '' : 'dim'}`} style={{ borderColor: f.winner === 'player' ? 'var(--good, #6fd08c)' : 'var(--error)' }}>
                  <span className="chip-name">
                    {i + 1}. {f.enemy}
                  </span>
                  <span className="chip-extra">
                    {f.boss ? 'boss · ' : ''}
                    {f.winner === 'player' ? 'won' : 'lost'} in {f.duration.toFixed(1)}s{f.reason === 'timeout' ? ' (time limit)' : ''}
                  </span>
                </span>
              ))}
            </div>
          )}
          {settings.battleAnimations && single.frames && cast && <BattleReplay key={runs} result={single} data={data} heroes={cast.heroes} enemies={cast.enemies} />}
          <StatusSummary single={single} data={data} />
          <BattleBreakdown single={single} names={names} data={data} enemyTitle={`⚔ ${single.fights.at(-1)?.enemy ?? 'Enemy'}`} />
          {single.warnings.map((w, i) => (
            <div key={i} className="issue warning">
              {w}
            </div>
          ))}
          <details style={{ marginTop: 6 }}>
            <summary className="small">Event log ({single.log.length})</summary>
            {/* Copy or save the log as text (user, 2026-12-14); with a filter typed, only the lines shown. */}
            <div className="row log-tools">
              <input placeholder="Filter log…" aria-label="Filter log" value={logFilter} onChange={(e) => setLogFilter(e.target.value)} />
              <span className="copy-wrap">
                <button
                  className="small"
                  title={logFilter ? 'Copy the lines shown' : 'Copy the whole log'}
                  onClick={async () => {
                    if (await copyText(logText(log, logTitle))) setLogCopied((n) => n + 1);
                  }}
                >
                  Copy
                </button>
                {logCopied > 0 && (
                  <span key={logCopied} className="copied-note">
                    Copied
                  </span>
                )}
              </span>
              <button
                className="small"
                title={logFilter ? 'Save the lines shown as a .txt file' : 'Save the whole log as a .txt file'}
                onClick={() => downloadBlob(logFileName(shownSeed ?? b.seed, single.fights.at(-1)?.enemy), new Blob([logText(log, logTitle)], { type: 'text/plain;charset=utf-8' }))}
              >
                Save .txt
              </button>
            </div>
            <div className="list mono small" style={{ maxHeight: 300 }}>
              {log.map((e, i) => (
                <div key={i} style={{ padding: '1px 6px', color: e.side === 'enemy' ? 'var(--error)' : undefined }}>
                  {logLine(e, ' ')}
                </div>
              ))}
            </div>
          </details>
        </div>
      )}
    </Panel>
  );
}

interface BuildTools {
  layouts: string[];
  heroName: (id: string | null) => string;
  gearName: (id: string) => string;
  /** Give the enemy a build, starting from my current one. */
  start: () => void;
  /** Give the enemy a build from a saved layout. */
  load: (name: string) => void;
  /** Edit it in the Build / Profile tabs. */
  edit: () => void;
}

function EnemyEditor({
  enemy,
  statuses,
  combatStats,
  onChange,
  bossFixed = false,
  buildTools,
  kindInfo,
}: {
  enemy: Inline;
  statuses: string[];
  combatStats: string[];
  onChange: (p: Partial<Inline>) => void;
  bossFixed?: boolean;
  buildTools?: BuildTools;
  /** Whether the build has player items, whether the mode is always PvP (Arena), and the kind it gets when not set. */
  kindInfo?: { playerItems: boolean; modePvp: boolean; mode: string; auto: 'monster' | 'player' };
}) {
  const num = (v: string | number) => (typeof v === 'number' ? String(v) : v);
  const abbrev = (label: string, value: string | number, key: 'hp' | 'atk' | 'block') => (
    <>
      <label>{label}</label>
      <input
        aria-label={`Enemy ${label}`}
        defaultValue={num(value)}
        onChange={(e) => ABBREV_RE.test(e.target.value.trim()) && onChange({ [key]: e.target.value.trim().toUpperCase() } as Partial<Inline>)}
        placeholder="e.g. 50M"
      />
    </>
  );
  const attacks = enemy.attacks;
  const build = enemy.build;
  const g = build?.profile.gear;
  // A player is never a boss, and monster-only settings never apply to one (user, 2026-10-18).
  const isPlayer = !!kindInfo?.modePvp || (kindInfo?.auto ?? enemyKind(enemy)) === 'player';
  const [ask, setAsk] = useState<'copy' | 'simple' | null>(null);
  return (
    <div className="hero-card" style={{ marginTop: 8 }}>
      {ask === 'copy' && buildTools && (
        <Dialog title={`Copy your build to ${enemy.name}?`} onCancel={() => setAsk(null)} actions={[{ label: 'Copy my build', kind: 'primary', onClick: () => (buildTools.start(), setAsk(null)) }]}>
          <p>{enemy.name}'s build (bag, hero, gear, pets, blessings) is replaced by a copy of yours.</p>
        </Dialog>
      )}
      {ask === 'simple' && (
        <Dialog title="Switch to simple stats?" onCancel={() => setAsk(null)} actions={[{ label: 'Remove the build', kind: 'danger', onClick: () => (onChange({ build: undefined }), setAsk(null)) }]}>
          <p>{enemy.name}'s build (bag, hero, gear, pets, blessings) is removed; it fights with the HP, ATK and attacks typed in here.</p>
        </Dialog>
      )}
      {buildTools && (
        <div className="row small" role="radiogroup" aria-label="Enemy type" style={{ marginBottom: 6 }}>
          <label>
            <input type="radio" name="enemy-kind" checked={!build} onChange={() => build && setAsk('simple')} /> Simple stats
          </label>
          <label>
            <input type="radio" name="enemy-kind" checked={!!build} onChange={() => !build && buildTools.start()} /> Full build (bag, hero, gear, pets, blessings, auras)
          </label>
        </div>
      )}
      {build && buildTools && (
        <div className="small" style={{ marginBottom: 8 }}>
          <div>
            Hero: <b>{buildTools.heroName(build.profile.active_hero)}</b> · HP {String(build.profile.basic_stats.hp)} · ATK {String(build.profile.basic_stats.atk)} · Block{' '}
            {String(build.profile.basic_stats.initial_block)} · {build.placements.length} items in the bag · {build.profile.pets.filter((p) => p.active).length} pets
          </div>
          <div className="muted">
            Gear: {[g?.weapon, g?.shield, ...(g?.rings ?? []), ...(g?.gloves ?? [])].filter((x): x is NonNullable<typeof x> => !!x).map((x) => `${buildTools.gearName(x.id)} (${x.rarity})`).join(', ') || 'none'}
          </div>
          <div className="row" style={{ marginTop: 4 }}>
            <button className="primary" onClick={buildTools.edit}>
              Edit enemy build
            </button>
            <button onClick={() => setAsk('copy')} title="Replace the enemy's build with a copy of mine">
              Copy my build
            </button>
            <select aria-label="Load one of my builds as the enemy" value="" onChange={(e) => e.target.value && buildTools.load(e.target.value)}>
              <option value="">Load one of my builds…</option>
              {buildTools.layouts.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </div>
          <div className="muted">HP, ATK, Block and attacks come from the build.{!isPlayer && ' The resistances, immunities and starting statuses below still apply.'}</div>
        </div>
      )}
      <div className="form-grid" style={{ gridTemplateColumns: '110px 1fr' }}>
        <label>Name</label>
        <input aria-label="Enemy name" value={enemy.name} onChange={(e) => onChange({ name: e.target.value })} />
        <label>Enemy is</label>
        <select
          aria-label="Enemy is"
          title="Player = PvP: both sides' base HP and Block ×20, both berserk, Final DMG in PvP applies"
          value={kindInfo?.modePvp ? 'player' : (kindInfo?.auto ?? enemyKind(enemy))}
          onChange={(e) => onChange({ kind: e.target.value as 'monster' | 'player' })}
        >
          <option value="monster">a monster</option>
          <option value="player">a player (PvP: HP and Block ×20 for both)</option>
        </select>
        {kindInfo?.modePvp && enemy.kind === 'monster' && (
          <div className="issue warning small" style={{ gridColumn: '1 / -1' }}>
            {kindInfo.mode} is always PvP: this enemy fights as a player (HP and Block ×20 for both) even though it's set to a monster.{' '}
            <button onClick={() => onChange({ kind: undefined })}>Clear</button>
          </div>
        )}
        {!kindInfo?.modePvp && kindInfo?.playerItems && enemy.kind === 'monster' && (
          <div className="issue warning small" style={{ gridColumn: '1 / -1' }}>
            This enemy has player items but is set to a monster, so there's no PvP ×20 HP and Block.{' '}
            <button onClick={() => onChange({ kind: undefined })}>Make it a player</button>
          </div>
        )}
        {!build && abbrev('HP', enemy.hp, 'hp')}
        {!build && abbrev('ATK', enemy.atk, 'atk')}
        {!build && abbrev('Block', enemy.block, 'block')}
        {!isPlayer && (
          <>
            <label>DMG reduction %</label>
            <NumInput aria-label="Enemy damage reduction" value={enemy.damage_reduction} onChange={(e) => onChange({ damage_reduction: Number(e.target.value) || 0 })} />
          </>
        )}
        {!bossFixed && !isPlayer && (
          <>
            <label>Boss</label>
            <input type="checkbox" checked={enemy.boss} onChange={(e) => onChange({ boss: e.target.checked })} style={{ justifySelf: 'start' }} />
          </>
        )}
        <label>Berserk</label>
        <input
          type="checkbox"
          aria-label="Enemy berserks"
          title="Goes berserk from 10 s (off = Short Time Limit)"
          checked={enemy.berserk !== false && !enemy.traits.includes('short_time_limit')}
          onChange={(e) => onChange({ berserk: e.target.checked, traits: enemy.traits.filter((t) => t !== 'short_time_limit') })}
          style={{ justifySelf: 'start' }}
        />
      </div>
      {!build && <h3>Attacks</h3>}
      {!build && attacks.map((a, i) => {
        const setA = (patch: Partial<(typeof attacks)[number]>) => onChange({ attacks: attacks.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
        const onHit = a.on_hit ?? [];
        const setHit = (k: number, patch: Partial<(typeof onHit)[number]>) => setA({ on_hit: onHit.map((x, j) => (j === k ? { ...x, ...patch } : x)) });
        return (
          <div key={i} className="attack-card small">
            <div className="attack-line">
              <label>
                DMG <input aria-label="Attack damage" defaultValue={num(a.damage)} style={{ width: 70 }} onChange={(e) => ABBREV_RE.test(e.target.value.trim()) && setA({ damage: e.target.value.trim().toUpperCase() })} />
              </label>
              <label>
                every <NumInput step="0.1" aria-label="Attack cooldown" value={a.cooldown} style={{ width: 56 }} onChange={(e) => setA({ cooldown: Math.max(0.1, Number(e.target.value) || 0.1) })} /> s
              </label>
              <label>
                acc <NumInput aria-label="Attack accuracy" value={a.accuracy} style={{ width: 56 }} onChange={(e) => setA({ accuracy: Number(e.target.value) || 0 })} /> %
              </label>
              <label>
                × <NumInput min={1} aria-label="Attack hits" value={a.hits} style={{ width: 44 }} onChange={(e) => setA({ hits: Math.max(1, Number(e.target.value) || 1) })} /> hits
              </label>
              <label>
                crit <NumInput aria-label="Attack crit" value={a.crit_chance} style={{ width: 50 }} onChange={(e) => setA({ crit_chance: Number(e.target.value) || 0 })} /> %
              </label>
              <button className="small" aria-label="Remove attack" onClick={() => onChange({ attacks: attacks.filter((_, j) => j !== i) })}>
                ✕
              </button>
            </div>
            <div className="attack-line">
              <span className="muted">On hit:</span>
              {onHit.map((st, k) => (
                <span key={k} className="on-hit">
                  <select aria-label="On-hit who" value={st.self ? 'self' : 'foe'} onChange={(e) => setHit(k, { self: e.target.value === 'self' ? true : undefined })}>
                    <option value="foe">inflict on me</option>
                    <option value="self">it gains</option>
                  </select>
                  <NumInput min={1} aria-label="On-hit stacks" value={st.stacks} style={{ width: 52 }} onChange={(e) => setHit(k, { stacks: Math.max(1, Number(e.target.value) || 1) })} />
                  <select aria-label="On-hit status" value={st.status} onChange={(e) => setHit(k, { status: e.target.value })}>
                    {statuses.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                  for
                  <NumInput
                    min={0}
                    step="0.5"
                    aria-label="On-hit duration"
                    placeholder="—"
                    title="Seconds it lasts (empty: as long as the status lasts by itself)"
                    value={st.duration_s ?? ''}
                    style={{ width: 52 }}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setHit(k, { duration_s: e.target.value === '' || !(v > 0) ? undefined : v });
                    }}
                  />
                  s
                  <button className="small" aria-label="Remove on-hit status" onClick={() => setA({ on_hit: onHit.filter((_, j) => j !== k) })}>
                    ✕
                  </button>
                </span>
              ))}
              <button className="small" onClick={() => setA({ on_hit: [...onHit, { status: statuses.includes('burn') ? 'burn' : (statuses[0] ?? 'burn'), stacks: 1 }] })}>
                + status
              </button>
            </div>
          </div>
        );
      })}
      {!build && <button onClick={() => onChange({ attacks: [...attacks, { damage: '100K', cooldown: 2, accuracy: 85, hits: 1, crit_chance: 0, on_hit: [] }] })}>Add attack</button>}
      {!isPlayer && (
        <>
      <h3>Starting statuses</h3>
      {enemy.starting_statuses.map((s, i) => (
        <div key={i} className="row small" style={{ marginBottom: 4 }}>
          <select value={s.status} aria-label="Status" onChange={(e) => onChange({ starting_statuses: enemy.starting_statuses.map((x, j) => (j === i ? { ...x, status: e.target.value } : x)) })}>
            {statuses.map((st) => (
              <option key={st}>{st}</option>
            ))}
          </select>
          <NumInput min={1} aria-label="Stacks" value={s.stacks} style={{ width: 60 }} onChange={(e) => onChange({ starting_statuses: enemy.starting_statuses.map((x, j) => (j === i ? { ...x, stacks: Math.max(1, Number(e.target.value) || 1) } : x)) })} />
          <button aria-label="Remove status" onClick={() => onChange({ starting_statuses: enemy.starting_statuses.filter((_, j) => j !== i) })}>
            ✕
          </button>
        </div>
      ))}
      <button onClick={() => onChange({ starting_statuses: [...enemy.starting_statuses, { status: statuses[0] ?? 'dodge', stacks: 10 }] })}>Add status</button>
      <h3>Resistances, reductions and vulnerabilities (%)</h3>
      {(['resistances', 'vulnerabilities'] as const).flatMap((field) =>
        Object.entries(enemy[field]).map(([k, v]) => (
          <div key={`${field}${k}`} className="row small" style={{ marginBottom: 4 }}>
            <span style={{ minWidth: 180 }}>{k}</span>
            <NumInput
              aria-label={k}
              value={v}
              style={{ width: 70 }}
              onChange={(e) => onChange({ [field]: { ...enemy[field], [k]: Number(e.target.value) || 0 } } as Partial<Inline>)}
            />
            <button
              aria-label={`Remove ${k}`}
              onClick={() => {
                const next = { ...enemy[field] };
                delete next[k];
                onChange({ [field]: next } as Partial<Inline>);
              }}
            >
              ✕
            </button>
          </div>
        )),
      )}
      <select
        aria-label="Add combat stat"
        value=""
        onChange={(e) => {
          const k = e.target.value;
          if (!k) return;
          const field = /vulnerability/.test(k) ? 'vulnerabilities' : 'resistances';
          onChange({ [field]: { ...enemy[field], [k]: 20 } } as Partial<Inline>);
        }}
      >
        <option value="">Add…</option>
        {combatStats
          .filter((s) => s !== 'dmg_reduction' && !(s in enemy.resistances) && !(s in enemy.vulnerabilities))
          .map((s) => (
            <option key={s}>{s}</option>
          ))}
      </select>
      <h3>Immunities</h3>
      <div className="row small">
        {IMMUNITIES.map((im) => (
          <label key={im}>
            <input
              type="checkbox"
              checked={enemy.immunities.includes(im)}
              onChange={(e) => onChange({ immunities: e.target.checked ? [...enemy.immunities, im] : enemy.immunities.filter((x) => x !== im) })}
            />{' '}
            {im}
          </label>
        ))}
      </div>
        </>
      )}
    </div>
  );
}

/** Buffs and debuffs on each fighter at the end (as status chips), then what each side cleansed, removed, stole, reflected and spent. */
function StatusSummary({ single, data }: { single: BattleResult; data: GameData }) {
  const side = (who: string, s: 'player' | 'enemy') => {
    const st = s === 'player' ? single.player.statuses : single.enemy.statuses;
    const m = single.statusMoves?.[s];
    const list = Object.entries(st)
      .filter(([, n]) => n > 0)
      .sort((a, b) => (data.statuses.get(a[0])?.polarity === 'buff' ? 0 : 1) - (data.statuses.get(b[0])?.polarity === 'buff' ? 0 : 1) || b[1] - a[1]);
    const moves = m
      ? ([
          ['RemoveDebuff', 'cleansed', m.cleansed, 'Stacks this side cleansed from itself'],
          ['RemoveBuff', 'removed', m.removed, 'Stacks this side removed from the other side'],
          ['RemoveBuff', 'stolen', m.stolen, 'Stacks this side stole from the other side'],
          ['Debuff', 'reflected', m.reflected, 'Debuff stacks this side reflected back'],
        ] as const).filter(([, , n]) => n > 0)
      : [];
    const spent = Object.entries(m?.spent ?? {}).filter(([, n]) => n > 0);
    return (
      <div className="end-card" key={s}>
        <div className="chip-label">{who} at the end</div>
        <div className="chips">
          {list.length ? list.map(([id, n]) => <StatusChip key={id} data={data} id={id} stacks={n} />) : <span className="muted small">no buffs or debuffs</span>}
        </div>
        {(moves.length > 0 || spent.length > 0) && (
          <div className="chips" style={{ marginTop: 6 }}>
            {moves.map(([icon, label, n, title]) => (
              <span key={label} className="chip" title={title}>
                <Thumb src={statusIcon(icon)} size={16} />
                <b>{fmtStacks(n)}</b>
                <span>{label}</span>
              </span>
            ))}
            {spent.map(([id, n]) => (
              <span key={id} className="chip" title="Stacks used up as a cost (Spiral Spear's lethal save, Instant Freeze's Stun)">
                <StatusIcon data={data} id={id} />
                <b>{fmtStacks(n)}</b>
                <span>{data.statuses.get(id)?.name ?? id} spent</span>
              </span>
            ))}
          </div>
        )}
      </div>
    );
  };
  return (
    <div className="end-cards" aria-label="Buffs and debuffs">
      {side('Me', 'player')}
      {side(single.fights.at(-1)?.enemy ?? 'Enemy', 'enemy')}
    </div>
  );
}
