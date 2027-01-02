/**
 * Battle tab (user, 2026-10-19 and 2026-10-20): a bar to pick Arena, Raid or Chapter; my bag and my opponent's
 * side by side (half the width each), each with its hero, blessings, gear rarities, pets, skins and auras under
 * it; the fight below both, or both sides' detailed stats in its place (phones: folded under each side).
 *
 * - Arena: PvP against a build only (one of mine, a copy of mine, or a build file); both bags can be rearranged.
 * - Raid: a fixed boss ; 15 s, then I'm defeated; what counts is the damage dealt.
 * - Chapter: pick the chapter; its enemies aren't entered yet, so a stand-in is fought (sandbox). The full
 *   playthrough is [later].
 *
 * Items moved here are a try-out: Keep puts the change in the build, Undo forgets it.
 */
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { chapterInfo } from '../../engine/chapters';
import { carriedCounterSources, carryOverAtkSources } from '../../engine/combat/skillSources';
import { syncSpawnPlacements, withoutPets } from '../../engine/combat/spawns';
import { withTestStats } from '../../engine/combat/setup';
import { battleFlags } from '../../engine/combat/relevance';
import type { GameData } from '../../engine/loader';
import { buildClasses, buildLoadout } from '../../engine/loadout';
import type { EnemyBuild, Profile } from '../../engine/model';
import { availableSupplies } from '../../engine/validate';
import { footprintOf } from '../../engine/bag';
import { firstSpot } from '../state/bagEdit';
import { type UiLayout, addPlacement, withIds } from '../state/layoutOps';
import { ItemBrowser } from './ItemBrowser';
import { BagGrid } from './BagGrid';
import { BattlePanel } from './BattlePanel';
import { DetailedStats, StatsBody } from './DetailedStats';
import { type StatTotals, TestStatsChip } from './TestStats';
import { withSwitched } from '../battleSwitches';
import { useSettings } from '../settings';
import { StatsEditor } from './ProfileEditor';
import { navIcon } from '../assets';
import { MODES } from './Sidebar';
import { Panel } from './Panel';
import { editProfile } from '../state/opponentEdit';
import { MaxFoeButton } from './MaxFoe';
import { OpponentSetup } from './OpponentSetup';
import { type Section, type Battle, kindOf, type Inline, type BattleKind, SECTION_KINDS, SECTION_TITLE, KIND_LABEL, KIND_TEXT } from '../state/battleKinds';
import { EditableBag, TryOutBar } from './EditableBag';
import { CarriedAtkTile, CarriedCounterTile } from './CarriedTiles';
import { SideSummary } from './SideSummary';
import { ArenaOpponent, RaidBoss, TargetDummy, ChapterBox } from './BattleOpponents';
import { MonsterSummary } from './MonsterSummary';
import { TwoHeroes } from './TwoHeroes';

export interface Props {
  /** Phones: change the game mode from here (Discord suggestion, 2026-12-27); wide screens have the sidebar beside it. */
  onMode?: (mode: Section) => void;
  data: GameData;
  /** My open build, and my profile with it put in. */
  layout: UiLayout;
  profile: Profile;
  /** The open build ('' = the temp build). */
  layoutName: string;
  builds: string[];
  battle: Battle | undefined;
  onChange: (b: Battle) => void;
  myBuild: () => EnemyBuild;
  layoutAsBuild: (name: string) => Promise<EnemyBuild>;
  /** Edit the opponent's bag, hero, gear and pets in the Build tab. */
  onEditEnemy: () => void;
  /** Opens my build on the Build page. */
  onEditMine: () => void;
  /** Open one of my builds (null = the temp build) to fight with. */
  onOpenBuild: (name: string | null) => void;
  /** Keep the bag changes made here in the open build. */
  onKeep: (layout: UiLayout) => void;
  /** A build code as the opponent (Arena). */
  onImportOpponent?: (code: string) => void;
  /** Phones: one part at a time. */
  only?: 'me' | 'opponent' | 'fight';
  /** The tab is showing (it's kept mounted while hidden). */
  visible?: boolean;
  /** The Build tab's Fight button (a new number each press; 0 = none). */
  runRequest?: number;
  onRunRequestHandled?: () => void;
  /** My HP / ATK / Block were edited in the "You" box (they're the account's: the same in every build). */
  onStatsChange?: (p: Profile) => void;
  /** Turns one of my build's pets on or off. */
  onPetActive?: (id: string, on: boolean) => void;
  /** Stats typed over in the Build page's Stats tab: they count in the fights here. */
  testStats?: StatTotals;
  onRevertStats?: () => void;
  /** Bonus ATK already gained this run (Meow Mage's Meow! carries over between fights), like "1.2M": saved with the build. */
  onCarriedAtk?: (atk: string) => void;
  /** What a counter status charged last round (Banshee's Hairpin: Scream). */
  onCarriedCounter?: (status: string, amount: string) => void;
  /** Sets the build's second hero (Endless Tower and Double Up play two heroes at once). */
  onPartner?: (id: string | null) => void;
  /** Opens the Profile page (the second hero's picker offers it while no heroes are saved). */
  onProfile?: () => void;
  /** The sidebar mode this page belongs to: only that mode's battles are shown (none = the old Arena / Raid / Chapter tabs). */
  section?: Section;
  /** The battle switched to the mode's kind on opening the page (not an edit of the build). */
  onModeSwitch?: (b: Battle) => void;
}

const TEMP = '\u0000temp';
const DEFAULT_BATTLE: Battle = { mode: 'stage', seed: 1, runs: 1 };
const CHAPTER_MODES = ['stage', 'boss_rush', 'gauntlet'];

export function BattleTab(p: Props) {
  const { data, layout, profile, layoutName, builds, onChange } = p;
  const b = p.battle ?? DEFAULT_BATTLE;
  const kind = kindOf(b);
  const inline: Inline | null = typeof b.enemy === 'object' ? b.enemy : null;
  const monster = typeof b.enemy === 'string' ? (data.enemies.get(b.enemy) ?? null) : null;
  const foeBuild = inline?.build ?? monster?.build ?? null;
  // Which conditional stats (boss DMG, PvP DMG) count in this battle: the others' auras are left out (user, 2026-12-12).
  const flags = useMemo(() => battleFlags(data, b), [data, b]);

  // Try-out moves: kept apart from the build until Keep. They belong to the bag they started from.
  const [myEdit, setMyEdit] = useState<{ base: UiLayout; layout: UiLayout } | null>(null);
  const [foeEdit, setFoeEdit] = useState<{ base: EnemyBuild; build: EnemyBuild } | null>(null);
  // Detailed stats open on both sides at once, to compare them (tester, 2026-10-20).
  const [statsShown, setStatsShown] = useState(false);
  // The setup changed under it (a pet turned on or off): the arrangement stays, with the pets' own items brought up to date.
  const { hideSpawns } = useSettings();
  const mine = useMemo(() => {
    if (!myEdit) return layout;
    if (myEdit.base === layout) return myEdit.layout;
    if (shopPart(data, myEdit.base) !== shopPart(data, layout)) return layout;
    const moved: UiLayout = { ...layout, placements: myEdit.layout.placements };
    return hideSpawns ? moved : withIds(syncSpawnPlacements(buildLoadout(data, profile, moved)) ?? moved);
  }, [myEdit, layout, data, profile, hideSpawns]);
  const foe = foeEdit && foeBuild && foeEdit.base === foeBuild ? foeEdit.build : foeBuild;
  const myChanged = mine !== layout;
  const foeChanged = !!foe && foe !== foeBuild;
  // Artifact, blessings, skins and auras switched for the fights here (tester, 2026-12-28).
  const [switched, setSwitched] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    setMyEdit(null);
    setSwitched(new Set());
  }, [layoutName]);

  // Raids have no pets (owner, 2026-12-25): the page shows my build without them and their items.
  const noPets = kind === 'raid' && data.config?.modes.raid?.pets === false;
  const setup = useMemo(() => withSwitched(profile, switched), [profile, switched]);
  // A skin that's off takes its items out of the bag.
  const shown = useMemo(() => (setup === profile || hideSpawns ? mine : withIds(syncSpawnPlacements(buildLoadout(data, setup, mine)) ?? mine)), [data, setup, profile, mine, hideSpawns]);
  const myLoadout = useMemo(() => {
    const lo = buildLoadout(data, setup, shown);
    return withTestStats(noPets ? withoutPets(lo) : lo, p.testStats ?? {});
  }, [data, setup, shown, noPets, p.testStats]);
  // What in my build gains Total ATK that stays between fights (Meow!): then the % already gained can be typed in.
  const carryNames = useMemo(() => carryOverAtkSources(myLoadout), [myLoadout]);
  const counters = useMemo(() => carriedCounterSources(myLoadout), [myLoadout]);
  const sideTiles = (carryNames.length > 0 && !!p.onCarriedAtk) || (counters.length > 0 && !!p.onCarriedCounter);
  // The item browser for my bag here (user, 2026-10-22): closes when a battle runs or the tab is left.
  const [browsing, setBrowsing] = useState(false);
  const [foeBrowsing, setFoeBrowsing] = useState(false);
  useEffect(() => {
    if (!p.visible) setBrowsing(false);
    if (!p.visible) setFoeBrowsing(false);
  }, [p.visible]);
  /** The Fight button found no opponent: the opponent box is marked until one is picked (then it runs). */
  const [needEnemy, setNeedEnemy] = useState(false);
  const supplyIds = useMemo(() => new Set(availableSupplies(myLoadout).map((s) => s.item.id)), [myLoadout]);
  /** An item from the browser into my bag here, in the first free spot (a try-out like moves). */
  const addToMine = (itemId: string) => {
    const def = data.items.get(itemId) ?? data.gear.get(itemId);
    const fp = def ? footprintOf(def) : null;
    const at = fp ? firstSpot(myLoadout.layout, fp) : null;
    if (!at) return;
    setMyEdit({ base: layout, layout: addPlacement(mine, { item: itemId, ...at, supply: false }).layout });
  };
  const fightBattle: Battle = foeChanged && inline ? { ...b, enemy: { ...inline, build: foe! } } : b;

  const kindBattle = (k: BattleKind): Battle => {
    const hasBuild = !!inline?.build;
    const typed = inline && !inline.build ? b.enemy : undefined;
    if (k === 'arena') return { ...b, mode: 'arena', enemy: hasBuild ? b.enemy : undefined, enemies: undefined, duration_s: undefined };
    if (k === 'raid') return { ...b, mode: 'raid', enemy: 'raid_boss', enemies: undefined, duration_s: undefined };
    if (k === 'dummy') return { ...b, mode: 'target_dummy', enemy: 'target_dummy', enemies: undefined };
    if (k === 'sandbox') return { ...b, mode: 'sandbox', enemy: typed ?? (monster && !monster.raid && monster.id !== 'target_dummy' ? b.enemy : undefined), enemies: undefined };
    if (k === 'endless') return { ...b, mode: 'endless_tower', enemy: undefined, enemies: undefined, duration_s: undefined };
    if (k === 'double_up') return { ...b, mode: 'double_up', enemy: undefined, enemies: undefined, duration_s: undefined };
    const ch = b.chapter ?? { number: 1, play: 'sandbox' as const, fight: 1 };
    const keep = hasBuild || b.enemy === 'raid_boss' || b.enemy === 'target_dummy' ? undefined : b.enemy;
    return { ...b, mode: chapterInfo(data, ch.number).bossChapter ? 'boss_rush' : 'stage', chapter: ch, enemy: keep, enemies: undefined, duration_s: b.mode === 'sandbox' ? undefined : b.duration_s };
  };
  const setKind = (k: BattleKind) => {
    if (k === kind) return;
    onChange(kindBattle(k));
  };
  // A mode's Battle page shows only that mode: switch to it on opening (this isn't an edit of the build).
  const sectionKinds = p.section ? SECTION_KINDS[p.section] : null;
  useEffect(() => {
    if (!sectionKinds || sectionKinds.includes(kind)) return;
    (p.onModeSwitch ?? onChange)(kindBattle(sectionKinds[0]!));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.section, kind]);

  const shownKinds: BattleKind[] = sectionKinds ?? ['arena', 'raid', 'chapter'];
  const modeBar = (
    <Panel id="battle.mode" title={p.section ? `${SECTION_TITLE[p.section]}: Battle` : 'Battle'} className="battle-mode">
      {p.onMode && (
        <div className="mode-picks" role="radiogroup" aria-label="Game mode">
          {MODES.map((m) => (
            <button key={m.id} role="radio" aria-checked={p.section === m.id} className={`small${p.section === m.id ? ' active' : ''}`} onClick={() => p.onMode!(m.id)}>
              <img src={navIcon(m.id)} alt="" aria-hidden="true" />
              {m.label}
            </button>
          ))}
        </div>
      )}
      <div className="row">
        {shownKinds.length > 1 && (
          <div className="tabs" role="tablist" aria-label="Kind of battle">
            {shownKinds.map((k) => (
              <button key={k} role="tab" aria-selected={kind === k} className={kind === k ? 'active' : ''} onClick={() => setKind(k)}>
                {KIND_LABEL[k]}
              </button>
            ))}
          </div>
        )}
        <span className="small muted">{KIND_TEXT[kind]}</span>
      </div>
    </Panel>
  );

  const shopItems = [...myLoadout.entries.values()].filter((e) => e.kind === 'item' && !e.supply && (e.def as { kind?: string }).kind !== 'pet_spawn');

  /** Computers: both sides' stats in the Fight box's place, with the bags and setups still in view (tester, 2026-12-28). */
  const statsPanel = statsShown && !p.only;
  const statsButton = !p.only && (
    <button className={`small${statsShown ? ' primary' : ''}`} aria-pressed={statsShown} onClick={() => setStatsShown((v) => !v)} title={statsShown ? 'Back to the fight' : 'Every stat and item with its numbers, under both bags'}>
      Detailed stats
    </button>
  );
  const me = (
    <Panel id="battle.me" title="You" tools={statsButton}>
      <div className="side-bag">
      <label className="row small" style={{ marginBottom: 6 }}>
        <span className="muted">Build</span>
        <select aria-label="Your build" value={layoutName || TEMP} onChange={(e) => p.onOpenBuild(e.target.value === TEMP ? null : e.target.value)} style={{ flex: 1 }}>
          <option value={TEMP}>Temp build</option>
          {builds.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
          {layoutName && !builds.includes(layoutName) && <option value={layoutName}>{layoutName} (not saved)</option>}
        </select>
      </label>
      <div className={sideTiles ? 'bag-with-side' : undefined}>
        <div className={sideTiles ? 'bag-with-side-in' : undefined}>
          <EditableBag data={data} profile={setup} layout={shown} scope="battle-me" fit={statsPanel} noPets={noPets} acceptsNew={browsing} onChange={(l) => setMyEdit({ base: layout, layout: l })} />
          {carryNames.length > 0 && p.onCarriedAtk && <CarriedAtkTile names={carryNames} value={layout.carried_atk ?? 0} onChange={p.onCarriedAtk} />}
          {p.onCarriedCounter && counters.map((c) => <CarriedCounterTile key={c.status} data={data} status={c.status} from={c.name} value={layout.carried_counters?.[c.status] ?? 0} onChange={(v) => p.onCarriedCounter!(c.status, v)} />)}
        </div>
      </div>
      <div className="row small bag-buttons">
        <button className="small" onClick={p.onEditMine} title="Open this build on the Build page">
          Edit
        </button>
        <button className={browsing ? 'primary small' : 'small'} aria-pressed={browsing} onClick={() => setBrowsing((v) => !v)} title="Click an item to try it in this bag, or drag it in. Your build stays as it is until you keep it">
          Add items
        </button>
        <TryOutBar
          changed={myChanged}
          what="your build"
          onKeep={() => {
            p.onKeep(mine);
            setMyEdit(null);
          }}
          onUndo={() => setMyEdit(null)}
        />
      </div>
      {browsing && (
        <div className="battle-browser">
          <ItemBrowser data={data} heroClass={buildClasses(myLoadout).join('+') || null} supplyIds={supplyIds} onPick={(e) => addToMine(e.id)} onEdit={() => {}} />
        </div>
      )}
      {kind === 'raid' && shopItems.length > 0 && (
        <div className="issue warning small">
          A raid bag has no shop items in game (only gear and starting equipment); this one has {shopItems.length}: {shopItems.slice(0, 5).map((e) => e.def.name).join(', ')}
          {shopItems.length > 5 ? ' …' : ''}. They fight here anyway.
        </div>
      )}
      </div>
      <div className="side-info">
      <SideSummary
        data={data}
        profile={noPets ? { ...profile, pets: [] } : profile}
        heroId={myLoadout.hero?.id ?? null}
        partnerId={myLoadout.partner?.id ?? null}
        flags={flags}
        stats={p.onStatsChange && { profile, onChange: p.onStatsChange }}
        switches={{
          flipped: switched,
          flip: (key) =>
            setSwitched((s) => {
              const next = new Set(s);
              if (!next.delete(key)) next.add(key);
              return next;
            }),
          onPet: p.onPetActive,
        }}
      />
      {switched.size > 0 && (
        <div className="row small try-out changed" role="status">
          <span className="warn">Changed for the fights here only, not in your build.</span>
          <button className="small" onClick={() => setSwitched(new Set())}>
            Undo
          </button>
        </div>
      )}
      {p.onRevertStats && <TestStatsChip tests={p.testStats ?? {}} onRevert={p.onRevertStats} />}
      {p.only && <DetailedStats loadout={myLoadout} label="My" shown={statsShown} onShown={setStatsShown} />}
      </div>
    </Panel>
  );

  const foeLoadout = useMemo(() => {
    if (!foe) return null;
    try {
      return buildLoadout(data, foe.profile, { placements: foe.placements, bag: foe.bag, enhanced_cells: foe.enhanced_cells });
    } catch {
      return null;
    }
  }, [data, foe]);

  // One click can make two edits (a gear piece, then its place in the bag): the second starts from the first.
  const foeNow = useRef({ base: foeBuild, tried: null as EnemyBuild | null });
  foeNow.current = { base: foeBuild, tried: foeChanged ? foe : null };
  /** Changes the opponent itself; a bag arrangement being tried out stays a try-out, with the same change. */
  const editFoe = (fn: (x: EnemyBuild) => EnemyBuild) => {
    const { base, tried } = foeNow.current;
    if (!inline || !base) return;
    const next = fn(base);
    const nextTried = tried && fn(tried);
    foeNow.current = { base: next, tried: nextTried };
    if (nextTried) setFoeEdit({ base: next, build: nextTried });
    onChange({ ...b, enemy: { ...inline, build: next } });
  };
  const foeSupplyIds = useMemo(() => new Set(foeLoadout ? availableSupplies(foeLoadout).map((x) => x.item.id) : []), [foeLoadout]);
  /** An item from the browser into the opponent's bag, in the first free spot (a try-out like moves). */
  const addToFoe = (itemId: string) => {
    const def = data.items.get(itemId) ?? data.gear.get(itemId);
    const fp = def ? footprintOf(def) : null;
    const at = fp && foe && foeLoadout ? firstSpot(foeLoadout.layout, fp) : null;
    if (!at || !foe) return;
    setFoeEdit({ base: foeBuild!, build: { ...foe, placements: addPlacement(withIds({ placements: foe.placements }), { item: itemId, ...at, supply: false }).layout.placements } });
  };

  const foeName = `${inline?.name ?? monster?.name ?? 'Opponent'}'s`;
  const foeSide = foe && foeLoadout && (
    <div className="foe-side" style={{ marginTop: 8 }}>
      <div className="side-bag">
      {inline ? (
        <EditableBag
          data={data}
          profile={foe.profile}
          layout={withIds({ placements: foe.placements, bag: foe.bag, enhanced_cells: foe.enhanced_cells })}
          scope="battle-foe"
          fit={statsPanel}
          acceptsNew={foeBrowsing}
          onChange={(l) => setFoeEdit({ base: foeBuild!, build: { ...foe, placements: l.placements } })}
        />
      ) : (
        <BagGrid loadout={foeLoadout} fit={statsPanel} issues={[]} selected={null} hovered={null} maskEdit={false} readOnly onSelect={() => {}} onHover={() => {}} onToggleMask={() => {}} onDrop={() => {}} onKey={() => {}} />
      )}
      {inline && (
        <div className="row small bag-buttons">
          <button className="small" aria-label="Edit the opponent on the Build page" onClick={p.onEditEnemy} title="Open it on the Build page: its storage, bag size and enhanced slots, and saving it as a build">
            Edit
          </button>
          <button className={foeBrowsing ? 'primary small' : 'small'} aria-pressed={foeBrowsing} aria-label="Add items to the opponent's bag" onClick={() => setFoeBrowsing((v) => !v)} title="Click an item to try it in this bag, or drag it in">
            Add items
          </button>
          <MaxFoeButton data={data} profile={foe.profile} onChange={(fp) => editFoe((b) => editProfile({ ...b, profile: fp }, () => {}))} />
          <TryOutBar
            changed={foeChanged}
            what={`${inline.name}'s build here`}
            onKeep={() => {
              onChange({ ...b, enemy: { ...inline, build: foe } });
              setFoeEdit(null);
            }}
            onUndo={() => setFoeEdit(null)}
          />
        </div>
      )}
      {inline && foeBrowsing && (
        <div className="battle-browser">
          <ItemBrowser data={data} heroClass={buildClasses(foeLoadout).join('+') || null} supplyIds={foeSupplyIds} onPick={(e) => addToFoe(e.id)} onEdit={() => {}} />
        </div>
      )}
      </div>
      <div className="side-info">
      {inline ? (
        <div className="side-summary-cards" style={{ marginTop: 8 }}>
          <OpponentSetup
            data={data}
            build={foe}
            loadout={foeLoadout}
            flags={flags}
            stats={<StatsEditor profile={foe.profile} onChange={(fp) => editFoe((x) => ({ ...x, profile: { ...x.profile, basic_stats: fp.basic_stats } }))} scaleFrom={profile} label="Opponent " />}
            onEdit={editFoe}
          />
        </div>
      ) : (
        <SideSummary data={data} profile={foe.profile} heroId={foe.profile.active_hero} flags={flags} />
      )}
      {p.only && <DetailedStats loadout={foeLoadout} label={foeName} shown={statsShown} onShown={setStatsShown} />}
      </div>
    </div>
  );

  const twoHeroes = (
    <TwoHeroes data={data} profile={profile} heroId={layout.hero ?? null} partnerId={layout.partner_hero ?? null} onPartner={p.onPartner} onProfile={p.onProfile} />
  );
  const opponentBox =
    kind === 'arena' ? (
      <ArenaOpponent {...p} b={b} inline={inline} tools={foeSide ? statsButton : undefined}>
        {foeSide}
      </ArenaOpponent>
    ) : kind === 'raid' ? (
      <RaidBoss data={data} id={typeof b.enemy === 'string' ? b.enemy : 'raid_boss'} />
    ) : kind === 'dummy' ? (
      <TargetDummy data={data} />
    ) : kind === 'endless' ? (
      <EndlessTowerStub data={data}>{twoHeroes}</EndlessTowerStub>
    ) : kind === 'double_up' ? (
      <DoubleUpStub data={data}>{twoHeroes}</DoubleUpStub>
    ) : (
      <BattlePanel
        part="opponent"
        opponentTitle="Opponent"
        loadout={myLoadout}
        battle={b}
        onChange={onChange}
        layouts={builds}
        myBuild={p.myBuild}
        layoutAsBuild={p.layoutAsBuild}
        onEditEnemy={p.onEditEnemy}
        choices={kind === 'sandbox' ? ['typed', 'monsters'] : ['monsters', 'typed']}
        opponentHead={kind === 'chapter' ? <ChapterBox data={data} b={b} onChange={onChange} /> : undefined}
        opponentExtra={
          inline?.build ? (
            <div className="issue warning small" style={{ marginTop: 6 }}>
              This opponent is a player's build: fight it in the Arena.{' '}
              <button className="small" onClick={() => setKind('arena')}>
                Go to Arena
              </button>
            </div>
          ) : monster ? (
            <MonsterSummary enemy={monster} data={data} />
          ) : null
        }
      />
    );
  const opponent = (
    <div className={needEnemy ? 'need-enemy' : undefined}>
      {needEnemy && (
        <div className="issue need-enemy-note small" role="alert">
          <b>No enemy selected.</b> Pick one and the fight starts right away.
        </div>
      )}
      {opponentBox}
    </div>
  );

  const playthrough = kind === 'chapter' && b.chapter?.play === 'playthrough';
  const fight = (
    <div className="battle-fight">
      <BattlePanel
        part="fight"
        loadout={myLoadout}
        battle={fightBattle}
        // Settings changed here never keep the opponent's try-out moves.
        onChange={(nb) => onChange({ ...nb, enemy: b.enemy })}
        layouts={builds}
        myBuild={p.myBuild}
        layoutAsBuild={p.layoutAsBuild}
        onEditEnemy={p.onEditEnemy}
        modes={kind === 'chapter' ? CHAPTER_MODES : [b.mode]}
        showFights={kind === 'chapter'}
        runRequest={p.runRequest}
        onRunRequestHandled={p.onRunRequestHandled}
        onNeedEnemy={setNeedEnemy}
        onRun={() => {
          setBrowsing(false);
          setFoeBrowsing(false);
          setNeedEnemy(false);
          if (!p.only) setStatsShown(false);
        }}
        blocked={
          playthrough
            ? 'A full playthrough isn\'t built yet: use Sandbox for now.'
            : kind === 'endless' || kind === 'double_up'
              ? `${KIND_LABEL[kind]} isn't simulated yet: its monsters aren't entered.`
              : undefined
        }
      />
    </div>
  );

  if (p.only === 'me')
    return (
      <div className="main battle-tab one">
        {modeBar}
        {me}
      </div>
    );
  if (p.only === 'opponent')
    return (
      <div className="main battle-tab one">
        {modeBar}
        {opponent}
      </div>
    );
  if (p.only === 'fight') return <div className="main battle-tab one">{fight}</div>;
  return (
    <div className={`main battle-tab${statsPanel ? ` with-stats${p.visible ? ' fit-page' : ''}` : ''}`}>
      {!statsPanel && modeBar}
      {me}
      {opponent}
      {statsPanel && (
        <Panel
          title="Detailed stats"
          className="battle-stats"
          tools={
            <button className="small" onClick={() => setStatsShown(false)}>
              Back to the fight
            </button>
          }
        >
          <div className="battle-stats-side">
            {foe && foeLoadout && <h3 className="whose-stats">You</h3>}
            <StatsBody loadout={myLoadout} label="My" />
          </div>
          {foe && foeLoadout && (
            <div className="battle-stats-side">
              <h3 className="whose-stats">{inline?.name ?? monster?.name ?? 'Opponent'}</h3>
              <StatsBody loadout={foeLoadout} label={foeName} />
            </div>
          )}
        </Panel>
      )}
      {/* Kept while the stats are open, so the last fight's results are still there after. */}
      <div className="battle-fight-place" hidden={statsPanel}>
        {fight}
      </div>
    </div>
  );
}

/** The bag without what pets and skins put in it, to tell a rearranged bag from a changed setup. */
const shopPart = (data: GameData, l: UiLayout) =>
  JSON.stringify(l.placements.filter((x) => !['pet_spawn', 'skin_spawn'].includes(data.items.get(x.item)?.kind ?? '')).map((x) => [x.id, x.item, x.x, x.y, x.rotation]));

/** The monster of wave `wave` (1-based) in Endless Tower: which line, which of the lines' monsters, and its stat multiplier. */
export function endlessWave(cfg: NonNullable<GameData['config']>['endless_tower'], wave: number): { line: number; monster: number; statPct: number } | null {
  if (!cfg) return null;
  const cycle = cfg.lines * cfg.line_length;
  const inCycle = (wave - 1) % cycle;
  const monster = Math.floor(inCycle / cfg.line_length) + 1;
  const line = Math.floor((wave - 1) / cfg.line_length) + 1;
  const g = cfg.stat_growth_pct / 100;
  const statPct = 100 * (cfg.stat_growth === 'compound' ? (1 + g) ** (wave - 1) : 1 + g * (wave - 1));
  return { line, monster, statPct };
}

const NoMonsterData = ({ n }: { n: number }) => (
  <select aria-label={`Monster ${n}`} disabled value="">
    <option value="">No data yet</option>
  </select>
);

/** Endless Tower (not simulated yet): its lines and a wave calculator; the monsters are a stub. */
function EndlessTowerStub({ data, children }: { data: GameData; children?: ReactNode }) {
  const cfg = data.config!.endless_tower;
  const [wave, setWave] = useState(1);
  if (!cfg) return <Panel id="battle.opponent" title="Endless Tower"><div className="issue error small">Endless Tower isn't set up in config.yaml.</div></Panel>;
  const w = endlessWave(cfg, wave)!;
  return (
    <Panel id="battle.opponent" title="Endless Tower">
      <div className="issue warning small">No monster data yet: Endless Tower's monsters aren't entered, so it can't be fought yet.</div>
      {children}
      <h3>Monsters by line</h3>
      <div className="small muted">
        {cfg.waves} rounds, {data.config!.modes.endless_tower?.fight_seconds ?? 30} s each. Each line is {cfg.line_length} rounds of the same monster; after line {cfg.lines} (round {cfg.lines * cfg.line_length}) it starts again from monster 1.
      </div>
      <div className="line-grid">
        {Array.from({ length: cfg.lines }, (_, i) => (
          <label key={i} className="row small">
            <span className="muted" style={{ width: 140 }}>
              Line {i + 1} (rounds {i * cfg.line_length + 1}–{(i + 1) * cfg.line_length})
            </span>
            <NoMonsterData n={i + 1} />
          </label>
        ))}
      </div>
      <h3>Round</h3>
      <label className="row small">
        <span className="muted">Round</span>
        <input type="number" min={1} max={cfg.waves} value={wave} aria-label="Round" onChange={(e) => setWave(Math.max(1, Math.min(cfg.waves, Math.round(Number(e.target.value)) || 1)))} />
        <span>
          line {w.line} · monster {w.monster} · stats <b>{Math.round(w.statPct).toLocaleString()}%</b> of base
        </span>
      </label>
      <div className="small muted">
        Stats grow {cfg.stat_growth_pct}% every round ({cfg.stat_growth === 'compound' ? 'compounding' : 'flat, of the base'}).
      </div>
    </Panel>
  );
}

/** Double Up (not simulated yet): 3 lines, the 1st and 3rd with the same monster; the monsters are a stub. */
function DoubleUpStub({ data, children }: { data: GameData; children?: ReactNode }) {
  const cfg = data.config!.double_up;
  if (!cfg) return <Panel id="battle.opponent" title="Double Up"><div className="issue error small">Double Up isn't set up in config.yaml.</div></Panel>;
  const monsters = [...new Set(cfg.line_monsters)];
  return (
    <Panel id="battle.opponent" title="Double Up">
      <div className="issue warning small">No monster data yet: Double Up's monsters aren't entered, so it can't be fought yet.</div>
      {children}
      <h3>Monsters by line</h3>
      <div className="line-grid">
        {cfg.line_monsters.map((m, i) => (
          <label key={i} className="row small">
            <span className="muted" style={{ width: 120 }}>
              Line {i + 1} (monster {m})
            </span>
            {monsters.indexOf(m) === cfg.line_monsters.indexOf(m) && i === cfg.line_monsters.indexOf(m) ? <NoMonsterData n={m} /> : <span className="muted">same as line {cfg.line_monsters.indexOf(m) + 1}</span>}
          </label>
        ))}
      </div>
    </Panel>
  );
}
