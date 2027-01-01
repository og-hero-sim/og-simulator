/**
 * Arena puzzles (owner and players, 2026-12-29): a league gives everyone the same account, and you draft any build that
 * beats the day's target without losing to the league's other builds. Half the score is the win rate against the target,
 * half the average win rate against the others. The code goes to Discord, where the bot scores it again.
 */
import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type Cell, footprintOf } from '../../engine/bag';
import { battleStartStats } from '../../engine/combat/battle';
import type { MonteCarloResult } from '../../engine/combat/montecarlo';
import { isSpawnItem, solidLayout } from '../../engine/combat/setup';
import type { ArenaDraws } from '../../engine/arena/draw';
import { shownRating } from '../../engine/arena/groups';
import { decodeArena, decodeLeagueBuild, encodeArena } from '../../engine/arena/code';
import { type ArenaEntry, RANDOM, arenaRules, entryIssues, gearIds, isSameBuild, leagueList, keepSetup, linkChoices, loadoutOf, mythicPieces, profileOf, type Side, sideOf } from '../../engine/arena/league';
import { type ArenaFight, type ArenaPuzzle, type ArenaRival, arenaCheck, arenaDailySeed, arenaFight, LOOK_FIGHTS, arenaPuzzle, arenaSeedParts, isDecided, rivalSeed, scoreOf } from '../../engine/arena/puzzle';
import { type Realism, playIssues, realismOf, realismText, suggestedCoins } from '../../engine/arena/realism';
import { enhancerOf, toggleEnhancedCell } from '../../engine/enhanced';
import { buildSynergyReport } from '../../engine/effects/synergy';
import type { GameData } from '../../engine/loader';
import type { EnemyBuild } from '../../engine/model';
import { shopItemsFor } from '../../engine/optimize';
import { opponentOf } from '../../engine/placement/score';
import { freshSeed } from '../../engine/rng';
import { aggregateStats } from '../../engine/stats';
import { validateLoadout } from '../../engine/validate';
import { assetUrl, coinIcon, copyIcon, navIcon } from '../assets';
import { RemoveOverlay, useDragOff } from './DragOff';
import { type DragItem, useDragLook } from '../drag';
import { dropInBag, firstSpot, keyOnSelected, landing, lookOf, removeItem } from '../state/bagEdit';
import { readArena, saveArena } from '../state/arenas';
import { type KeyAction, type Stored, type UiLayout, addPlacement, addStored, toStorage, updateStored, withIds } from '../state/layoutOps';
import { type Work, hasOwnItems, tidyWork } from '../state/puzzleBag';
import { arenaFromCode, puzzleBuildCode } from '../state/puzzleCodes';
import { gearOutside, placeAllGear, swapGear } from '../state/opponentEdit';
import { drawsFor } from '../state/ladder';
import { today } from '../state/puzzles';
import { itemLook, itemWorth } from '../state/worth';
import { useMedia } from '../useMedia';
import { enginePool } from '../workers/pool';
import { Bag, BuildPics, winTone, twoRows } from './ArenaPics';
import { CheckButton } from './CheckButton';
import { ArenaSlots, heroPic } from './ArenaSlots';
import { BASE_SIZE, BIG_SIZE, BagGrid, MARGIN, rarityColor, setCellSize, useCellSize } from './BagGrid';
import { BattlePicker } from './BattlePicker';
import { BagPreview } from './BagPreview';
import { ExportCodeDialog, ImportCodeDialog, copyText } from './CodeDialogs';
import { Dialog } from './Dialog';
import { ItemBrowser, CostToggle } from './ItemBrowser';
import { ItemDrawer } from './ItemDrawer';
import { Panel } from './Panel';
import { PuzzleBreakdown } from './PuzzleBreakdown';
import { versionText } from './Sidebar';
import { SlotsButton } from './SlotsButton';
import { Storage, storedView } from './Storage';

/** The storage has at least this many rows under the bag, or columns beside it, and at most as many as its other side. */
const STORE_MIN = 2;
const STORE_MIN_BESIDE = 3;
type Say = (text: string, error?: boolean | 'brief') => void;
const practiceSeed = (league: string) => `arena-${league}-r${freshSeed().toString(36)}`;

/** The seed a link leads to, before anything is known about its puzzle; null: today's of the first league. */
function seedIn(link: string | null): string | null {
  if (!link) return null;
  const [head, at] = link.trim().toLowerCase().split('.');
  if (head === 'ogl1') return at && arenaSeedParts(arenaDailySeed(at, today())) ? arenaDailySeed(at, today()) : null;
  const seed = head === 'oga1' ? at : head;
  return seed && arenaSeedParts(seed) ? seed : null;
}

/** The arena puzzle a link opens: a seed, or somebody's build (a code); else today's of the first league. */
export function arenaOpened(data: GameData, link: string | null, draws?: ArenaDraws): { seed: string; shown?: ArenaEntry; note?: string } {
  const first = leagueList(data)[0]?.id ?? 'master';
  const now = arenaDailySeed(first, today());
  if (!link) return { seed: now };
  if (/^ogl1\./i.test(link)) {
    const b = decodeLeagueBuild(data, link);
    return b ? { seed: arenaDailySeed(b.league, today()), shown: b.entry } : { seed: now, note: "That build doesn't fit the game data any more, so here is today's puzzle." };
  }
  if (!/^oga1\./i.test(link)) return arenaSeedParts(link) ? { seed: link } : { seed: now };
  const read = decodeArena(data, link, draws);
  return read.ok ? { seed: read.puzzle.seed, shown: read.entry } : { seed: now, note: "That build is from another version of the game data, so here is today's puzzle." };
}

/** The day whose draw a puzzle needs before it can be shown: guessing would give a score Discord doesn't agree with. */
function drawDay(data: GameData, seed: string): string | null {
  const at = arenaSeedParts(seed);
  return at?.day && at.league !== RANDOM && at.day >= arenaRules(data).draw.from && at.day <= today() ? at.day : null;
}

/** The draws out of the ladder's file, once they're there for this day. What a day got stays while the page is open. */
function useDraws(day: string | null): { draws: ArenaDraws | undefined; failed: boolean; again: () => void } {
  const [got, setGot] = useState<{ day: string; draws: ArenaDraws } | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!day || got?.day === day) return;
    let gone = false;
    setFailed(false);
    drawsFor(day).then((draws) => !gone && setGot({ day, draws }), () => !gone && setFailed(true));
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, tries]);
  return { draws: got && got.day === day ? got.draws : undefined, failed, again: () => setTries((n) => n + 1) };
}

/** How many fights the target and each other build have after every step, up to the league rules' numbers. Nothing is shown for fewer than 100 (the owner, 2026-12-30: "make it 100 battles per target"). */
const STEPS = [[LOOK_FIGHTS, LOOK_FIGHTS], ...Array.from({ length: 100 }, (_, i) => [400 * (i + 1), 100 * (i + 2)])] as [number, number][];

/** `tryOut`: a build from the Best builds page, to change and test in its league. */
export function ArenaPage({ data, say, link = null, tryOut = null }: { data: GameData; say: Say; link?: string | null; tryOut?: { league: string; entry: ArenaEntry } | null }) {
  /** `opening`: what the page was opened with isn't in yet. */
  const [{ seed, opening, shown }, setAt] = useState<{ seed: string; opening: boolean; shown?: ArenaEntry }>(() =>
    tryOut ? { seed: arenaDailySeed(tryOut.league, today()), opening: false, shown: tryOut.entry } : { seed: seedIn(link) ?? arenaOpened(data, null).seed, opening: true });
  const day = drawDay(data, seed);
  const { draws, failed, again } = useDraws(day);
  const waiting = !!day && !draws;
  const opened = useMemo(() => (opening && !waiting ? arenaOpened(data, link, draws) : null), [data, link, draws, opening, waiting]);
  useEffect(() => {
    if (!opened) return;
    if (opened.note) say(opened.note, true);
    setAt({ seed: opened.seed, opening: false, shown: opened.shown });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);
  const puzzle = useMemo(() => (waiting ? null : arenaPuzzle(data, seed, draws)), [data, seed, draws, waiting]);
  const go = (to: string) => setAt({ seed: to, opening: false });
  const league = arenaSeedParts(seed)?.league ?? '';
  // What the page was opened with is put in before anything is drawn over it.
  if (opened && (opened.shown || opened.seed !== seed)) return null;
  if (!puzzle)
    return (
      <Panel title="Arena puzzle">
        <LeagueTabs data={data} league={league} onPick={(l) => go(arenaDailySeed(l, today()))} />
        {!waiting ? (
          <p className="small muted">There's no puzzle here yet.</p>
        ) : !failed ? (
          <p className="small muted">Loading the day's opponents…</p>
        ) : (
          <>
            <p className="small muted">Couldn't load the day's opponents.</p>
            <div className="row">
              <button onClick={again}>Try again</button>
              <button onClick={() => go(practiceSeed(league))}>Practice</button>
            </div>
          </>
        )}
      </Panel>
    );
  return <Play key={seed} data={data} puzzle={puzzle} shown={shown} onSeed={go} say={say} />;
}

function LeagueTabs({ data, league, onPick }: { data: GameData; league: string; onPick: (id: string) => void }) {
  return (
    <div className="tabs arena-leagues" role="tablist" aria-label="League">
      {leagueList(data).map((l) => (
        <button key={l.id} role="tab" aria-selected={l.id === league} className={l.id === league ? 'active' : ''} style={{ ['--rc' as string]: rarityColor(l.color) } as CSSProperties} onClick={() => onPick(l.id)}>
          {l.name}
        </button>
      ))}
    </div>
  );
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

function Play({ data, puzzle, shown, onSeed, say }: { data: GameData; puzzle: ArenaPuzzle; shown?: ArenaEntry; onSeed: (seed: string) => void; say: Say }) {
  const { limits, target, others } = puzzle;
  const { league, day } = arenaSeedParts(puzzle.seed)!;
  const rivals = useMemo(() => [target, ...others], [target, others]);
  const rules = arenaRules(data);
  const check = useMemo(() => arenaCheck(puzzle), [puzzle]);
  const saved = useMemo(() => readArena(puzzle.seed, check), [puzzle, check]);
  const [work, setWork] = useState<Work>(() => tidyWork(data, limits, shown ? { entry: shown, stored: [] } : { entry: saved?.now ?? structuredClone(target.entry), stored: saved?.stored ?? [] }));
  const { entry, stored } = work;
  const [past, setPast] = useState<Work[]>([]);
  const [best, setBest] = useState(saved?.best ?? null);
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  /** An item just put down keeps its details closed until the mouse has left it. */
  const [putDown, setPutDown] = useState<string | null>(null);
  const [listed, setListed] = useState<string | null>(null);
  const [pointed, setPointed] = useState<string | null>(null);
  const [seeing, setSeeing] = useState<ArenaRival | null>(null);
  /** The build being exported (mine or a rival's), and whether Import is open. */
  const [exporting, setExporting] = useState<{ name: string; side: Side } | null>(null);
  const [importing, setImporting] = useState(false);
  const [real, setReal] = useState<{ key: string; r: Realism } | null>(null);
  /** Win shares of the builds fought so far, the target first, and out of how many fights. `final`: all fights are done. */
  const [fought, setFought] = useState<{ key: string; wins: number[]; of: number[]; fights: ArenaFight[][]; side: Side; work?: MonteCarloResult['work']; final: boolean } | null>(null);

  /** The build Check was pressed for (the owner, 2026-12-30: "add a check button rather than always testing on every move"). */
  const [asked, setAsked] = useState<string | null>(null);

  const side = useMemo(() => sideOf(data, limits, entry), [data, limits, entry]);
  const loadout = useMemo(() => loadoutOf(data, side), [data, side]);
  const issues = useMemo(() => playIssues(data, limits, entry), [data, limits, entry]);
  const bagIssues = useMemo(() => validateLoadout(loadout, null).filter((i) => i.level === 'error'), [loadout]);
  const filled = hasOwnItems(data, entry);
  const enhancer = useMemo(() => enhancerOf(data, side.profile, entry.hero), [data, side.profile, entry.hero]);
  const [marking, setMarking] = useState(false);
  const legal = filled && !issues.length;
  const build = useMemo(() => ({ profile: side.profile, placements: entry.placements }) as unknown as EnemyBuild, [side, entry]);
  const outside = useMemo(() => gearOutside(data, build), [data, build]);
  // Everything in the build, so that any change is fought again (blessings and skins were missing here once).
  const key = useMemo(() => JSON.stringify({ ...entry, placements: entry.placements.map((p) => [p.item, p.x, p.y, p.rotation]) }), [entry]);
  const layout = useMemo<UiLayout>(() => withIds({ placements: entry.placements, storage: stored }), [entry, stored]);

  useEffect(() => saveArena(puzzle.seed, { check, now: entry, stored: stored.length ? stored : undefined, best: best ?? undefined }), [puzzle, check, entry, stored, best]);

  const change = useCallback(
    (next: ArenaEntry, storage: Stored[] = work.stored) => {
      setPast((p) => [...p.slice(-99), work]);
      setWork(tidyWork(data, limits, { entry: next, stored: storage }));
    },
    [data, limits, work],
  );
  const setLayout = (l: UiLayout) => change({ ...entry, placements: l.placements }, l.storage ?? []);
  const importCode = (code: string) => {
    try {
      const { work: next, left, bare } = arenaFromCode(data, limits, code, work);
      setPast((p) => [...p.slice(-99), work]);
      setWork(next);
      setImporting(false);
      pick(null);
      say(`Opened the build at ${limits.name}'s stars and rarities.${left.length ? ` Not possible here, so left out: ${left.join(', ')}.` : ''}${bare ? ' The code has no profile, so check the skill links and blessings.' : ''}`);
    } catch (e) {
      say(`Couldn't import the code: ${(e as Error).message}`, true);
    }
  };
  const undo = () => {
    const last = past.at(-1);
    if (!last) return;
    setPast(past.slice(0, -1));
    setWork(last);
  };
  const undoRef = useRef(undo);
  undoRef.current = undo;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== 'z') return;
      e.preventDefault();
      undoRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // What the shop gives needs no fights: always up to date.
  useEffect(() => {
    if (!legal) return;
    const t = setTimeout(() => setReal({ key, r: realismOf(data, limits, entry) }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, legal, puzzle]);

  // Fought when Check is pressed, until the build changes: the target first, then the others. The same fights as arenaScore.
  const checking = legal && asked === key;
  useEffect(() => {
    if (!checking || (fought?.key === key && fought.final)) return;
    let gone = false;
    const tally = rivals.map((): { won: number; of: number; fights: ArenaFight[] } => ({ won: 0, of: 0, fights: [] }));
    let work: MonteCarloResult['work'] | undefined;
    /** Fights on against one of them until it has `upTo` fights. */
    const versus = async (i: number, upTo: number) => {
      const [r, t] = [rivals[i]!, tally[i]!];
      const each = (Math.min(upTo, i ? rules.other_fights : rules.target_fights) - t.of) / 2;
      if (each <= 0 || isDecided(t.won, t.of)) return;
      const opts = { mode: 'arena' as const, seed: rivalSeed(1000, i) + t.of / 2 };
      const [a, b] = await Promise.all([
        enginePool().monteCarlo(loadout, opponentOf(r.profile, r.layout, r.name), each, opts),
        enginePool().monteCarlo(loadoutOf(data, r), opponentOf(side.profile, side.layout), each, opts),
      ]);
      const fights = [a, b].flatMap((x, turned) => x.perRun.map((f): ArenaFight => ({ seed: f.seed, turned: !!turned, won: (f.winner === 'player') !== !!turned, duration: f.duration })));
      if (!i) work ??= a.work;
      tally[i] = { won: t.won + fights.filter((f) => f.won).length, of: t.of + fights.length, fights: t.of < LOOK_FIGHTS ? [...t.fights, ...fights] : t.fights };
    };
    void (async () => {
      try {
        const show = (final = false) => {
          const known = tally.filter((x) => x.of);
          if (!gone) setFought({ key, wins: known.map((x) => x.won / x.of), of: known.map((x) => x.of), fights: known.map((x) => x.fights), side, work, final });
        };
        // Everyone's first 100, then more and more fights. Few at a time: a change shouldn't have to wait for them.
        for (const [n, upTo] of STEPS.entries()) {
          if (tally.every((x, i) => x.of >= (i ? rules.other_fights : rules.target_fights) || isDecided(x.won, x.of))) break;
          const at = n ? 2 : 4;
          for (let i = 0; i < rivals.length && !gone; i += i ? at : 1) {
            await Promise.all(rivals.slice(i, i ? i + at : 1).map((_, k) => versus(i + k, i ? upTo[1] : upTo[0])));
            if (!n) show();
          }
          if (gone) return;
          show();
        }
        show(true);
      } catch (e) {
        if (!gone) say(`Couldn't score this build: ${(e as Error).message}`, true);
      }
    })();
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, checking, puzzle]);

  const mine = legal && fought?.key === key ? fought.wins : [];
  const done = mine.length === rivals.length;
  const realism = legal && real?.key === key ? real.r : null;
  const score = done ? scoreOf(data, puzzle, mine[0]!, mine.slice(1)) : null;
  /** Shown while more fights are coming, but it can't be my best yet. */
  const final = !!score && !!fought?.final;
  /** How much of the check is done, 0 to 1. */
  const share = final ? 1 : fought?.key === key ? rivals.reduce((a, _, i) => a + (fought.of[i] === undefined ? 0 : isDecided(fought.wins[i]! * fought.of[i]!, fought.of[i]!) ? 1 : fought.of[i]! / (i ? rules.other_fights : rules.target_fights)), 0) / rivals.length : 0;
  /** A build that's in the league already: it's scored, but it's nobody's discovery. */
  const known = useMemo(() => rivals.find((r) => isSameBuild(data, r.entry, entry)), [data, rivals, entry]);
  useEffect(() => {
    if (score && final && !known && score.score > (best?.score ?? -1)) setBest({ score: score.score, target: score.target, entry });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [score?.score, final, known, key]);

  // ---------------------------------------------------------------- hero, gear, pets, links
  /** What the hero can't buy (any more) goes out, and links that aren't for them. */
  const changeHero = (hero: string) => {
    if (hero === entry.hero) return;
    const e = { ...entry, hero, links: [], ...keepSetup(data, limits, { ...entry, hero }) };
    const shop = new Set(shopItemsFor(data, loadoutOf(data, sideOf(data, limits, e))).map((i) => i.id));
    const links = linkChoices(data, limits, e.hero);
    const stays = (p: { item: string }) => data.gear.has(p.item) || shop.has(p.item) || isSpawnItem(data, p.item);
    change({ ...e, placements: e.placements.filter(stays), links: e.links.filter((l) => links.skills.includes(l)).slice(0, links.open) }, stored.filter(stays));
  };
  const setGear = (slot: string, index: number, to: string | null) => {
    const gear = { ...entry.gear, rings: [...entry.gear.rings], gloves: [...entry.gear.gloves] };
    let from: string | null;
    if (slot === 'weapon' || slot === 'shield') {
      from = gear[slot];
      gear[slot] = to;
    } else {
      const list = slot === 'ring' ? gear.rings : gear.gloves;
      from = list[index] ?? null;
      if (to) list[Math.min(index, list.length)] = to;
      else list.splice(index, 1);
    }
    if (from === to) return;
    const worn = gearIds(gear);
    // The new piece is Mythic when the old one was. A second copy of a Mythic piece needs room for both.
    const kept = entry.mythic.flatMap((g) => [...(worn.includes(g) ? [g] : []), ...(g === from && to ? [to] : [])]);
    const mythic = [...new Set(limits.mythic !== null && limits.mythic >= 6 ? worn : kept)];
    const e: ArenaEntry = { ...entry, gear, mythic };
    if (limits.mythic !== null && mythicPieces(e) > limits.mythic) e.mythic = mythic.filter((g) => g !== to);
    const b = swapGear(data, { ...build, profile: profileOf(data, limits, e) }, from, to);
    change({ ...e, placements: b.placements as ArenaEntry['placements'] });
  };

  // ---------------------------------------------------------------- the bag
  const pick = (id: string | null, down = false) => {
    setSelected(id);
    setPutDown(down ? id : null);
    setListed(null);
  };
  const hover = (id: string | null) => {
    setHovered(id);
    if (putDown && id !== putDown) setPutDown(null);
  };
  const onKey = (action: KeyAction) => {
    if (!selected) return;
    const r = keyOnSelected(layout, loadout, selected, action);
    if (!r) return;
    setSelected(r.selected);
    // Gear taken out of the bag stays equipped: "Place all gear" brings it back.
    if (r.layout) setLayout(r.layout);
  };
  const onDrop = (d: DragItem, x: number, y: number) => {
    const at = landing(loadout, d, x, y);
    if (!at) return;
    const r = dropInBag(layout, d, at);
    pick(r.selected, true);
    setLayout(r.layout);
  };
  useDragOff('arena', (d) => {
    pick(null);
    setLayout(removeItem(layout, loadout, d.id));
  });
  const onStore = (d: DragItem, x: number, y: number) => {
    const { layout: next, id } = d.kind === 'item' ? addStored(layout, d.item, x, y) : { layout: d.kind === 'placed' ? toStorage(layout, d.id, x, y) : layout, id: d.id };
    pick(id, true);
    setLayout(updateStored(next, id, { x, y, rotation: d.rotation }));
  };
  const buy = (item: string) => {
    const fp = footprintOf(data.items.get(item)!);
    const at = fp && firstSpot(solidLayout(data, loadout.layout), fp);
    if (!at) return say(`No room for ${data.items.get(item)?.name ?? item} in the bag, whichever way it's turned. Make room, or drag it to the storage.`, 'brief');
    const r = addPlacement(layout, { item, ...at, supply: false });
    setLayout(r.layout);
    pick(r.id, !phone);
  };
  useDragLook('arena', (d) => lookOf(loadout, d));

  const phone = useMedia('(max-width: 820px)');
  const box = useRef<HTMLDivElement>(null);
  const cell = useCellSize();
  const [store, setStore] = useState({ below: true, cells: 3 });
  const margin = MARGIN;
  const [across, tall] = [loadout.bag.width + 2 * margin, loadout.bag.height + 2 * margin];
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || phone) return;
    const owner = {};
    const fit = () => {
      if (!el.clientWidth || !el.clientHeight) return setCellSize(BASE_SIZE, owner, BIG_SIZE);
      const [w, h] = [el.clientWidth - 4, el.clientHeight - 4];
      // Half a cell of the bag's empty border lies over the room's edge; the storage has half a cell of its own (styles.css, .puzzle-bag-room).
      // The border also stays inside the box's own padding.
      const under = Math.min(w / (across - 1), (w + 26) / across, h / (tall - 0.5 + STORE_MIN));
      const next = Math.min(w / (across - 0.5 + STORE_MIN_BESIDE), h / (tall - 1));
      const size = Math.min(BIG_SIZE, Math.max(24, under, next));
      const cells = (room: number, min: number) => Math.max(min, Math.min(8, Math.floor((2 * room) / size) / 2));
      setStore(under >= next ? { below: true, cells: cells(h - (tall - 0.5) * size, STORE_MIN) } : { below: false, cells: cells(w - (across - 0.5) * size, STORE_MIN_BESIDE) });
      setCellSize(size, owner, BIG_SIZE);
    };
    fit();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      setCellSize(null, owner);
    };
  }, [phone, across, tall]);
  const left = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(Infinity);
  useLayoutEffect(() => {
    const el = left.current;
    const top = el?.firstElementChild as HTMLElement | null;
    if (!el || !top || typeof ResizeObserver === 'undefined') return;
    const fit = () => setRoom(el.clientHeight ? el.clientHeight - top.offsetHeight - 70 : Infinity);
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    ro.observe(top);
    return () => ro.disconnect();
  }, []);

  // ---------------------------------------------------------------- item details
  const LOOSE = 'listed';
  const card = listed ? LOOSE : selected && selected !== putDown ? selected : hovered && hovered !== putDown ? hovered : null;
  // An item in the storage, or one of the list, shows its details as it is on its own.
  const lone = listed ?? stored.find((s) => s.id === card)?.item;
  const shownIn = useMemo(() => (lone && card ? loadoutOf(data, { ...side, layout: { hero: entry.hero, placements: [{ id: card, item: lone, x: 0, y: 0, rotation: 0, supply: false }] } }) : loadout), [data, lone, card, side, entry.hero, loadout]);
  const stats = useMemo(() => aggregateStats(shownIn), [shownIn]);
  const synergy = useMemo(() => buildSynergyReport(shownIn), [shownIn]);
  const foe = useMemo(() => opponentOf(target.profile, target.layout, target.name), [target]);
  const startStats = useMemo(() => battleStartStats(shownIn, foe), [shownIn, foe]);
  const cardStats = card ? stats.items.get(card) : undefined;

  // The shop lists what this hero can buy.
  const shop = useMemo(() => new Set(shopItemsFor(data, loadoutOf(data, { profile: side.profile, layout: { hero: entry.hero, placements: [] } })).map((i) => i.id)), [data, side.profile, entry.hero]);
  const shopData = useMemo<GameData>(() => ({ ...data, items: new Map([...data.items].filter(([id]) => shop.has(id))) }), [data, shop]);
  const heroClass = data.heroes.get(entry.hero)!.class;

  const targetLoadout = useMemo(() => loadoutOf(data, target), [data, target]);
  const seeingLoadout = useMemo(() => (seeing ? loadoutOf(data, seeing) : null), [data, seeing]);
  /** My battles against the build that's being looked at. */
  const battles = seeing && legal && fought?.key === key ? fought.fights[rivals.indexOf(seeing)] : undefined;
  const names = useMemo(() => new Map(rivals.map((r) => [r, r.by ? `${r.name}, by ${r.by}` : r.name])), [rivals]);
  const shareBest = async () => {
    const e = best?.entry;
    if (!e) return;
    const ok = await copyText(encodeArena(puzzle, e));
    say(ok ? 'Copied your best build. Send it on Discord with /submit.' : "Couldn't copy: the browser doesn't allow it here.", !ok);
  };
  const weapon = entry.gear.weapon ? data.gear.get(entry.gear.weapon) : undefined;
  const brought = [
    ...(weapon?.artifact ? [{ id: 'artifact', name: weapon.artifact.name, icon: weapon.artifact.icon, stars: limits.artifact(weapon.id) }] : []),
    ...limits.auras.flatMap((a) => (data.auras.get(a.id) ? [{ id: a.id, name: data.auras.get(a.id)!.name, icon: data.auras.get(a.id)!.icon, stars: a.stars }] : [])),
  ];
  const loose = (p: { item: string }) => !data.gear.has(p.item) && !isSpawnItem(data, p.item);
  const problem = !filled ? 'Put items in the bag.' : issues[0];

  return (
    <>
      {seeing && seeingLoadout && (
        <Dialog title={`${names.get(seeing) ?? seeing.name}, ${pct(realismOf(data, limits, seeing.entry).realism)} achievable`} onCancel={() => setSeeing(null)} actions={[]} cancelLabel="Close" className={`arena-look${battles ? ' fought' : ''}`}>
          <div className="arena-look-in">
            <div>
              <Bag loadout={seeingLoadout} />
              <BuildPics data={data} limits={limits} entry={seeing.entry} />
              <button className="small" onClick={() => (setExporting({ name: seeing.name, side: seeing }), setSeeing(null))} title="This build as a code for the Build and Battle pages">
                Export
              </button>
            </div>
            {battles && fought && (
              <div>
                <BattlePicker key={rivals.indexOf(seeing)} data={data} battles={battles.map((f) => ({ won: f.won, text: `${f.duration.toFixed(1)}s` }))} run={(i) => arenaFight(data, fought.side, seeing, battles[i]!)} enemy={seeing.name} all={{ share: mine[rivals.indexOf(seeing)]!, of: fought.of[rivals.indexOf(seeing)]! }} />
              </div>
            )}
          </div>
        </Dialog>
      )}
      {exporting && (
        <ExportCodeDialog
          title={`Export ${exporting.name}`}
          puzzle
          allowAccount
          makeCode={(parts, withAccount) => puzzleBuildCode(exporting.name, exporting.side.profile, exporting.side.layout, parts, withAccount)}
          onClose={() => setExporting(null)}
        />
      )}
      {importing && <ImportCodeDialog title="Import a build code" allowAccount={false} note={`It gets ${limits.name}'s stars and rarities. Undo brings this build back.`} onImport={importCode} onClose={() => setImporting(false)} />}
      <RemoveOverlay scope="arena" />
      <div className="puzzle-side" ref={left}>
        <section className="panel" aria-label="Arena puzzle">
          <LeagueTabs data={data} league={league} onPick={(l) => onSeed(day ? arenaDailySeed(l, today()) : practiceSeed(l))} />
          <div className="puzzle-hero">
            <div className="tabs" role="tablist" aria-label="Which puzzle">
              <button role="tab" aria-selected={day === today()} className={day === today() ? 'active' : ''} title={versionText(today())} onClick={() => onSeed(arenaDailySeed(league, today()))}>
                Today's
              </button>
              <button role="tab" aria-selected={!day} className={day ? '' : 'active'} title="Another target, to practice" onClick={() => onSeed(practiceSeed(league))}>
                <img src={navIcon('puzzle')} alt="" /> Practice
              </button>
            </div>
            <div className={`puzzle-score${score && !final ? ' part' : ''}${final && score.score >= 90 ? ' beat' : ''}`} aria-label="My score" title={score ? `${rules.target_weight}% the target, ${100 - rules.target_weight}% the average of the others. Strong builds count more.${final ? '' : ' Still fighting: it can move a little'}` : undefined}>
              {score ? score.score.toFixed(1) : checking ? '…' : <span className="small">-</span>}
            </div>
          </div>
          <div className="puzzle-test">
            <div className="puzzle-bar now" aria-hidden="true">
              <div style={{ width: `${score?.score ?? 0}%` }} />
            </div>
            <CheckButton can={legal} asked={checking} part={share} title={`Fights every build: at least ${LOOK_FIGHTS} battles each before there's a score, then up to ${rules.target_fights} against the target and ${rules.other_fights} against each other build`} onCheck={() => setAsked(key)} />
          </div>
          <div className="puzzle-goal">
            <button className="puzzle-foe" title="See the target's build and my battles against it" onClick={() => setSeeing(target)}>
              <BagPreview loadout={targetLoadout} cell={11} />
              <span>
                <span className="small muted">Beat</span>
                <b>{target.name}</b>
                <span className={`small ${mine.length ? winTone(mine[0]!) : 'muted'}`}>{mine.length ? `Wins ${pct(mine[0]!)}` : checking ? '…' : '-'}</span>
              </span>
            </button>
          </div>
          <div className="arena-others-head small muted" title="The average. Beating a strong build counts more than beating a weak one, and builds that lose to the same thing share their weight.">
            <span>Without losing to these</span>
            <b>{score && others.length ? pct(score.field) : ''}</b>
          </div>
          <div className="arena-others" style={twoRows(others.length)} role="list" aria-label="The league's other builds">
            {others.map((r, i) => {
              const w = mine[i + 1];
              const hero = data.heroes.get(r.entry.hero)!;
              return (
                <button key={i} role="listitem" className={`arena-other ${w === undefined ? '' : winTone(w)}`} title={`${names.get(r)}, rating ${shownRating(r.rating)}${w === undefined ? '' : `: wins ${pct(w)}`}`} onClick={() => setSeeing(r)}>
                  <img src={heroPic(hero)} alt={r.name} />
                  <span>{w === undefined ? '-' : pct(w)}</span>
                </button>
              );
            })}
          </div>
          <div className="puzzle-actions">
            <button className="primary" disabled={!best} onClick={() => void shareBest()} title={best ? 'Copies a code to send on Discord with /submit' : 'Make a build of your own first: one that is in the league already is no discovery'}>
              <img src={copyIcon()} alt="" /> Copy my best for Discord{best ? ` (${best.score.toFixed(1)})` : ''}
            </button>
          </div>
        </section>
        {legal && fought?.work && (phone || !cardStats) && (
          <Panel title="Against the target" className={`puzzle-breakdown${fought.key === key ? '' : ' old'}`} tools={<button className="small" title="Any of the battles in full: hits, crits, statuses, targets and luck. The builds above have theirs too: click one" onClick={() => setSeeing(target)}>Details</button>}>
            <PuzzleBreakdown data={data} loadout={loadout} work={fought.work} room={phone ? Infinity : room} onPoint={setPointed} />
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
              <ItemDrawer s={cardStats} syn={synergy.get(card)} start={startStats?.get(card)} names={(id) => stats.items.get(id)?.name ?? id} image={(shownIn.entries.get(card)?.def as { image?: string } | undefined)?.image} worth={itemWorth(shownIn, card)} look={itemLook(shownIn, card)} items={data.items} docked />
            </div>
          </Panel>
        )}
      </div>
      <div className="panel puzzle-bag arena-bag">
        <ArenaSlots
          data={data}
          limits={limits}
          entry={entry}
          edit={{
            onHero: changeHero,
            onGear: setGear,
            onMythic: (id, on) => change({ ...entry, mythic: on ? [...entry.mythic, id] : entry.mythic.filter((g) => g !== id) }),
            onPets: (pets) => change({ ...entry, pets }),
            onLinks: (links) => change({ ...entry, links }),
            onBlessings: (blessings) => change({ ...entry, blessings }),
            onSkins: (skins) => change({ ...entry, skins }),
          }}
        />
        <div className="arena-line">
          <button className={`real-button${realism ? ` ${winTone(realism.realism)}` : ''}`} disabled={!realism} title={realism ? realismText(data, realism) : 'What the items cost, about the most to aim for with this class and Mimic, and how much of it a good player gets'} onClick={() => realism && say(realismText(data, realism))}>
            <img src={coinIcon()} alt="Coins" /> {realism ? <><span className={realism.cost > realism.suggested ? 'over' : ''}>{realism.cost}</span> / ~{realism.suggested}</> : legal ? '…' : `- / ~${suggestedCoins(data, limits, entry)}`}
            {realism && <span className="real-share">{pct(realism.realism)}<span className="real-word"> achievable</span></span>}
          </button>
          <span className="arena-brought">
            {brought.map((b) => (
              <span key={b.id} title={`${b.name} ${b.stars}★: the same for everyone in ${limits.name}`}>
                {b.icon && <img src={assetUrl(b.icon)} alt={b.name} />} {b.stars}★
              </span>
            ))}
          </span>
          <span className={`arena-problem small${problem ? ' bad' : ' muted'}`} title={issues.join('\n') || (known && `Already in the league: ${known.name}`) || undefined}>
            {outside.length > 0 && (
              <button onClick={() => change({ ...entry, placements: placeAllGear(data, build).placements as ArenaEntry['placements'] }, stored.filter((s) => !outside.includes(s.item)))} title={`Not in the bag: ${outside.map((g) => data.gear.get(g)?.name).join(', ')}`}>
                Place all gear
              </button>
            )}
            <span>{problem ?? (known ? `Already in the league: ${known.name}` : outside.length ? `${outside.map((g) => data.gear.get(g)?.name).join(', ')} not in the bag` : '')}</span>
          </span>
          <span className="arena-tools">
            {enhancer && <SlotsButton enhancer={enhancer} marked={entry.slots?.length ?? 0} on={marking} onToggle={() => (pick(null), setMarking(!marking))} />}
            <button disabled={!past.length} onClick={undo} title="Undo the last change (Ctrl+Z)">
              Undo
            </button>
            <button onClick={() => setImporting(true)} title="Open a build code from the Build page here">
              Import
            </button>
            <button disabled={!filled} onClick={() => setExporting({ name: `${limits.name} ${data.heroes.get(entry.hero)!.name}`, side: { ...side, layout: { ...side.layout, ...(stored.length ? { storage: stored } : {}) } } })} title="This build as a code for the Build and Battle pages">
              Export
            </button>
            <button onClick={() => change(structuredClone(target.entry), [])} title="Start from the target's own build">
              Copy target
            </button>
            <button disabled={!selected} onClick={() => onKey('rotate')} title="Turn the selected item (Space)">
              Rotate
            </button>
            <button disabled={!selected} onClick={() => onKey('remove')} title="Take the selected item out (Delete), or drag it off the bag to another box">
              Remove
            </button>
            <button aria-label="Empty the bag" disabled={!entry.placements.some(loose)} onClick={() => (setSelected(null), change({ ...entry, placements: entry.placements.filter((p) => !loose(p)) }))} title="Take every item out; the gear and the pets' items stay">
              Empty
            </button>
          </span>
        </div>
        <div className={`puzzle-bag-room arena-room${store.below || phone ? ' below' : ''}`} ref={box} style={{ ['--half' as string]: `${cell / 2}px` }} onDragStart={(e) => e.preventDefault()}>
          <BagGrid
            sized={!phone}
            loadout={loadout}
            issues={bagIssues}
            selected={selected}
            hovered={hovered ?? pointed}
            maskEdit={false}
            enhanced={entry.slots ?? []}
            enhancedLook={enhancer}
            enhanceEdit={marking && !!enhancer}
            onToggleEnhanced={(x, y) => {
              const slots = toggleEnhancedCell(entry.slots ?? [], x, y, enhancer?.count ?? 0);
              if (slots !== entry.slots) change({ ...entry, slots });
            }}
            scope="arena"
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
            scope="arena"
            items={stored.flatMap((s) => storedView(loadout, s) ?? [])}
            width={(store.below || phone ? loadout.bag.width : store.cells) * cell}
            height={(phone ? 3 : store.below ? store.cells : loadout.bag.height) * cell}
            selected={selected}
            look={(d) => lookOf(loadout, d)}
            onSelect={pick}
            onHover={hover}
            onRotate={() => onKey('rotate')}
            onKey={onKey}
            onDrop={onStore}
            top={store.below || phone ? 0 : cell / 2}
          />
        </div>
      </div>
      <div className="arena-shop items-box">
        <Panel title="Items" tools={<CostToggle />}>
          <ItemBrowser key={entry.hero} data={shopData} supplyIds={NO_IDS} heroClass={heroClass} classLocked alwaysFit onPick={(e) => buy(e.id)} onEdit={() => {}} onHover={(e) => !phone && setListed(e?.id ?? null)} onShow={(id) => setListed(id)} />
        </Panel>
      </div>
    </>
  );
}

const NO_IDS: ReadonlySet<string> = new Set();
