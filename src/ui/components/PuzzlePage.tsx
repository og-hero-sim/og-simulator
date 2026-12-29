/**
 * Placement puzzles (players' idea, 2026-12-29): a bag of items in random spots; move and turn them to deal the most
 * damage to the target dummy, or to beat an opponent. Optimize plays the same bag, and its result counts as 100.
 * Today's puzzle is the same for everyone; its code goes to Discord, where the bot scores it again for the leaderboard.
 */
import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { battleStartStats } from '../../engine/combat/battle';
import { buildSynergyReport } from '../../engine/effects/synergy';
import type { GameData } from '../../engine/loader';
import { buildLoadout } from '../../engine/loadout';
import type { LayoutData } from '../../engine/model';
import { formatShown } from '../../engine/numbers';
import { dailySeed, dayOf, decodePuzzle, encodePuzzle, puzzleCheck } from '../../engine/placement/code';
import { type Puzzle, makePuzzle } from '../../engine/placement/puzzle';
import { PUZZLE_FIGHTS, optimizePuzzle, puzzleEnemy, puzzleMode, puzzleScore, resultOf } from '../../engine/placement/score';
import { freshSeed } from '../../engine/rng';
import { aggregateStats } from '../../engine/stats';
import { validateLoadout } from '../../engine/validate';
import { assetUrl, classIcon, copyIcon, navIcon } from '../assets';
import { type DragItem, useDragLook } from '../drag';
import { keyOnSelected, landing, lookOf } from '../state/bagEdit';
import type { KeyAction, UiLayout } from '../state/layoutOps';
import { readPuzzle, savePuzzle, today } from '../state/puzzles';
import { itemLook, itemWorth } from '../state/worth';
import { useMedia } from '../useMedia';
import { driveOptimizer } from '../workers/drive';
import { enginePool } from '../workers/pool';
import { BASE_SIZE, BIG_SIZE, BagGrid, marginFor, setCellSize, useCellSize } from './BagGrid';
import { BagPreview } from './BagPreview';
import { BuildPreview } from './BuildPreview';
import { copyText } from './CodeDialogs';
import { Dialog } from './Dialog';
import { ItemDrawer } from './ItemDrawer';
import { Panel } from './Panel';
import { versionText } from './Sidebar';

type Placement = LayoutData['placements'][number];
type Placed = Placement[];
interface Fought {
  result: number;
  wins: number;
}
interface Result {
  /** Damage or match score (placement/score.ts). */
  result: number;
  /** Beating an opponent: how often, 0 to 1. */
  wins: number;
  placements: Placement[];
}

const shape = (ps: readonly Placement[]) => ps.map((p) => `${p.x},${p.y},${p.rotation}`).join(' ');
const randomSeed = () => `r-${freshSeed().toString(36)}`;

/** The puzzle a link opens: a seed, today's ("daily"), or somebody's arrangement (a code). */
function opened(data: GameData, link: string | null): { seed: string; shown?: Placement[]; note?: string } {
  const now = dailySeed(today());
  if (!link || link === 'daily') return { seed: now };
  if (!/^ogp1\./i.test(link)) return { seed: link };
  const read = decodePuzzle(data, link);
  return read.ok ? { seed: read.puzzle.seed, shown: read.placements } : { seed: now, note: 'That arrangement is from another version of the game data, so here is today\'s puzzle.' };
}

export function PuzzlePage({ data, say, link = null }: { data: GameData; say: (text: string, error?: boolean) => void; link?: string | null }) {
  const [first] = useState(() => opened(data, link));
  const [seed, setSeed] = useState(first.seed);
  useEffect(() => {
    if (first.note) say(first.note, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const puzzle = useMemo(() => makePuzzle(data, seed), [data, seed]);
  return <Play key={seed} data={data} puzzle={puzzle} shown={seed === first.seed ? first.shown : undefined} onSeed={setSeed} say={say} />;
}

function Play({ data, puzzle, shown, onSeed, say }: { data: GameData; puzzle: Puzzle; shown?: Placement[]; onSeed: (seed: string) => void; say: (text: string, error?: boolean) => void }) {
  const dealt = puzzle.layout.placements;
  const day = dayOf(puzzle.seed);
  const check = useMemo(() => puzzleCheck(data, puzzle), [data, puzzle]);
  const saved = useMemo(() => readPuzzle(puzzle.seed, check), [puzzle, check]);
  const [placements, setPlacements] = useState<Placement[]>(shown ?? saved?.now ?? dealt);
  const [past, setPast] = useState<Placement[][]>([]);
  const [best, setBest] = useState<Result | null>(saved?.best ?? null);
  const [par, setPar] = useState<Result | null>(saved?.par ?? null);
  const [progress, setProgress] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  /** Arrangements fought so far, by shape. */
  const [fought, setFought] = useState<ReadonlyMap<string, Fought>>(new Map());
  const [showOpponent, setShowOpponent] = useState(false);

  const loadout = useMemo(() => buildLoadout(data, puzzle.profile, { ...puzzle.layout, placements }), [data, puzzle, placements]);
  const issues = useMemo(() => validateLoadout(loadout, null).filter((i) => i.level === 'error'), [loadout]);
  const fits = loadout.layout.issues.length === 0 && !issues.length;
  const enemy = useMemo(() => puzzleEnemy(data, puzzle), [data, puzzle]);
  const opponent = useMemo(() => (puzzle.opponent ? buildLoadout(data, puzzle.opponent.profile, puzzle.opponent.layout) : null), [data, puzzle]);

  useEffect(() => savePuzzle(puzzle.seed, { check, now: placements, best: best ?? undefined, par: par ?? undefined }), [puzzle, check, placements, best, par]);

  const fight = useCallback(
    async (ps: Placed): Promise<Fought> => {
      const r = await enginePool().monteCarlo(buildLoadout(data, puzzle.profile, { ...puzzle.layout, placements: ps }), enemy, PUZZLE_FIGHTS, { mode: puzzleMode(puzzle), seed: 1000 });
      return { result: resultOf(puzzle, r), wins: r.winRate };
    },
    [data, puzzle, enemy],
  );
  const note = useCallback((ps: Placed, d: Fought) => setFought((m) => new Map(m).set(shape(ps), d)), []);

  // The bag as dealt, and Optimize's go at it.
  useEffect(() => {
    let gone = false;
    const failed = (e: Error) => !gone && say(`Couldn't score this puzzle: ${e.message}`, true);
    void fight(dealt).then((d) => !gone && note(dealt, d), failed);
    if (!par) {
      const pool = enginePool();
      const key = pool.startOptimize({ opponents: [{ enemy }], opts: { mode: puzzleMode(puzzle) } });
      driveOptimizer(optimizePuzzle(data, puzzle), (req) => pool.battles(key, req), {
        shouldStop: () => gone,
        onProgress: (p) => !gone && setProgress(p.battles / Math.max(1, p.totalBattles)),
        onDone: (r) => void fight(r.best.placements).then((d) => !gone && setPar({ ...d, placements: r.best.placements }), failed),
        onError: failed,
      });
    }
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [puzzle]);

  // Every arrangement that fits is fought a moment after the last change.
  const mine = fought.get(shape(placements));
  useEffect(() => {
    if (!fits || mine !== undefined) return;
    let gone = false;
    const t = setTimeout(() => void fight(placements).then((d) => !gone && note(placements, d), () => {}), 250);
    return () => {
      gone = true;
      clearTimeout(t);
    };
  }, [placements, fits, mine, fight, note]);
  // Only what I made counts as my best: not the bag as dealt, somebody's shared one or Optimize's.
  const notMine = useMemo(() => new Set([shape(dealt), ...(shown ? [shape(shown)] : []), ...(par ? [shape(par.placements)] : [])]), [dealt, shown, par]);
  useEffect(() => {
    if (fits && mine !== undefined && par && !notMine.has(shape(placements)) && mine.result > (best?.result ?? -Infinity)) setBest({ ...mine, placements });
  }, [fits, mine, par, placements, best, notMine]);

  const change = (next: Placement[]) => {
    if (shape(next) === shape(placements)) return;
    setPast((p) => [...p.slice(-99), placements]);
    setPlacements(next);
  };
  const undo = () => {
    const last = past.at(-1);
    if (!last) return;
    setPast(past.slice(0, -1));
    setPlacements(last);
  };
  const undoRef = useRef(undo);
  undoRef.current = undo;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 'z') return;
      e.preventDefault();
      undoRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const onKey = (action: KeyAction) => {
    if (!selected || action === 'remove') return; // every item stays
    const r = keyOnSelected({ placements } as UiLayout, loadout, selected, action);
    if (!r) return;
    setSelected(r.selected);
    if (r.layout) change(r.layout.placements);
  };
  const onDrop = (d: DragItem, x: number, y: number) => {
    const at = d.kind === 'placed' ? landing(loadout, d, x, y) : null;
    if (!at) return;
    setSelected(d.id);
    change(placements.map((p) => (p.id === d.id ? { ...p, x: at.x, y: at.y, rotation: d.rotation } : p)));
  };
  useDragLook('puzzle', (d) => lookOf(loadout, d));

  // The bag is as big as its box allows.
  const box = useRef<HTMLDivElement>(null);
  const phone = useMedia('(max-width: 820px)');
  useCellSize();
  const margin = marginFor(loadout.bag.width, loadout.bag.height, [...loadout.layout.items.values()].flatMap((i) => i.cells));
  const across = loadout.bag.width + 2 * margin;
  const down = loadout.bag.height + 2 * margin;
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || phone) return;
    const owner = {};
    const fit = () => setCellSize(el.clientWidth && el.clientHeight ? Math.max(24, Math.min(el.clientWidth / across, el.clientHeight / down)) : BASE_SIZE, owner, BIG_SIZE);
    fit();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      setCellSize(null, owner);
    };
  }, [phone, across, down]);

  const stats = useMemo(() => aggregateStats(loadout), [loadout]);
  const synergy = useMemo(() => buildSynergyReport(loadout), [loadout]);
  const startStats = useMemo(() => battleStartStats(loadout, enemy[0]!), [loadout, enemy]);
  const card = selected ?? hovered;
  const cardStats = card ? stats.items.get(card) : undefined;

  const hero = data.heroes.get(puzzle.layout.hero!)!;
  // The weapon's artifact and the pets of a strong build that has them.
  const { gear, artifacts, pets } = puzzle.profile;
  const brought = [
    ...artifacts.flatMap((a) => (a.id === gear.weapon?.id ? [{ ...data.gear.get(a.id)?.artifact, stars: a.stars, text: '' }] : [])),
    ...pets.map((p) => ({ ...data.pets.get(p.id), stars: p.stars, text: data.pets.get(p.id)?.spawns.length ? '. Its items go in the cells you leave empty.' : '' })),
  ].flatMap((b) => (b.name && b.icon ? [{ name: b.name, icon: b.icon, title: `${b.name} ${b.stars}★${b.text}` }] : []));
  const score = (d: Fought | undefined | null) => (!d || !par ? null : puzzleScore(puzzle, d.result, par.result));
  const now = fits ? score(mine) : null;
  const rows: { label: string; at: Fought | undefined | null; tone: string; go?: () => void; title?: string }[] = [
    { label: 'As dealt', at: fought.get(shape(dealt)), tone: 'dealt', go: () => change(dealt), title: 'Put everything back as it was dealt' },
    { label: 'Optimize', at: par, tone: 'par', ...(day || !par ? {} : { go: () => change(par.placements), title: "Show Optimize's arrangement" }) },
    { label: 'My best', at: best, tone: 'best', ...(best ? { go: () => change(best.placements), title: 'Back to my best arrangement' } : {}) },
  ];
  const top = Math.max(100, now ?? 0, ...rows.map((r) => score(r.at) ?? 0));
  const bar = (v: number | null): CSSProperties => ({ width: `${v === null ? 0 : (v / top) * 100}%` });
  const entry = best;
  const won = puzzle.goal === 'win';
  const inWords = (f: Fought) => (won ? `Wins ${Math.round(f.wins * 100)}% of ${PUZZLE_FIGHTS} fights` : `${formatShown(f.result)} damage in 30 s (average of ${PUZZLE_FIGHTS} fights)`);
  const copyEntry = async () => {
    if (!entry) return;
    const ok = await copyText(encodePuzzle(data, puzzle, entry.placements));
    say(ok ? 'Copied your best arrangement. Send it on Discord with /submit.' : "Couldn't copy: the browser doesn't allow it here.", !ok);
  };

  return (
    <div className="main puzzle fit-page">
      {showOpponent && opponent && puzzle.opponent && (
        <Dialog title={puzzle.opponent.name} onCancel={() => setShowOpponent(false)} actions={[]} cancelLabel="Close" className="build-preview-dialog">
          <BuildPreview loadout={opponent} />
        </Dialog>
      )}
      <div className="puzzle-side">
        <Panel title="Placement puzzle">
          <div className="tabs" role="tablist" aria-label="Which puzzle">
            <button role="tab" aria-selected={day === today()} className={day === today() ? 'active' : ''} onClick={() => onSeed(dailySeed(today()))}>
              Today's
            </button>
            <button role="tab" aria-selected={!day} className={day ? '' : 'active'} title="A new random puzzle" onClick={() => onSeed(randomSeed())}>
              <img src={navIcon('puzzle')} alt="" /> Random
            </button>
          </div>
          <div className="puzzle-hero">
            <img src={hero.icon ? assetUrl(hero.icon) : classIcon(hero.class)} alt="" />
            <div>
              <b>{hero.name}</b>
              <div className="small muted">{day ? versionText(day) : 'Random puzzle'}</div>
            </div>
            {brought.length > 0 && (
              <div className="puzzle-brought">
                {brought.map((b) => (
                  <img key={b.name} src={assetUrl(b.icon)} alt={b.name} title={b.title} />
                ))}
              </div>
            )}
            <div className={`puzzle-score${now !== null && now >= 100 ? ' beat' : ''}`} aria-label="My score" title={mine && inWords(mine)}>
              {!fits ? <span className="small">Doesn't fit</span> : now === null ? '…' : now.toFixed(1)}
            </div>
          </div>
          <div className="puzzle-bar now" aria-hidden="true">
            <div style={bar(now)} />
          </div>
          <div className="puzzle-goal">
            {opponent && puzzle.opponent ? (
              <button className="puzzle-foe" title="See the opponent's build" onClick={() => setShowOpponent(true)}>
                <BagPreview loadout={opponent} cell={11} />
                <span>
                  <span className="small muted">Beat</span>
                  <b>{puzzle.opponent.name}</b>
                  <span className="small muted">{mine && fits ? `Wins ${Math.round(mine.wins * 100)}%` : '…'}</span>
                </span>
              </button>
            ) : (
              <div className="puzzle-foe">
                <img src={navIcon('testing')} alt="" />
                <span>
                  <span className="small muted">Most damage to the</span>
                  <b>Target dummy</b>
                  <span className="small muted">{mine && fits ? `${formatShown(mine.result)} in 30 s` : '…'}</span>
                </span>
              </div>
            )}
          </div>
          <ul className="puzzle-rows" aria-label="Scores">
            {rows.map((r) => {
              const v = score(r.at);
              return (
                <li key={r.label}>
                  <button className="puzzle-row" disabled={!r.go} title={r.title} onClick={r.go}>
                    <span className="small muted">{r.label}</span>
                    <b>{v === null ? (r.label === 'My best' ? '-' : '…') : v.toFixed(1)}</b>
                    <span className={`puzzle-bar ${r.tone}`} aria-hidden="true">
                      <span style={r.label === 'Optimize' && !par ? { width: `${progress * 100}%`, opacity: 0.4 } : bar(v)} />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="puzzle-actions">
            <button disabled={!past.length} onClick={undo} title="Undo the last change (Ctrl+Z)">
              Undo
            </button>
            <button className="primary" disabled={!entry} onClick={() => void copyEntry()} title={entry ? 'Copies a code to send on Discord with /submit' : 'Move something first'}>
              <img src={copyIcon()} alt="" /> Copy my best for Discord
            </button>
          </div>
        </Panel>
        {cardStats && card && (
          <Panel title="Item" className="item-panel has-item" style={{ ['--rc' as string]: itemLook(loadout, card)?.color } as CSSProperties}>
            <div className="item-dock">
              <ItemDrawer
                s={cardStats}
                syn={synergy.get(card)}
                start={startStats?.get(card)}
                names={(id) => stats.items.get(id)?.name ?? id}
                image={(loadout.layout.items.get(card)?.def as { image?: string } | undefined)?.image}
                worth={itemWorth(loadout, card)}
                look={itemLook(loadout, card)}
                items={data.items}
                docked
              />
            </div>
          </Panel>
        )}
      </div>
      <div className="panel puzzle-bag">
        <div className="puzzle-bag-room" ref={box} onDragStart={(e) => e.preventDefault()}>
          <BagGrid
            sized={!phone}
            loadout={loadout}
            issues={issues}
            selected={selected}
            hovered={hovered}
            maskEdit={false}
            scope="puzzle"
            onSelect={setSelected}
            onRotate={() => onKey('rotate')}
            onHover={setHovered}
            onToggleMask={() => {}}
            onDrop={onDrop}
            dropTarget={(d, x, y) => landing(loadout, d, x, y)}
            onKey={onKey}
          />
        </div>
        {phone && selected && (
          <div className="row puzzle-turn">
            <button onClick={() => onKey('rotate')}>Rotate</button>
          </div>
        )}
      </div>
    </div>
  );
}
