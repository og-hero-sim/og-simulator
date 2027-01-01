/**
 * Placement puzzles (players' idea, 2026-12-29): a hero, a bag and a storage full of items; put them all in the bag to deal the most
 * damage to the target dummy, or to beat an opponent. Optimize plays the same bag, and its result counts as 100.
 * Today's puzzle is the same for everyone; its code goes to Discord, where the bot scores it again for the leaderboard.
 */
import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { battleStartStats } from '../../engine/combat/battle';
import type { MonteCarloResult } from '../../engine/combat/montecarlo';
import { isSpawnItem } from '../../engine/combat/setup';
import { type Slot, enhancerOf, toggleEnhancedCell } from '../../engine/enhanced';
import { buildSynergyReport } from '../../engine/effects/synergy';
import type { GameData } from '../../engine/loader';
import { type Loadout, buildLoadout } from '../../engine/loadout';
import type { LayoutData } from '../../engine/model';
import { formatShown } from '../../engine/numbers';
import { dailySeed, dayOf, decodePuzzle, encodePuzzle, puzzleCheck } from '../../engine/placement/code';
import { type Puzzle, makePuzzle } from '../../engine/placement/puzzle';
import { PUZZLE_FIGHTS, SLOT_FIGHTS, optimizePuzzle, puzzleEnemy, puzzleMode, puzzleScore, resultOf, slotsFor } from '../../engine/placement/score';
import { freshSeed } from '../../engine/rng';
import { aggregateStats } from '../../engine/stats';
import { validateLoadout } from '../../engine/validate';
import type { ArenaEntry } from '../../engine/arena/league';
import { assetUrl, classIcon, copyIcon, navIcon } from '../assets';
import { RemoveOverlay, useDragOff } from './DragOff';
import { type DragItem, useDragLook } from '../drag';
import { dropInBag, keyOnSelected, landing, lookOf } from '../state/bagEdit';
import { type KeyAction, type UiLayout, toStorage, updateStored } from '../state/layoutOps';
import { STORAGE_COLS, allStored, freeSpot } from '../state/puzzleStorage';
import { withSpawns } from '../state/puzzleBag';
import { arrangementFromCode, puzzleBuildCode } from '../state/puzzleCodes';
import { readPuzzle, savePuzzle, today } from '../state/puzzles';
import { itemLook, itemWorth } from '../state/worth';
import { canAnimate } from '../leaving';
import { useMedia } from '../useMedia';
import { driveOptimizer } from '../workers/drive';
import { enginePool } from '../workers/pool';
import { BASE_SIZE, BIG_SIZE, BagGrid, MARGIN, setCellSize, useCellSize } from './BagGrid';
import { ArenaPage } from './ArenaPage';
import { BagPreview } from './BagPreview';
import { BestBuilds } from './BestBuilds';
import { BuildLadder } from './BuildLadder';
import { BuildPreview } from './BuildPreview';
import { ExportCodeDialog, ImportCodeDialog, copyText } from './CodeDialogs';
import { runBattle } from '../../engine/combat/battle';
import { BattlePicker } from './BattlePicker';
import { Dialog } from './Dialog';
import { ItemDrawer } from './ItemDrawer';
import { Panel } from './Panel';
import { CheckButton } from './CheckButton';
import { PuzzleBreakdown } from './PuzzleBreakdown';
import { versionText } from './Sidebar';
import { SlotsButton } from './SlotsButton';
import { Storage, storedView } from './Storage';

type Placement = LayoutData['placements'][number];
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
  /** Enhanced slots (Venom, Cecilia). */
  slots?: Slot[];
}
/** What's judged: the items' spots and the enhanced slots. */
type Arranged = Pick<Result, 'placements' | 'slots'>;

const shape = ({ placements, slots }: Arranged) => [...placements.map((p) => `${p.id}:${p.x},${p.y},${p.rotation}`), ...(slots ?? []).map((c) => `+${c.x},${c.y}`)].join(' ');
const randomSeed = () => `r-${freshSeed().toString(36)}`;

/** The puzzle a link opens: a seed, today's ("daily"), or somebody's arrangement (a code). */
function opened(data: GameData, link: string | null): { seed: string; shown?: Arranged; note?: string } {
  const now = dailySeed(today());
  if (!link || link === 'daily') return { seed: now };
  if (!/^ogp1\./i.test(link)) return { seed: link };
  const read = decodePuzzle(data, link);
  return read.ok ? { seed: read.puzzle.seed, shown: read } : { seed: now, note: 'That arrangement is from another version of the game data, so here is today\'s puzzle.' };
}

/** Which puzzles the page shows; a link picks it ("arena", "best", "ladder", a seed or a code). */
type Kind = 'placement' | 'arena' | 'best' | 'ladder';
const KIND_KEY = 'og-sim/puzzle-kind';
const KINDS: { id: Kind; name: string; title: string }[] = [
  { id: 'arena', name: 'Arena puzzle', title: 'Draft a build that beats the target and the rest of its league' },
  { id: 'placement', name: 'Random puzzle', title: 'Put the items you get in the bag as well as you can' },
  { id: 'best', name: 'Best builds', title: 'The best build of every arena league' },
  { id: 'ladder', name: 'Build ladder', title: 'Top arena builds, ranked by fighting each other round the clock' },
];
function firstKind(link: string | null): Kind {
  if (link) return link === 'best' || link === 'ladder' ? link : /^(arena|og[al]1\.)/i.test(link) ? 'arena' : 'placement';
  try {
    const k = localStorage.getItem(KIND_KEY);
    return KINDS.find((x) => x.id === k)?.id ?? 'arena';
  } catch {
    return 'arena';
  }
}

export function PuzzlePage({ data, say, link = null }: { data: GameData; say: (text: string, error?: boolean | 'brief') => void; link?: string | null }) {
  const [kind, setKind] = useState<Kind>(() => firstKind(link));
  /** A build opened from Best builds or the ladder, and how many were (each opens fresh). */
  const [tryOut, setTryOut] = useState<{ league: string; entry: ArenaEntry; n: number } | null>(null);
  const show = (k: Kind) => {
    setKind(k);
    try {
      localStorage.setItem(KIND_KEY, k);
    } catch {
      /* a convenience only */
    }
  };
  const tryIt = (league: string, entry: ArenaEntry) => (setTryOut({ league, entry, n: (tryOut?.n ?? 0) + 1 }), show('arena'));
  const forThis = firstKind(link) === kind ? link : null;
  // The page itself first, the puzzle right after it: building the puzzle took a slow computer half a second, and the
  // click on Puzzle seemed to do nothing (Discord report, 2026-12-30).
  const [ready, setReady] = useState(() => !canAnimate());
  useEffect(() => {
    if (ready) return;
    let next = requestAnimationFrame(() => (next = requestAnimationFrame(() => setReady(true))));
    return () => cancelAnimationFrame(next);
  }, [ready]);
  return (
    <div className="main puzzle fit-page">
      <div className="tabs puzzle-kinds" role="tablist" aria-label="Puzzles">
        {KINDS.map((k) => (
          <button key={k.id} role="tab" aria-selected={k.id === kind} className={k.id === kind ? 'active' : ''} title={k.title} onClick={() => (setTryOut(null), show(k.id))}>
            {k.name}
          </button>
        ))}
      </div>
      {ready && kind === 'placement' && <PlacementPuzzle data={data} say={say} link={forThis} />}
      {ready && kind === 'arena' && <ArenaPage key={tryOut?.n ?? 0} data={data} say={say} link={tryOut ? null : forThis} tryOut={tryOut} />}
      {ready && kind === 'best' && <BestBuilds data={data} say={say} onTry={tryIt} />}
      {ready && kind === 'ladder' && <BuildLadder data={data} onTry={tryIt} />}
    </div>
  );
}

function PlacementPuzzle({ data, say, link = null }: { data: GameData; say: (text: string, error?: boolean | 'brief') => void; link?: string | null }) {
  const [first] = useState(() => opened(data, link));
  const [seed, setSeed] = useState(first.seed);
  useEffect(() => {
    if (first.note) say(first.note, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const puzzle = useMemo(() => makePuzzle(data, seed), [data, seed]);
  return <Play key={seed} data={data} puzzle={puzzle} shown={seed === first.seed ? first.shown : undefined} onSeed={setSeed} say={say} />;
}

function Play({ data, puzzle, shown, onSeed, say }: { data: GameData; puzzle: Puzzle; shown?: Arranged; onSeed: (seed: string) => void; say: (text: string, error?: boolean | 'brief') => void }) {
  const dealt = puzzle.layout.placements;
  const day = dayOf(puzzle.seed);
  const check = useMemo(() => puzzleCheck(data, puzzle), [data, puzzle]);
  const saved = useMemo(() => readPuzzle(puzzle.seed, check), [puzzle, check]);
  const start = useMemo(() => allStored(data, dealt), [data, dealt]);
  /** An arrangement of every item, or none of them placed. */
  const layoutOf = ({ placements: ps, slots }: Arranged, storage?: UiLayout['storage']) => withSpawns(data, puzzle.profile, { ...puzzle.layout, placements: [...ps], ...(slots?.length ? { enhanced_cells: slots } : {}), ...(storage?.length ? { storage } : {}) });
  const [layout, setLayout] = useState<UiLayout>(() => (shown ? layoutOf(shown) : saved ? layoutOf({ placements: saved.now, slots: saved.slots }, saved.stored) : layoutOf({ placements: [] }, start.stored)));
  const stored = useMemo(() => layout.storage ?? [], [layout]);
  // In the order dealt, whatever was placed first: that's how a code and the bot have them.
  const placements = useMemo(() => [...dealt.flatMap((d) => layout.placements.find((p) => p.id === d.id) ?? []), ...layout.placements.filter((p) => isSpawnItem(data, p.item))], [data, dealt, layout]);
  const placed = placements.length - layout.placements.filter((p) => isSpawnItem(data, p.item)).length;
  /** Still to be placed: the pets' items don't have to be. */
  const missing = dealt.length - placed;
  const slots = layout.enhanced_cells;
  const now = useMemo<Arranged>(() => ({ placements, slots }), [placements, slots]);
  const [marking, setMarking] = useState(false);
  const [past, setPast] = useState<UiLayout[]>([]);
  const [best, setBest] = useState<Result | null>(saved?.best ?? null);
  // Results from another number of fights don't compare: my best is fought again, Optimize searches again.
  const [redo, setRedo] = useState(saved && saved.fights !== PUZZLE_FIGHTS ? (saved.best ?? null) : null);
  const [par, setPar] = useState<Result | null>(saved?.fights === PUZZLE_FIGHTS ? (saved.par ?? null) : null);
  const [progress, setProgress] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  /** Arrangements fought so far, by shape. */
  const [fought, setFought] = useState<ReadonlyMap<string, Fought>>(new Map());
  /** The last fights shown in the breakdown, and of which arrangement: also of a bag that's still missing items. */
  const [seen, setSeen] = useState<{ key: string; r: MonteCarloResult; loadout: Loadout } | null>(null);
  const [showOpponent, setShowOpponent] = useState(false);
  const [showFights, setShowFights] = useState(false);
  /** The build being exported (mine or the opponent's), and whether Import is open. */
  const [exporting, setExporting] = useState<{ name: string; profile: Puzzle['profile']; layout: LayoutData } | null>(null);
  const [importing, setImporting] = useState(false);
  /** An item just put down: its details stay closed, so the breakdown does too. `over` until the mouse has left it. */
  const [putDown, setPutDown] = useState<{ id: string; over: boolean } | null>(null);
  /** The item a line of the breakdown points at. */
  const [pointed, setPointed] = useState<string | null>(null);

  const loadout = useMemo(() => buildLoadout(data, puzzle.profile, { ...puzzle.layout, placements, enhanced_cells: slots }), [data, puzzle, placements, slots]);
  const enhancer = useMemo(() => enhancerOf(data, puzzle.profile, puzzle.layout.hero), [data, puzzle]);
  const issues = useMemo(() => validateLoadout(loadout, null).filter((i) => i.level === 'error'), [loadout]);
  const legal = placed > 0 && loadout.layout.issues.length === 0 && !issues.length;
  /** Everything is in the bag: it gets a score. */
  const fits = !missing && legal;
  const enemy = useMemo(() => puzzleEnemy(data, puzzle), [data, puzzle]);
  const opponent = useMemo(() => (puzzle.opponent ? buildLoadout(data, puzzle.opponent.profile, puzzle.opponent.layout) : null), [data, puzzle]);

  useEffect(() => savePuzzle(puzzle.seed, { check, now: placements, slots, stored, fights: redo ? undefined : PUZZLE_FIGHTS, best: best ?? undefined, par: par ?? undefined }), [puzzle, check, placements, slots, stored, best, par, redo]);

  const fight = useCallback(
    async ({ placements: ps, slots: at }: Arranged, fights = PUZZLE_FIGHTS): Promise<Fought & { r: MonteCarloResult; loadout: Loadout }> => {
      const loadout = buildLoadout(data, puzzle.profile, { ...puzzle.layout, placements: ps, enhanced_cells: at });
      const r = await enginePool().monteCarlo(loadout, enemy, fights, { mode: puzzleMode(puzzle), seed: 1000 });
      return { result: resultOf(puzzle, r), wins: r.winRate, r, loadout };
    },
    [data, puzzle, enemy],
  );
  const note = useCallback((ps: Arranged, { r, loadout, result, wins }: Fought & { r: MonteCarloResult; loadout: Loadout }) => {
    setFought((m) => new Map(m).set(shape(ps), { result, wins }));
    setSeen({ key: shape(ps), r, loadout });
  }, []);

  // Optimize's go at it.
  useEffect(() => {
    let gone = false;
    const failed = (e: Error) => !gone && say(`Couldn't score this puzzle: ${e.message}`, true);
    if (!par) {
      const pool = enginePool();
      const key = pool.startOptimize({ opponents: [{ enemy }], opts: { mode: puzzleMode(puzzle) } });
      driveOptimizer(optimizePuzzle(data, puzzle), (req) => pool.battles(key, req), {
        shouldStop: () => gone,
        onProgress: (p) => !gone && setProgress(p.battles / Math.max(1, p.totalBattles)),
        onDone: (r) =>
          void (async () => {
            const { placements } = r.best;
            const pick = slotsFor(data, puzzle, placements);
            let s = pick.next();
            while (!s.done && !gone) s = pick.next((await Promise.all(s.value.map((slots) => fight({ placements, slots }, SLOT_FIGHTS)))).map((x) => x.result));
            if (gone || !s.done) return;
            const slots = s.value.length ? s.value : undefined;
            const { result, wins } = await fight({ placements, slots });
            if (!gone) setPar({ result, wins, placements, slots });
          })().catch(failed),
        onError: failed,
      });
    }
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [puzzle]);

  useEffect(() => {
    if (!redo) return;
    let gone = false;
    void fight(redo).then(({ result, wins }) => {
      if (gone) return;
      setBest({ ...redo, result, wins });
      setRedo(null);
    }, () => {});
    return () => {
      gone = true;
    };
  }, [redo, fight]);

  // An arrangement is fought when Check is pressed for it.
  const key = shape(now);
  const mine = fought.get(key);
  const [asked, setAsked] = useState<string | null>(null);
  const checking = legal && asked === key;
  useEffect(() => {
    if (!checking || seen?.key === key) return;
    let gone = false;
    void fight(now).then((d) => !gone && note(now, d), (e: Error) => !gone && say(`Couldn't score this puzzle: ${e.message}`, true));
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, key, checking, seen, fight, note]);
  // Only what I made counts as my best: not somebody's shared one or Optimize's.
  const notMine = useMemo(() => new Set([...[shown, par].flatMap((a) => (a ? [shape({ placements: layoutOf(a).placements, slots: a.slots })] : []))]), [shown, par]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (fits && !redo && mine !== undefined && par && !notMine.has(key) && mine.result > (best?.result ?? -Infinity)) setBest({ ...mine, ...now });
  }, [fits, mine, par, now, key, best, redo, notMine]);

  const change = (next: UiLayout) => {
    if (JSON.stringify(next) === JSON.stringify(layout)) return;
    setPast((p) => [...p.slice(-99), layout]);
    setLayout(withSpawns(data, puzzle.profile, next));
  };
  const importCode = (code: string) => {
    try {
      const { others, slots: marked, placements: ps } = arrangementFromCode(data, dealt, puzzle.layout, code);
      const has = new Set(ps.map((p) => p.id));
      change(layoutOf({ placements: ps, slots: marked?.slice(0, enhancer?.count ?? 0) }, start.stored.filter((s) => !has.has(s.id))));
      setImporting(false);
      pick(null);
      say(`Put this puzzle's items where the code has them.${others ? ` ${others} of the code's items aren't in this puzzle, so they were left out.` : ''}`);
    } catch (e) {
      say(`Couldn't import the code: ${(e as Error).message}`, true);
    }
  };
  const undo = () => {
    const last = past.at(-1);
    if (!last) return;
    setPast(past.slice(0, -1));
    setLayout(last);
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
  const pick = (id: string | null, down = false) => {
    setSelected(id);
    setPutDown(down && id ? { id, over: true } : null);
  };
  const hover = (id: string | null) => {
    setHovered(id);
    if (putDown?.over && id !== putDown.id) setPutDown({ ...putDown, over: false });
  };
  const putBack = (id: string) => {
    const placed = placements.find((p) => p.id === id);
    if (!placed) return;
    const to = freeSpot(data, stored, start.rows, placed.item, placed.rotation);
    pick(id, true);
    change(toStorage(layout, id, to.x, to.y));
  };
  useDragOff('puzzle', (d) => putBack(d.id));
  const onKey = (action: KeyAction) => {
    if (!selected) return;
    // Every item stays in the puzzle: Delete only takes one out of the bag.
    if (action === 'remove') return putBack(selected);
    const r = keyOnSelected(layout, loadout, selected, action);
    if (!r) return;
    setSelected(r.selected);
    if (r.layout) change(r.layout);
  };
  const onDrop = (d: DragItem, x: number, y: number) => {
    const at = d.kind === 'item' ? null : landing(loadout, d, x, y);
    if (!at) return;
    const r = dropInBag(layout, d, at);
    pick(r.selected, true);
    change(r.layout);
  };
  const onStore = (d: DragItem, x: number, y: number) => {
    if (d.kind === 'item') return;
    pick(d.id, true);
    change(updateStored(d.kind === 'placed' ? toStorage(layout, d.id, x, y) : layout, d.id, { x, y, rotation: d.rotation }));
  };
  useDragLook('puzzle', (d) => lookOf(loadout, d));

  // The bag and the storage are as big as their box allows: beside each other, or the storage below.
  const box = useRef<HTMLDivElement>(null);
  const phone = useMedia('(max-width: 820px)');
  const cell = useCellSize();
  const [below, setBelow] = useState(false);
  const margin = MARGIN;
  const across = loadout.bag.width + 2 * margin;
  const down = loadout.bag.height + 2 * margin;
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || phone) return;
    const owner = {};
    const fit = () => {
      if (!el.clientWidth || !el.clientHeight) return setCellSize(BASE_SIZE, owner, BIG_SIZE);
      const [w, h] = [el.clientWidth - 4, el.clientHeight - 4];
      const beside = Math.min(w / (across + STORAGE_COLS + 0.25), h / Math.max(down, start.rows + 1));
      const under = Math.min(w / Math.max(across, STORAGE_COLS), h / (down + start.rows - 0.5));
      setBelow(under > beside);
      setCellSize(Math.max(24, beside, under), owner, BIG_SIZE);
    };
    fit();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      setCellSize(null, owner);
    };
  }, [phone, across, down, start.rows]);

  // The height left under the scores for the breakdown, its title and edges taken off.
  const side = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(Infinity);
  useLayoutEffect(() => {
    const el = side.current;
    const scores = el?.firstElementChild as HTMLElement | null;
    if (!el || !scores || typeof ResizeObserver === 'undefined') return;
    const fit = () => setRoom(el.clientHeight ? el.clientHeight - scores.offsetHeight - 70 : Infinity);
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    ro.observe(scores);
    return () => ro.disconnect();
  }, []);

  // An item in the storage shows its details as it is on its own.
  const card = selected && selected !== putDown?.id ? selected : hovered && !(putDown?.over && hovered === putDown.id) ? hovered : null;
  const lone = stored.find((p) => p.id === card);
  const shownIn = useMemo(() => (lone ? buildLoadout(data, puzzle.profile, { ...puzzle.layout, placements: [{ id: lone.id, item: lone.item, x: 0, y: 0, rotation: 0, supply: false }] }) : loadout), [data, puzzle, dealt, lone, loadout]);
  const stats = useMemo(() => aggregateStats(shownIn), [shownIn]);
  const synergy = useMemo(() => buildSynergyReport(shownIn), [shownIn]);
  const startStats = useMemo(() => battleStartStats(shownIn, enemy[0]!), [shownIn, enemy]);
  const cardStats = card ? stats.items.get(card) : undefined;

  const hero = data.heroes.get(puzzle.layout.hero!)!;
  // The weapon's artifact and the pets of a strong build that has them.
  const { gear, artifacts, pets } = puzzle.profile;
  const brought = [
    ...artifacts.flatMap((a) => (a.id === gear.weapon?.id ? [{ ...data.gear.get(a.id)?.artifact, stars: a.stars, text: '' }] : [])),
    ...pets.map((p) => ({ ...data.pets.get(p.id), stars: p.stars, text: data.pets.get(p.id)?.spawns.length ? '. Its items are in the bag as shadows: move them, or put others over them.' : '' })),
  ].flatMap((b) => (b.name && b.icon ? [{ name: b.name, icon: b.icon, title: `${b.name} ${b.stars}★${b.text}` }] : []));
  const score = (d: Fought | undefined | null) => (!d || !par ? null : puzzleScore(puzzle, d.result, par.result));
  // Also while items are still missing (owner, 2026-12-30), but only a full bag can be my best or go to Discord.
  const points = legal ? score(mine) : null;
  const rows: { label: string; at: Fought | undefined | null; tone: string; go?: () => void; title?: string }[] = [
    { label: 'Optimize', at: par, tone: 'par', ...(day || !par ? {} : { go: () => change(layoutOf(par)), title: "Show Optimize's arrangement" }) },
    { label: 'My best', at: best, tone: 'best', ...(best ? { go: () => change(layoutOf(best)), title: 'Back to my best arrangement' } : {}) },
  ];
  const bagSlots = loadout.bag.mask.filter((v) => v).length;
  const top = Math.max(100, points ?? 0, ...rows.map((r) => score(r.at) ?? 0));
  const bar = (v: number | null): CSSProperties => ({ width: `${v === null ? 0 : (v / top) * 100}%` });
  const entry = best;
  const won = puzzle.goal === 'win';
  const inWords = (f: Fought) => (won ? `Wins ${Math.round(f.wins * 100)}% of ${PUZZLE_FIGHTS} fights` : `${formatShown(f.result)} damage in 30 s (average of ${PUZZLE_FIGHTS} fights)`);
  const copyEntry = async () => {
    if (!entry) return;
    const ok = await copyText(encodePuzzle(data, puzzle, entry.placements, entry.slots));
    say(ok ? 'Copied your best arrangement. Send it on Discord with /submit.' : "Couldn't copy: the browser doesn't allow it here.", !ok);
  };

  return (
    <>
      {showOpponent && opponent && puzzle.opponent && (
        <Dialog title={puzzle.opponent.name} onCancel={() => setShowOpponent(false)} actions={[{ label: 'Export', onClick: () => (setExporting(puzzle.opponent!), setShowOpponent(false)) }]} cancelLabel="Close" className="build-preview-dialog">
          <BuildPreview loadout={opponent} />
        </Dialog>
      )}
      {showFights && seen && (
        <Dialog title={puzzle.opponent?.name ?? 'Target dummy'} onCancel={() => setShowFights(false)} actions={[]} cancelLabel="Close" className="puzzle-fights-dialog">
          <BattlePicker
            data={data}
            battles={seen.r.perRun.map((f) => (won ? { won: f.winner === 'player', text: `${f.duration.toFixed(1)}s` } : { text: formatShown(f.damage) }))}
            run={(i) => runBattle(seen.loadout, enemy, { mode: puzzleMode(puzzle), seed: seen.r.perRun[i]!.seed })}
            enemy={puzzle.opponent?.name ?? 'Target dummy'}
          />
        </Dialog>
      )}
      {exporting && (
        <ExportCodeDialog title={`Export ${exporting.name}`} puzzle allowAccount makeCode={(parts, withAccount) => puzzleBuildCode(exporting.name, exporting.profile, exporting.layout, parts, withAccount)} onClose={() => setExporting(null)} />
      )}
      {importing && <ImportCodeDialog title="Import a build code" allowAccount={false} note="This puzzle's items go where the code has them. Undo brings your bag back." onImport={importCode} onClose={() => setImporting(false)} />}
      <RemoveOverlay scope="puzzle" text="Back to the storage" />
      <div className="puzzle-side" ref={side}>
        <Panel title="Random puzzle">
          <div className="tabs" role="tablist" aria-label="Which puzzle">
            <button role="tab" aria-selected={day === today()} className={day === today() ? 'active' : ''} onClick={() => onSeed(dailySeed(today()))}>
              Today's
            </button>
            <button role="tab" aria-selected={!day} className={day ? '' : 'active'} title="Another one, to practice" onClick={() => onSeed(randomSeed())}>
              <img src={navIcon('puzzle')} alt="" /> Practice
            </button>
          </div>
          <div className="puzzle-hero">
            <img src={hero.icon ? assetUrl(hero.icon) : classIcon(hero.class)} alt="" />
            <div>
              <b>{hero.name}</b>
              <div className="small muted">{day ? versionText(day) : 'Random'} · {bagSlots} slots</div>
            </div>
            {brought.length > 0 && (
              <div className="puzzle-brought">
                {brought.map((b) => (
                  <img key={b.name} src={assetUrl(b.icon)} alt={b.name} title={b.title} />
                ))}
              </div>
            )}
            <div className="puzzle-result">
              <div className={`puzzle-score${missing ? ' part' : points !== null && points >= 100 ? ' beat' : ''}`} aria-label="My score" title={mine && legal ? inWords(mine) : undefined}>
                {!placements.length ? '-' : !legal ? <span className="small">Doesn't fit</span> : points === null ? (checking ? '…' : <span className="small">-</span>) : points.toFixed(1)}
              </div>
              {missing > 0 && (
                <div className="small muted puzzle-left" title="Only a full bag counts as my best">
                  {missing} left
                </div>
              )}
            </div>
          </div>
          <div className="puzzle-test">
            <div className={`puzzle-bar now${missing ? ' part' : ''}`} aria-hidden="true">
              <div style={bar(points)} />
            </div>
            <CheckButton can={legal} asked={legal && (checking || seen?.key === key)} part={seen?.key === key ? 1 : 0} title={`Fights with the bag as it is now, ${PUZZLE_FIGHTS} times`} onCheck={() => setAsked(key)} />
          </div>
          <div className="puzzle-goal">
            {opponent && puzzle.opponent ? (
              <button className="puzzle-foe" title="See the opponent's build" onClick={() => setShowOpponent(true)}>
                <BagPreview loadout={opponent} cell={11} />
                <span>
                  <span className="small muted">Beat</span>
                  <b>{puzzle.opponent.name}</b>
                  <span className="small muted">{mine && legal ? `Wins ${Math.round(mine.wins * 100)}%${seen?.key === key ? ` · ${formatShown(seen.r.damage.mean)} damage` : ''}` : checking ? '…' : '-'}</span>
                </span>
              </button>
            ) : (
              <div className="puzzle-foe">
                <img src={navIcon('testing')} alt="" />
                <span>
                  <span className="small muted">Most damage to the</span>
                  <b>Target dummy</b>
                  <span className="small muted">{mine && legal ? `${formatShown(mine.result)} in 30 s` : checking ? '…' : '-'}</span>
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
            <button disabled={!placed} onClick={() => change(layoutOf({ placements: [], slots }, start.stored))} title="Put every item back in the storage">
              Empty the bag
            </button>
            <button onClick={() => setImporting(true)} title="Put the items where a code from the Build page has them">
              Import
            </button>
            <button disabled={!placed} onClick={() => setExporting({ name: `Puzzle ${hero.name}`, profile: puzzle.profile, layout: { ...puzzle.layout, ...layout } })} title="This build as a code for the Build and Battle pages">
              Export
            </button>
            {enhancer && <SlotsButton enhancer={enhancer} marked={slots?.length ?? 0} on={marking} onToggle={() => (pick(null), setMarking(!marking))} />}
            <button className="primary" disabled={!entry} onClick={() => void copyEntry()} title={entry ? 'Copies a code to send on Discord with /submit' : 'Put every item in the bag first'}>
              <img src={copyIcon()} alt="" /> Copy my best for Discord
            </button>
          </div>
        </Panel>
        {placed > 0 && seen && (phone || !(cardStats && card)) && (
          <Panel title="Breakdown" className={`puzzle-breakdown${seen.key === key ? '' : ' old'}`} tools={<button className="small" title="Any of the fights in full: hits, crits, statuses, targets and luck" onClick={() => setShowFights(true)}>Details</button>}>
            <PuzzleBreakdown data={data} loadout={loadout} work={seen.r.work} room={phone ? Infinity : room} onPoint={setPointed} />
          </Panel>
        )}
        {/* Always there on phones, at one size: picking an item moves nothing (owner, 2027-01-01). */}
        {phone && !(cardStats && card) && (
          <Panel title="Item" className="item-panel">
            <div className="small muted item-dock-empty">Tap an item to see its details here.</div>
          </Panel>
        )}
        {cardStats && card && (
          <Panel title="Item" className="item-panel has-item" style={{ ['--rc' as string]: itemLook(shownIn, card)?.color } as CSSProperties}>
            <div className="item-dock">
              <ItemDrawer
                s={cardStats}
                syn={synergy.get(card)}
                start={startStats?.get(card)}
                names={(id) => stats.items.get(id)?.name ?? id}
                image={(shownIn.layout.items.get(card)?.def as { image?: string } | undefined)?.image}
                worth={itemWorth(shownIn, card)}
                look={itemLook(shownIn, card)}
                items={data.items}
                docked
              />
            </div>
          </Panel>
        )}
      </div>
      <div className="panel puzzle-bag">
        <div className={`puzzle-bag-room${below || phone ? ' below' : ''}`} ref={box} style={{ ['--half' as string]: `${cell / 2}px` }} onDragStart={(e) => e.preventDefault()}>
          <BagGrid
            sized={!phone}
            loadout={loadout}
            issues={issues}
            selected={selected}
            hovered={hovered ?? pointed}
            maskEdit={false}
            enhanced={slots ?? []}
            enhancedLook={enhancer}
            enhanceEdit={marking}
            onToggleEnhanced={(x, y) => change({ ...layout, enhanced_cells: toggleEnhancedCell(slots ?? [], x, y, enhancer?.count ?? 0) })}
            scope="puzzle"
            onSelect={pick}
            onRotate={() => onKey('rotate')}
            onHover={hover}
            onToggleMask={() => {}}
            onDrop={onDrop}
            acceptsNew
            dropTarget={(d, x, y) => landing(loadout, d, x, y)}
            onKey={onKey}
          />
          <Storage
            scope="puzzle"
            items={stored.flatMap((st) => storedView(loadout, st) ?? [])}
            width={STORAGE_COLS * cell}
            height={start.rows * cell}
            selected={selected}
            look={(d) => lookOf(loadout, d)}
            onSelect={pick}
            onHover={hover}
            onRotate={() => onKey('rotate')}
            onKey={onKey}
            onDrop={onStore}
            top={below || phone ? 0 : cell / 2}
          />
        </div>
        {phone && (
          // Always there, so picking an item moves nothing (owner, 2027-01-01).
          <div className="row puzzle-turn">
            <button disabled={!selected} onClick={() => onKey('rotate')}>Rotate</button>
          </div>
        )}
      </div>
    </>
  );
}
