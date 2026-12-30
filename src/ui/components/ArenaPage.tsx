/**
 * Arena puzzles (owner and players, 2026-12-29): a league gives everyone the same account, and you draft any build that
 * beats the day's target without losing to the league's other builds. Half the score is the win rate against the target,
 * half the average win rate against the others. The code goes to Discord, where the bot scores it again.
 */
import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type Cell, findFirstFit, footprintOf } from '../../engine/bag';
import { battleStartStats } from '../../engine/combat/battle';
import type { MonteCarloResult } from '../../engine/combat/montecarlo';
import { solidLayout } from '../../engine/combat/setup';
import { shownRating } from '../../engine/arena/groups';
import { decodeArena, decodeLeagueBuild, encodeArena } from '../../engine/arena/code';
import { type ArenaEntry, arenaRules, entryIssues, entryOf, gearIds, isSameBuild, leagueList, linkChoices, loadoutOf, mythicPieces, profileOf, sideOf } from '../../engine/arena/league';
import { type ArenaPuzzle, type ArenaRival, arenaCheck, arenaDailySeed, arenaPuzzle, arenaSeedParts, scoreOf } from '../../engine/arena/puzzle';
import { type Realism, realismOf, realismText } from '../../engine/arena/realism';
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
import { dropInBag, keyOnSelected, landing, lookOf } from '../state/bagEdit';
import { readArena, saveArena } from '../state/arenas';
import { type KeyAction, type UiLayout, addPlacement, removePlacement, withIds } from '../state/layoutOps';
import { gearOutside, placeAllGear, swapGear } from '../state/opponentEdit';
import { today } from '../state/puzzles';
import { itemLook, itemWorth } from '../state/worth';
import { useMedia } from '../useMedia';
import { enginePool } from '../workers/pool';
import { Bag, BuildPics, winTone, twoRows } from './ArenaPics';
import { ArenaSlots, heroPic } from './ArenaSlots';
import { BASE_SIZE, BIG_SIZE, BagGrid, marginFor, rarityColor, setCellSize } from './BagGrid';
import { BagPreview } from './BagPreview';
import { copyText } from './CodeDialogs';
import { Dialog } from './Dialog';
import { ItemBrowser, CostToggle } from './ItemBrowser';
import { ItemDrawer } from './ItemDrawer';
import { Panel } from './Panel';
import { PuzzleBreakdown } from './PuzzleBreakdown';
import { versionText } from './Sidebar';

/** How much of the bag's empty border may lie over the room's edges (styles.css, .arena-room). */
const EDGE = 12;
type Say = (text: string, error?: boolean) => void;
const practiceSeed = (league: string) => `arena-${league}-r${freshSeed().toString(36)}`;

/** The arena puzzle a link opens: a seed, or somebody's build (a code); else today's of the first league. */
export function arenaOpened(data: GameData, link: string | null): { seed: string; shown?: ArenaEntry; note?: string } {
  const first = leagueList(data)[0]?.id ?? 'master';
  const now = arenaDailySeed(first, today());
  if (!link) return { seed: now };
  if (/^ogl1\./i.test(link)) {
    const b = decodeLeagueBuild(data, link);
    return b ? { seed: arenaDailySeed(b.league, today()), shown: b.entry } : { seed: now, note: "That build doesn't fit the game data any more, so here is today's puzzle." };
  }
  if (!/^oga1\./i.test(link)) return arenaSeedParts(link) ? { seed: link } : { seed: now };
  const read = decodeArena(data, link);
  return read.ok ? { seed: read.puzzle.seed, shown: read.entry } : { seed: now, note: "That build is from another version of the game data, so here is today's puzzle." };
}

/** `tryOut`: a build from the Best builds page, to change and test in its league. */
export function ArenaPage({ data, say, link = null, tryOut = null }: { data: GameData; say: Say; link?: string | null; tryOut?: { league: string; entry: ArenaEntry } | null }) {
  const [first] = useState(() => (tryOut ? { seed: arenaDailySeed(tryOut.league, today()), shown: tryOut.entry } : arenaOpened(data, link)) as ReturnType<typeof arenaOpened>);
  const [seed, setSeed] = useState(first.seed);
  useEffect(() => {
    if (first.note) say(first.note, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const puzzle = useMemo(() => arenaPuzzle(data, seed), [data, seed]);
  if (!puzzle)
    return (
      <Panel title="Arena puzzle">
        <LeagueTabs data={data} league={arenaSeedParts(seed)?.league ?? ''} onPick={(l) => setSeed(arenaDailySeed(l, today()))} />
        <p className="small muted">There's no puzzle here yet.</p>
      </Panel>
    );
  return <Play key={seed} data={data} puzzle={puzzle} shown={seed === first.seed ? first.shown : undefined} onSeed={setSeed} say={say} />;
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
  const [entry, setEntry] = useState<ArenaEntry>(() => shown ?? saved?.now ?? structuredClone(target.entry));
  const [past, setPast] = useState<ArenaEntry[]>([]);
  const [best, setBest] = useState(saved?.best ?? null);
  const [selected, setSelected] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  /** An item just put down keeps its details closed until the mouse has left it. */
  const [putDown, setPutDown] = useState<string | null>(null);
  const [listed, setListed] = useState<string | null>(null);
  const [pointed, setPointed] = useState<string | null>(null);
  const [seeing, setSeeing] = useState<ArenaRival | null>(null);
  /** Win shares of the builds fought so far, the target first. */
  const [real, setReal] = useState<{ key: string; r: Realism } | null>(null);
  const [fought, setFought] = useState<{ key: string; wins: number[]; work?: MonteCarloResult['work'] } | null>(null);

  const side = useMemo(() => sideOf(data, limits, entry), [data, limits, entry]);
  const loadout = useMemo(() => loadoutOf(data, side), [data, side]);
  const issues = useMemo(() => entryIssues(data, limits, entry), [data, limits, entry]);
  const bagIssues = useMemo(() => validateLoadout(loadout, null).filter((i) => i.level === 'error'), [loadout]);
  const legal = entry.placements.length > 0 && !issues.length;
  const build = useMemo(() => ({ profile: side.profile, placements: entry.placements }) as unknown as EnemyBuild, [side, entry]);
  const outside = useMemo(() => gearOutside(data, build), [data, build]);
  const key = useMemo(() => JSON.stringify([entry.hero, entry.gear, entry.mythic, entry.pets, entry.links, entry.placements.map((p) => [p.item, p.x, p.y, p.rotation])]), [entry]);
  const layout = useMemo<UiLayout>(() => withIds({ placements: entry.placements }), [entry]);

  useEffect(() => saveArena(puzzle.seed, { check, now: entry, best: best ?? undefined }), [puzzle, check, entry, best]);

  const change = useCallback(
    (next: ArenaEntry) => {
      setPast((p) => [...p.slice(-99), entry]);
      setEntry(next);
    },
    [entry],
  );
  const setLayout = (l: UiLayout) => change({ ...entry, placements: l.placements });
  const undo = () => {
    const last = past.at(-1);
    if (!last) return;
    setPast(past.slice(0, -1));
    setEntry(last);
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

  // Fought a moment after the last change: the target first, then the others a few at a time. The same fights as arenaScore.
  useEffect(() => {
    if (!legal) return;
    let gone = false;
    const versus = async (r: ArenaRival, i: number) => {
      const each = (i ? rules.other_fights : rules.target_fights) / 2;
      const opts = { mode: 'arena' as const, seed: 1000 + 1000 * i };
      const [a, b] = await Promise.all([
        enginePool().monteCarlo(loadout, opponentOf(r.profile, r.layout.placements, r.name), each, opts),
        enginePool().monteCarlo(loadoutOf(data, r), opponentOf(side.profile, side.layout.placements), each, opts),
      ]);
      return { win: (a.winRate + 1 - b.winRate) / 2, work: a.work };
    };
    const t = setTimeout(async () => {
      try {
        // The shop first: it's quick.
        setReal({ key, r: realismOf(data, limits, entry) });
        const first = await versus(target, 0);
        const wins = [first.win];
        if (!gone) setFought({ key, wins: [...wins], work: first.work });
        for (let i = 1; i < rivals.length && !gone; i += 4) {
          wins.push(...(await Promise.all(rivals.slice(i, i + 4).map((r, k) => versus(r, i + k)))).map((x) => x.win));
          if (!gone) setFought({ key, wins: [...wins], work: first.work });
        }
      } catch (e) {
        if (!gone) say(`Couldn't score this build: ${(e as Error).message}`, true);
      }
    }, 350);
    return () => {
      gone = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, legal, puzzle]);

  const mine = legal && fought?.key === key ? fought.wins : [];
  const done = mine.length === rivals.length;
  const realism = legal && real?.key === key ? real.r : null;
  const score = done && realism ? scoreOf(data, puzzle, mine[0]!, mine.slice(1), realism.realism) : null;
  /** A build that's in the league already: it's scored, but it's nobody's discovery. */
  const known = useMemo(() => rivals.find((r) => isSameBuild(data, r.entry, entry)), [data, rivals, entry]);
  useEffect(() => {
    if (score && !known && score.score > (best?.score ?? -1)) setBest({ score: score.score, target: score.target, entry });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [score?.score, known, key]);

  // ---------------------------------------------------------------- hero, gear, pets, links
  /** What the hero can't buy (any more) goes out, and links that aren't for them. */
  const settle = (e: ArenaEntry): ArenaEntry => {
    const shop = new Set(shopItemsFor(data, loadoutOf(data, sideOf(data, limits, e))).map((i) => i.id));
    const links = linkChoices(data, limits, e.hero);
    return { ...e, placements: e.placements.filter((p) => data.gear.has(p.item) || shop.has(p.item)), links: e.links.filter((l) => links.skills.includes(l)).slice(0, links.open) };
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
  // Gear taken out of the bag stays equipped: "Place all gear" brings it back.
  useDragOff('arena', (d) => {
    pick(null);
    setLayout(removePlacement(layout, d.id));
  });
  const buy = (item: string) => {
    const fp = footprintOf(data.items.get(item)!);
    const at = fp && findFirstFit(solidLayout(data, loadout.layout), fp, 0);
    if (!at) return say(`No room for ${data.items.get(item)?.name ?? item} in the bag. Make room, or drag it in.`, true);
    const r = addPlacement(layout, { item, ...at, rotation: 0, supply: false });
    setLayout(r.layout);
    pick(r.id, !phone);
  };
  useDragLook('arena', (d) => lookOf(loadout, d));

  const phone = useMedia('(max-width: 820px)');
  const box = useRef<HTMLDivElement>(null);
  const margin = marginFor(loadout.bag.width, loadout.bag.height, [...loadout.layout.items.values()].flatMap((i) => i.cells as Cell[]));
  const [across, tall] = [loadout.bag.width + 2 * margin, loadout.bag.height + 2 * margin];
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || phone) return;
    const owner = {};
    const fit = () => (el.clientWidth && el.clientHeight ? setCellSize(Math.max(24, Math.min((el.clientWidth + 2 * EDGE - 4) / across, (el.clientHeight + 2 * EDGE - 4) / tall)), owner, BIG_SIZE) : setCellSize(BASE_SIZE, owner, BIG_SIZE));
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
  const shownIn = useMemo(() => (listed ? loadoutOf(data, { ...side, layout: { hero: entry.hero, placements: [{ id: LOOSE, item: listed, x: 0, y: 0, rotation: 0, supply: false }] } }) : loadout), [data, listed, side, entry.hero, loadout]);
  const stats = useMemo(() => aggregateStats(shownIn), [shownIn]);
  const synergy = useMemo(() => buildSynergyReport(shownIn), [shownIn]);
  const foe = useMemo(() => opponentOf(target.profile, target.layout.placements, target.name), [target]);
  const startStats = useMemo(() => battleStartStats(shownIn, foe), [shownIn, foe]);
  const cardStats = card ? stats.items.get(card) : undefined;

  // The shop lists what this hero can buy.
  const shop = useMemo(() => new Set(shopItemsFor(data, loadoutOf(data, { profile: side.profile, layout: { hero: entry.hero, placements: [] } })).map((i) => i.id)), [data, side.profile, entry.hero]);
  const shopData = useMemo<GameData>(() => ({ ...data, items: new Map([...data.items].filter(([id]) => shop.has(id))) }), [data, shop]);
  const heroClass = data.heroes.get(entry.hero)!.class;

  const targetLoadout = useMemo(() => loadoutOf(data, target), [data, target]);
  const seeingLoadout = useMemo(() => (seeing ? loadoutOf(data, seeing) : null), [data, seeing]);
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
  const problem = !entry.placements.length ? 'Put items in the bag.' : issues[0];

  return (
    <>
      {seeing && seeingLoadout && (
        <Dialog title={`${names.get(seeing) ?? seeing.name}, realism ${pct(realismOf(data, limits, seeing.entry).realism)}`} onCancel={() => setSeeing(null)} actions={[]} cancelLabel="Close" className="arena-look">
          <Bag loadout={seeingLoadout} />
          <BuildPics data={data} limits={limits} entry={seeing.entry} />
        </Dialog>
      )}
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
            <div className={`puzzle-score${score && score.score >= 90 ? ' beat' : ''}`} aria-label="My score" title={score ? `${rules.target_weight}% the target, ${100 - rules.target_weight}% the average of the others. Strong builds count more. Then times the realism, ${pct(score.realism)}` : undefined}>
              {!legal ? <span className="small">-</span> : score ? score.score.toFixed(1) : '…'}
            </div>
          </div>
          <div className="puzzle-bar now" aria-hidden="true">
            <div style={{ width: `${score?.score ?? 0}%` }} />
          </div>
          <div className="puzzle-goal">
            <button className="puzzle-foe" title="See the target's build" onClick={() => setSeeing(target)}>
              <BagPreview loadout={targetLoadout} cell={11} />
              <span>
                <span className="small muted">Beat</span>
                <b>{target.name}</b>
                <span className={`small ${mine.length ? winTone(mine[0]!) : 'muted'}`}>{mine.length ? `Wins ${pct(mine[0]!)}` : !legal ? '-' : '…'}</span>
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
          <Panel title="Against the target" className={`puzzle-breakdown${fought.key === key ? '' : ' old'}`}>
            <PuzzleBreakdown data={data} loadout={loadout} work={fought.work} room={phone ? Infinity : room} onPoint={setPointed} />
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
            onHero: (hero) => hero !== entry.hero && change(settle({ ...entry, hero, links: [] })),
            onGear: setGear,
            onMythic: (id, on) => change({ ...entry, mythic: on ? [...entry.mythic, id] : entry.mythic.filter((g) => g !== id) }),
            onPets: (pets) => change({ ...entry, pets }),
            onLinks: (links) => change({ ...entry, links }),
          }}
        />
        <div className="arena-line">
          <button className={`real-button${realism ? ` ${winTone(realism.realism)}` : ''}`} disabled={!realism} title={realism ? realismText(data, realism) : 'How much of this build a good player gets out of the shop. The score is multiplied by it'} onClick={() => realism && say(realismText(data, realism))}>
            <img src={coinIcon()} alt="" /> Realism {realism ? pct(realism.realism) : legal ? '…' : '-'}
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
              <button onClick={() => change({ ...entryOf(side.profile, placeAllGear(data, build).placements as ArenaEntry['placements']) })} title={`Not in the bag: ${outside.map((g) => data.gear.get(g)?.name).join(', ')}`}>
                Place all gear
              </button>
            )}
            <span>{problem ?? (known ? `Already in the league: ${known.name}` : outside.length ? `${outside.map((g) => data.gear.get(g)?.name).join(', ')} not in the bag` : '')}</span>
          </span>
          <span className="arena-tools">
            <button disabled={!past.length} onClick={undo} title="Undo the last change (Ctrl+Z)">
              Undo
            </button>
            <button onClick={() => change(structuredClone(target.entry))} title="Start from the target's own build">
              Copy target
            </button>
            <button disabled={!selected} onClick={() => onKey('rotate')} title="Turn the selected item (Space)">
              Rotate
            </button>
            <button disabled={!selected} onClick={() => onKey('remove')} title="Take the selected item out (Delete), or drag it off the bag to another box">
              Remove
            </button>
            <button disabled={!entry.placements.some((p) => !data.gear.has(p.item))} onClick={() => (setSelected(null), change({ ...entry, placements: entry.placements.filter((p) => data.gear.has(p.item)) }))} title="Take every item out; the gear stays">
              Empty the bag
            </button>
          </span>
        </div>
        <div className="arena-room" ref={box} onDragStart={(e) => e.preventDefault()}>
          <BagGrid
            sized={!phone}
            loadout={loadout}
            issues={bagIssues}
            selected={selected}
            hovered={hovered ?? pointed}
            maskEdit={false}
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
        </div>
      </div>
      <div className="arena-shop items-box">
        <Panel title="Items" tools={<CostToggle />}>
          <ItemBrowser key={entry.hero} data={shopData} supplyIds={NO_IDS} heroClass={heroClass} classLocked onPick={(e) => buy(e.id)} onEdit={() => {}} onHover={(e) => !phone && setListed(e?.id ?? null)} onShow={(id) => setListed(id)} />
        </Panel>
      </div>
    </>
  );
}

const NO_IDS: ReadonlySet<string> = new Set();
