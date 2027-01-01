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
import { chapterInfo, isBossWave } from '../../engine/chapters';
import { carriedCounterSources, carryOverAtkSources } from '../../engine/combat/skillSources';
import { syncSpawnPlacements, withoutPets } from '../../engine/combat/spawns';
import { withTestStats } from '../../engine/combat/setup';
import { type FightFlags, battleFlags, statApplies } from '../../engine/combat/relevance';
import type { GameData } from '../../engine/loader';
import { buildClasses, buildLoadout } from '../../engine/loadout';
import type { EnemyBuild, LayoutData, Profile } from '../../engine/model';
import { parseAbbrev } from '../../engine/numbers';
import { availableSupplies, validateLoadout } from '../../engine/validate';
import { footprintOf } from '../../engine/bag';
import { useDragLook, dragJustEnded } from '../drag';
import { dropInBag, firstSpot, keyOnSelected, landing, lookOf } from '../state/bagEdit';
import { type KeyAction, type UiLayout, addPlacement, withIds } from '../state/layoutOps';
import { ItemBrowser } from './ItemBrowser';
import { imageUrl } from '../staticData';
import { BagGrid, rarityColor } from './BagGrid';
import { Chip, ChipGroup, type ChipToggle, StatTile, StatusChip, Stars, Thumb } from './Chips';
import { BattlePanel, playerEnemy } from './BattlePanel';
import { DetailedStats, StatsBody } from './DetailedStats';
import { type StatTotals, TestStatsChip } from './TestStats';
import { switchKey, withSwitched } from '../battleSwitches';
import { useSettings } from '../settings';
import { StatsEditor } from './ProfileEditor';
import { LockPic, Pic } from './Pic';
import { assetUrl, classIcon, navIcon, statusIcon } from '../assets';
import { MODES } from './Sidebar';
import { Panel } from './Panel';
import { blessingValue } from '../state/blessingText';
import { artifactMainStat, artifactStarsOf } from '../../engine/artifacts';
import { AbbrevInput, HeroSelect } from './SetupEditors';
import { NumInput } from './NumInput';
import { editProfile } from '../state/opponentEdit';
import { MaxFoeButton } from './MaxFoe';
import { OpponentSetup } from './OpponentSetup';
import { ImportCodeDialog } from './CodeDialogs';

type Battle = NonNullable<LayoutData['battle']>;
type Inline = Exclude<NonNullable<Battle['enemy']>, string>;
export type BattleKind = 'arena' | 'raid' | 'chapter' | 'endless' | 'double_up' | 'sandbox' | 'dummy';

/** The sidebar's game modes (user, 2026-12-12): each opens its own Build, Battle and Optimize pages. */
export type Section = 'chapter' | 'arena' | 'raid' | 'endless' | 'double_up' | 'testing';
/** The kinds of battle each mode's Battle page shows (Testing has two). */
const SECTION_KINDS: Record<Section, BattleKind[]> = {
  chapter: ['chapter'],
  arena: ['arena'],
  raid: ['raid'],
  endless: ['endless'],
  double_up: ['double_up'],
  testing: ['sandbox', 'dummy'],
};
const KIND_TEXT: Record<BattleKind, string> = {
  arena: 'Player against player: your build against another build (yours, a copy, or a build code someone shared). Both bags can be rearranged.',
  raid: 'A fixed raid boss for 15 s; when time is up you are defeated. What counts is the damage you deal.',
  chapter: 'Pick a chapter and which of its enemies to fight.',
  endless: "100 rounds with two heroes. The same monster for 4 rounds in a row (a line), 7 lines, then it starts over; monsters get stronger every round.",
  double_up: 'A chapter in 3 lines with two heroes; lines 1 and 3 have the same monster.',
  sandbox: 'Set up anything: the time limit, the enemy, its stats, attacks and items, then fight.',
  dummy: 'An HP sponge that never attacks: see how much damage per second your build does over the time limit.',
};
const KIND_LABEL: Record<BattleKind, string> = { arena: 'Arena', raid: 'Raid', chapter: 'Chapter', endless: 'Endless Tower', double_up: 'Double Up', sandbox: 'Sandbox', dummy: 'Target dummy' };

interface Props {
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

const MODE_KIND: Record<string, BattleKind> = { arena: 'arena', raid: 'raid', endless_tower: 'endless', double_up: 'double_up', sandbox: 'sandbox', target_dummy: 'dummy' };
const kindOf = (b: Battle | undefined): BattleKind => MODE_KIND[b?.mode ?? ''] ?? 'chapter';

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
      <div className="row small" style={{ marginTop: 4 }}>
        <button className={browsing ? 'primary small' : 'small'} aria-pressed={browsing} onClick={() => setBrowsing((v) => !v)} title="Add items to this bag here (a try-out, like moving them)">
          Edit
        </button>
        {browsing && <span className="muted">Click an item to add it, or drag it into the bag. Closes when you run a battle.</span>}
      </div>
      {browsing && (
        <div className="battle-browser">
          <ItemBrowser data={data} heroClass={buildClasses(myLoadout).join('+') || null} supplyIds={supplyIds} onPick={(e) => addToMine(e.id)} onEdit={() => {}} />
        </div>
      )}
      <TryOutBar
        changed={myChanged}
        what="your build"
        onKeep={() => {
          p.onKeep(mine);
          setMyEdit(null);
        }}
        onUndo={() => setMyEdit(null)}
      />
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
        <div className="row small" style={{ marginTop: 4 }}>
          <button className={foeBrowsing ? 'primary small' : 'small'} aria-pressed={foeBrowsing} aria-label="Edit the opponent's items" onClick={() => setFoeBrowsing((v) => !v)} title="Add items to this bag here (a try-out, like moving them)">
            Edit
          </button>
          <button className="small" onClick={p.onEditEnemy} title="Its storage, bag size and enhanced slots, and saving it as a build">
            Open in the Build page
          </button>
          <MaxFoeButton data={data} profile={foe.profile} onChange={(fp) => editFoe((b) => editProfile({ ...b, profile: fp }, () => {}))} />
          {foeBrowsing && <span className="muted">Click an item to add it, or drag it into the bag.</span>}
        </div>
      )}
      {inline && foeBrowsing && (
        <div className="battle-browser">
          <ItemBrowser data={data} heroClass={buildClasses(foeLoadout).join('+') || null} supplyIds={foeSupplyIds} onPick={(e) => addToFoe(e.id)} onEdit={() => {}} />
        </div>
      )}
      {inline && (
        <TryOutBar
          changed={foeChanged}
          what={`${inline.name}'s build here`}
          onKeep={() => {
            onChange({ ...b, enemy: { ...inline, build: foe } });
            setFoeEdit(null);
          }}
          onUndo={() => setFoeEdit(null)}
        />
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

/** "You moved items here": keep them in the build, or undo. */
/** The bonus ATK a carry-over skill already gained this run (the stats page adds it to base ATK): fights start with it. */
function CarriedAtkTile({ names, value, onChange }: { names: string[]; value: string | number; onChange: (atk: string) => void }) {
  const short = names.map((n) => n.split(': ').at(-1)).join(' + ');
  return (
    <div className="carried-atk edit-tiles" title={`Bonus ATK that ${names.join(' and ')} already gained this run: the amount the stats page adds to your base ATK. Every fight starts with it.`}>
      <StatTile
        icon={statusIcon('Attack')}
        label={`${short} ATK`}
        value={
          <span className="carried-value">
            +
            <AbbrevInput label={`${short} bonus ATK already gained`} value={value} onCommit={onChange} width={72} />
          </span>
        }
      />
    </div>
  );
}

/** How much a counter status charged last round, for an artifact that carries part of it over. */
function CarriedCounterTile({ data, status, from, value, onChange }: { data: GameData; status: string; from: string; value: string | number; onChange: (amount: string) => void }) {
  const name = data.statuses.get(status)?.name ?? status;
  return (
    <div className="carried-atk edit-tiles" title={`The ${name} ${from} charged in the previous round. Its artifact starts this battle with part of it.`}>
      <StatTile
        icon={statusIcon(name)}
        label={`Last ${name}`}
        value={
          <span className="carried-value">
            <AbbrevInput label={`${name} charged last round`} value={value} onCommit={onChange} width={72} />
          </span>
        }
      />
    </div>
  );
}

function TryOutBar({ changed, what, onKeep, onUndo }: { changed: boolean; what: string; onKeep: () => void; onUndo: () => void }) {
  if (!changed) return <div className="small muted try-out">Drag items to try another arrangement here; you choose whether to keep it.</div>;
  return (
    <div className="row small try-out changed" role="status">
      <span className="warn">Moved here, not in {what} yet.</span>
      <button className="primary small" onClick={onKeep}>
        Keep it
      </button>
      <button className="small" onClick={onUndo}>
        Undo
      </button>
    </div>
  );
}

/** A bag whose items can be moved, turned and removed here (new ones dropped in from the item browser while it's open). */
function EditableBag({ data, profile, layout, scope, onChange, acceptsNew = false, noPets = false, fit = false }: { noPets?: boolean; /** Shrink to show the whole bag (BagGrid). */ fit?: boolean; data: GameData; profile: Profile; layout: UiLayout; scope: string; onChange: (l: UiLayout) => void; acceptsNew?: boolean }) {
  const lo = useMemo(() => (noPets ? withoutPets(buildLoadout(data, profile, layout)) : buildLoadout(data, profile, layout)), [data, profile, layout, noPets]);
  const issues = useMemo(() => validateLoadout(lo), [lo]);
  const [sel, setSel] = useState<string | null>(null);
  const [hov, setHov] = useState<string | null>(null);
  useDragLook(scope, (d) => lookOf(lo, d));
  const key = (a: KeyAction) => {
    if (!sel) return;
    const r = keyOnSelected(layout, lo, sel, a);
    if (!r) return;
    if (r.layout) onChange(r.layout);
    setSel(r.selected);
  };
  return (
    <div
      className="editable-bag"
      onClick={(e) => {
        if (!dragJustEnded() && !(e.target as HTMLElement).closest('.item-cell')) setSel(null);
      }}
    >
      <BagGrid
        loadout={lo}
        issues={issues}
        selected={sel}
        hovered={hov}
        maskEdit={false}
        scope={scope}
        fit={fit}
        onSelect={setSel}
        onRotate={() => key('rotate')}
        onHover={setHov}
        onToggleMask={() => {}}
        dropTarget={(d, x, y) => landing(lo, d, x, y)}
        acceptsNew={acceptsNew}
        onDrop={(d, x, y) => {
          const at = landing(lo, d, x, y);
          if (!at) return;
          const r = dropInBag(layout, d, at);
          onChange(r.layout);
          setSel(r.selected);
        }}
        onKey={key}
      />
      {sel && <div className="small muted">Arrows move it, space or another click turns it, Delete removes it.</div>}
    </div>
  );
}

/** An opponent to fill in from nothing: no hero, gear, pets or items; my HP / ATK / Block to start from. */
const emptyBuild = (mine: EnemyBuild): EnemyBuild => ({
  profile: { ...mine.profile, active_hero: null, gear: { weapon: null, shield: null, rings: [], gloves: [] }, pets: [], equipped_skins: [], skin_quests_done: [], skin_quests_forced: [] },
  placements: [],
});

/** Arena: the opponent is a build (one of mine, a copy of mine, or a file). */
function ArenaOpponent({ b, inline, builds, layoutAsBuild, myBuild, onChange, onImportOpponent, tools, children }: Props & { b: Battle; inline: Inline | null; tools?: ReactNode; children: ReactNode }) {
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const from = inline?.build?.source_layout && inline.name === inline.build.source_layout ? inline.build.source_layout : '';
  return (
    <Panel id="battle.opponent" title="Opponent" tools={tools}>
      <div className="row small">
        <select
          aria-label="Opponent build"
          value={inline?.build ? (from ? `b:${from}` : 'current') : ''}
          style={{ flex: 1, minWidth: 0 }}
          onChange={async (e) => {
            const v = e.target.value;
            setError(null);
            if (v === 'copy') return onChange({ ...b, enemy: playerEnemy('Copy of my build', myBuild()) });
            if (v === 'new') return onChange({ ...b, enemy: playerEnemy('New opponent', emptyBuild(myBuild())) });
            if (!v.startsWith('b:')) return;
            const name = v.slice(2);
            try {
              onChange({ ...b, enemy: playerEnemy(name, await layoutAsBuild(name)) });
            } catch (err) {
              setError(`Couldn't load "${name}": ${(err as Error).message}`);
            }
          }}
        >
          <option value="">— pick a build —</option>
          {inline?.build && !from && <option value="current">{inline.name}</option>}
          <option value="copy">A copy of my build</option>
          <option value="new">A new, empty opponent</option>
          {builds.length > 0 && (
            <optgroup label="My saved builds">
              {builds.map((n) => (
                <option key={n} value={`b:${n}`}>
                  {n}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        {onImportOpponent && (
          <button className="small" onClick={() => setImporting(true)} title="A build code someone shared">
            Import a build…
          </button>
        )}
        {importing && onImportOpponent && (
          <ImportCodeDialog
            title="Import a build code as the opponent"
            allowAccount={false}
            note="With a full profile in the code, the opponent plays with it; otherwise with your account."
            onClose={() => setImporting(false)}
            onImport={(code) => (onImportOpponent(code), setImporting(false))}
          />
        )}
      </div>
      {error && <div className="issue error small">{error}</div>}
      {!inline?.build && <div className="small muted" style={{ marginTop: 8 }}>The Arena is player against player: pick one of your builds, a copy of yours, or import a build code someone shared.</div>}
      {children}
    </Panel>
  );
}

/** Raid: the fixed boss. */
function RaidBoss({ data, id }: { data: GameData; id: string }) {
  const boss = data.enemies.get(id);
  if (!boss) return <Panel id="battle.opponent" title="Raid boss"><div className="issue error small">The raid boss ({id}) isn't in the data.</div></Panel>;
  return (
    <Panel id="battle.opponent" title="Raid boss">
      <MonsterSummary enemy={boss} data={data} picture={boss.image} />
      {!boss.verified && (
        <div className="issue warning small" style={{ marginTop: 8 }}>
          How hard it hits comes from recorded raids, in % of your max HP per hit:{' '}
          {boss.attacks.map((a) => `${a.name} ${a.pct_max_hp}% (Powerful Attack ${a.powerful_attack?.pct_max_hp}%)`).join(', ')}.
        </div>
      )}
      <div className="small muted" style={{ marginTop: 6 }}>
        A raid lasts 15 s. When time is up you're defeated, whatever protects you (Invincible too). The result is the damage you dealt.
      </div>
    </Panel>
  );
}

/** Chapter: which chapter, its enemies (not known yet), sandbox or full playthrough, which enemy. */
function ChapterBox({ data, b, onChange }: { data: GameData; b: Battle; onChange: (b: Battle) => void }) {
  const ch = b.chapter ?? { number: 1, play: 'sandbox' as const, fight: 1 };
  const info = chapterInfo(data, ch.number);
  const count = data.config!.chapters.count;
  const set = (patch: Partial<typeof ch>) => {
    const next = { ...ch, ...patch };
    const ni = chapterInfo(data, next.number);
    next.number = ni.number;
    next.fight = Math.min(next.fight, ni.enemies);
    // A boss chapter is a Boss Rush, another one a Stage (Gauntlet stays if picked).
    const mode = b.mode === 'gauntlet' ? 'gauntlet' : ni.bossChapter ? 'boss_rush' : 'stage';
    onChange({ ...b, chapter: next, mode });
  };
  return (
    <div className="chapter-box">
      <div className="row small">
        <span className="muted">Chapter</span>
        <button className="small" aria-label="Previous chapter" disabled={info.number <= 1} onClick={() => set({ number: info.number - 1 })}>
          −
        </button>
        <NumInput min={1} max={count} aria-label="Chapter" value={info.number} style={{ width: 64 }} onChange={(e) => set({ number: Number(e.target.value) || 1 })} />
        <button className="small" aria-label="Next chapter" disabled={info.number >= count} onClick={() => set({ number: info.number + 1 })}>
          +
        </button>
        <span className="muted">
          of {count} · {info.enemies} rounds
          {info.bossChapter ? ' (Boss Rush)' : info.lines.length > 1 ? ` in ${info.lines.length} lines` : ''}
          {info.sameAs ? ` · same enemies as chapter ${info.sameAs}, other base stats` : ''}
        </span>
      </div>
      <div className="chapter-format" aria-label="Chapter enemies">
        {info.lines.map((line, li) => (
          <div key={li} className="chapter-line" aria-label={`Line ${li + 1}`}>
            <span className="muted chapter-line-label">{info.bossChapter ? 'Bosses' : `Line ${li + 1}`}</span>
            {line.map((w) => {
              const boss = isBossWave(info, w);
              return (
                <button
                  key={w}
                  type="button"
                  className={`chip${info.known ? '' : ' unknown'}${boss ? ' boss' : ''}${ch.fight === w ? ' on' : ''}`}
                  title={`Round ${w}${boss ? ' (boss)' : ''}${info.known ? '' : ': not known yet'}`}
                  aria-pressed={ch.fight === w}
                  onClick={() => set({ fight: w })}
                >
                  {w}
                  {boss && !info.bossChapter && ' 👑'}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      {!info.known && (
        <div className="issue error small">
          Chapter {info.number}'s enemies aren't known yet{info.sameAs ? ` (nor chapter ${info.sameAs}'s)` : ''}. Pick a stand-in below to fight in the meantime.
        </div>
      )}
      <div className="row small" role="radiogroup" aria-label="Play">
        <label>
          <input type="radio" name="chapter-play" checked={ch.play !== 'playthrough'} onChange={() => set({ play: 'sandbox' })} /> Sandbox: fight one of its enemies
        </label>
        <label>
          <input type="radio" name="chapter-play" checked={ch.play === 'playthrough'} onChange={() => set({ play: 'playthrough' })} /> Full playthrough
        </label>
      </div>
      {ch.play === 'playthrough' ? (
        <div className="small muted">A full playthrough isn't built yet: it comes with a later update.</div>
      ) : (
        <label className="row small">
          <span className="muted">Enemy</span>
          <select aria-label="Chapter enemy" value={ch.fight} onChange={(e) => set({ fight: Number(e.target.value) })}>
            {Array.from({ length: info.enemies }, (_, i) => (
              <option key={i} value={i + 1}>
                Round {i + 1} of {info.enemies}
                {isBossWave(info, i + 1) ? ' (boss)' : ''}
                {info.known ? '' : ' (unknown)'}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}

/** A hero's portrait (or its class emblem) with name, stars and class. */
function HeroCard({ data, heroId, stars }: { data: GameData; heroId: string; stars: number | null }) {
  const hero = data.heroes.get(heroId);
  if (!hero) return null;
  return (
    <div className={`hero-mini${stars === null ? ' dim' : ''}`}>
      <Thumb src={hero.icon ? assetUrl(hero.icon) : classIcon(hero.class)} size={40} />
      <div>
        <div>
          <b>{hero.name}</b> {stars !== null ? <Stars n={stars} /> : <span className="warn small">not owned</span>}
        </div>
        <div className="small muted">
          <Thumb src={classIcon(hero.class)} size={12} /> {hero.class}
        </div>
      </div>
    </div>
  );
}

/** The bag without what pets and skins put in it, to tell a rearranged bag from a changed setup. */
const shopPart = (data: GameData, l: UiLayout) =>
  JSON.stringify(l.placements.filter((x) => !['pet_spawn', 'skin_spawn'].includes(data.items.get(x.item)?.kind ?? '')).map((x) => [x.id, x.item, x.x, x.y, x.rotation]));

/** What a side fights with, as pictures. hideStats: HP / ATK / Block are edited right above it, so they aren't repeated. */
/** Editable HP / ATK / Block in the summary: whose profile and where edits go. */
type SummaryStats = { profile: Profile; onChange: (p: Profile) => void };

/** Which chips are switches: `flip` changes one for the fights here, `onPet` turns a pet of the build on or off. */
interface SummarySwitches {
  flipped: ReadonlySet<string>;
  flip: (key: string) => void;
  onPet?: (id: string, on: boolean) => void;
}

export function SideSummary({ data, profile, heroId, hideStats = false, partnerId = null, flags, stats, switches }: { data: GameData; profile: Profile; heroId: string | null; hideStats?: boolean; partnerId?: string | null; flags?: FightFlags; stats?: SummaryStats; switches?: SummarySwitches }) {
  /** The switch of something that counts unless flipped (`counts` false: only when flipped). */
  const toggleOf = (key: string, name: string, counts = true): ChipToggle | undefined =>
    switches && { on: counts !== switches.flipped.has(key), label: `${name} in the fights here`, note: 'only for the fights here', onChange: () => switches.flip(key) };
  const owned = profile.heroes.find((h) => h.id === heroId);
  const partnerOwned = profile.heroes.find((h) => h.id === partnerId);
  const g = profile.gear;
  const gear = [g.weapon, g.shield, ...g.rings, ...g.gloves].filter((x): x is NonNullable<typeof g.weapon> => !!x);
  const artifact = g.weapon ? data.gear.get(g.weapon.id)?.artifact : undefined;
  const artifactStars = g.weapon ? artifactStarsOf(profile, g.weapon.id) : null;
  const blessings = [owned, partnerOwned].flatMap((h) => (h?.blessings?.equipped ?? []).map((x, i) => ({ ...x, key: switchKey.blessing(h!.id, i) })));
  const skins = profile.equipped_skins ?? [];
  // Only the auras whose stat counts in this battle (no boss DMG in PvP, no PvP DMG against monsters).
  const auras = flags ? profile.auras.filter((a) => statApplies(data.auras.get(a.id)?.ownership?.stat, flags)) : profile.auras;
  return (
    <div className="side-summary-cards" style={{ marginTop: 8 }}>
      <div className="side-heroes">
        {heroId ? <HeroCard data={data} heroId={heroId} stars={owned ? owned.stars : null} /> : <span className="muted">No hero</span>}
        {partnerId && <HeroCard data={data} heroId={partnerId} stars={partnerOwned ? partnerOwned.stars : null} />}
        {stats ? (
          <StatsEditor profile={stats.profile} onChange={stats.onChange} />
        ) : !hideStats && (
          <div className="stat-tiles small-tiles">
            <StatTile icon={statusIcon('HP')} label="HP" value={String(profile.basic_stats.hp)} />
            <StatTile icon={statusIcon('Attack')} label="ATK" value={String(profile.basic_stats.atk)} />
            <StatTile icon={statusIcon('Block')} label="Block" value={String(profile.basic_stats.initial_block)} />
          </div>
        )}
      </div>
      <ChipGroup label="Gear">
        {gear.map((r, i) => {
          const def = data.gear.get(r.id);
          return <Chip key={i} src={def?.icon ? imageUrl(def.icon) : ''} name={def?.name ?? r.id} extra={`+${r.tier ?? 0}`} color={rarityColor(r.rarity)} title={`${def?.name ?? r.id}: ${r.rarity} +${r.tier ?? 0}`} />;
        })}
      </ChipGroup>
      {artifact && (
        <ChipGroup label="Artifact">
          {(() => {
            const key = switchKey.artifact(g.weapon!.id);
            const toggle = toggleOf(key, artifact.name, artifactStars !== null);
            // Not owned but switched on for the fights here: it counts at 0★.
            const counted = artifactStars ?? (toggle?.on ? 0 : null);
            const title = counted === null ? `${artifact.name}: not owned, so it does nothing` : `${artifact.name}: ${artifact.main_stat.text} +${artifactMainStat(data.config!, artifact, counted).amount}%`;
            const extra = counted === null ? '-' : <Stars n={counted} />;
            const pic = <LockPic locked={artifactStars === null} icon={artifact.icon} size={22} alt={artifact.name} />;
            return [
              toggle ? (
                <Chip key="artifact" pic={pic} name={artifact.name} extra={extra} title={title} toggle={toggle} />
              ) : (
                <span key="artifact" className={`chip${counted === null ? ' not-owned' : ''}`} title={title}>
                  {pic}
                  <span className="chip-name">{artifact.name}</span>
                  <span className="chip-extra">{extra}</span>
                </span>
              ),
            ];
          })()}
        </ChipGroup>
      )}
      {(() => {
        // Groups with something in them as chips; the empty ones on one line (no "none" walls).
        const groups: [string, ReactNode[]][] = [
          [
            'Blessings',
            blessings.map((x, i) => (
              <Chip key={i} name={data.blessings.get(x.id)?.name ?? x.id} extra={blessingValue(data, x)} color={rarityColor(x.rarity)} title={`${data.blessings.get(x.id)?.name ?? x.id}: ${blessingValue(data, x)} (${x.rarity})`} toggle={toggleOf(x.key, data.blessings.get(x.id)?.name ?? x.id)} />
            )),
          ],
          [
            'Pets',
            profile.pets.map((pt) => {
              const def = data.pets.get(pt.id);
              return <Chip key={pt.id} src={assetUrl(def?.icon)} name={def?.name ?? pt.id} extra={<Stars n={pt.stars} />} dim={!pt.active} title={pt.active || switches?.onPet ? undefined : 'Not active'} toggle={switches?.onPet && { on: pt.active, label: `${def?.name ?? pt.id} on`, note: 'in your build', onChange: (on) => switches.onPet!(pt.id, on) }} />;
            }),
          ],
          [
            'Skins',
            skins.map((id) => {
              const def = data.skins.get(id);
              const done = (profile.skin_quests_done ?? []).includes(id);
              return <Chip key={id} src={assetUrl(def?.icon)} name={def?.skill?.name ?? def?.name ?? id} extra={<Stars n={profile.skins.find((x) => x.id === id)?.stars ?? 0} />} title={done ? 'Quest done' : undefined} toggle={toggleOf(switchKey.skin(id), def?.name ?? id)} />;
            }),
          ],
          [
            'Auras',
            auras.map((a) => {
              const def = data.auras.get(a.id);
              return <Chip key={a.id} src={assetUrl(def?.icon)} name={def?.name ?? a.id} extra={<Stars n={a.stars} />} toggle={toggleOf(switchKey.aura(a.id), def?.name ?? a.id)} />;
            }),
          ],
        ];
        const empty = groups.filter(([l, c]) => !c.length && !(l === 'Auras' && profile.auras.length)).map(([l]) => l.toLowerCase());
        return (
          <>
            {groups
              .filter(([, c]) => c.length)
              .map(([label, chips]) => (
                <ChipGroup key={label} label={label}>
                  {chips}
                </ChipGroup>
              ))}
            {empty.length > 0 && <div className="small muted empty-groups">No {empty.length > 1 ? `${empty.slice(0, -1).join(', ')} or ${empty.at(-1)}` : empty[0]}</div>}
          </>
        );
      })()}
    </div>
  );
}

type MonsterLike = {
  name: string;
  hp: string | number;
  atk: string | number;
  block: string | number;
  attacks: {
    name?: string;
    damage: string | number;
    pct_max_hp?: number;
    /** Missing: only something else sets it off. */
    cooldown?: number;
    /** Seconds until an attack lands (an assumption). */
    cast_s?: number;
    hits: number;
    on_hit?: { status: string; stacks: number; self?: boolean }[];
    powerful_attack?: { hits: number; damage: string | number; pct_max_hp?: number };
    image?: string;
  }[];
  /** The other items in its bag. */
  tools?: { name: string; effects: { text?: string }[]; image?: string }[];
  traits: string[];
  boss: boolean;
};

/** An attack's chip: a button when it can be selected (`open` given). */
function AttackChip({ open, onToggle, title, children }: { open?: boolean; onToggle: () => void; title?: string; children: ReactNode }) {
  if (open === undefined) return <span className="chip attack-chip" title={title}>{children}</span>;
  return (
    <button type="button" className={`chip attack-chip${open ? ' on' : ''}`} title={open ? undefined : title} aria-expanded={open} onClick={onToggle}>
      {children}
    </button>
  );
}

/** `picture`: the monster's own picture, when nothing beside it shows it already. */
export function MonsterSummary({ enemy, data, picture }: { enemy: MonsterLike; data?: GameData; picture?: string }) {
  // A weapon with a picture (the raid boss's) can be selected: its details open under the attacks (never over the bag).
  const [open, setOpen] = useState<number | null>(null);
  const picked = open === null ? undefined : enemy.attacks[open];
  const dmg = (a: { damage: string | number; pct_max_hp?: number }) =>
    [a.pct_max_hp ? `${a.pct_max_hp}% of your max HP` : '', a.damage && String(a.damage) !== '0' ? String(a.damage) : ''].filter(Boolean).join(' + ') || '0';
  const attackTitle = (a: MonsterLike['attacks'][number]) =>
    [
      a.cooldown !== undefined && `${dmg(a)} per hit, every ${a.cooldown}s`,
      a.powerful_attack && `Powerful Attack: ${a.powerful_attack.hits} hits of ${dmg(a.powerful_attack)}`,
    ]
      .filter(Boolean)
      .join('\n');
  // The same tool twice is one chip with a count.
  const tools = new Map<string, { image?: string; texts: string[]; count: number }>();
  for (const t of enemy.tools ?? []) {
    const known = tools.get(t.name) ?? { image: t.image, texts: [], count: 0 };
    known.count++;
    known.texts.push(...t.effects.flatMap((e) => e.text ?? []));
    tools.set(t.name, known);
  }
  return (
    <div className="side-summary-cards" style={{ marginTop: 8 }}>
      <div className="side-heroes">
        <div className="hero-mini">
          <Thumb src={picture ? imageUrl(picture) : statusIcon('Attack')} size={40} />
          <div>
            <div>
              <b>{enemy.name}</b> {enemy.boss && <span className="badge bad">boss</span>}
            </div>
            <div className="small muted">Monster</div>
          </div>
        </div>
        <div className="stat-tiles small-tiles">
          <StatTile icon={statusIcon('HP')} label="HP" value={parseAbbrev(enemy.hp) >= 1e18 ? '∞' : String(enemy.hp)} sub={parseAbbrev(enemy.hp) >= 1e18 ? "can't be beaten" : undefined} />
          <StatTile icon={statusIcon('Attack')} label="ATK" value={String(enemy.atk)} />
          <StatTile icon={statusIcon('Block')} label="Block" value={String(enemy.block)} />
        </div>
      </div>
      <ChipGroup label="Attacks">
        {enemy.attacks.map((a, i) => (
          <AttackChip key={i} open={a.image ? open === i : undefined} onToggle={() => setOpen(open === i ? null : i)} title={a.image && attackTitle(a)}>
            <Thumb src={a.image ? imageUrl(a.image) : statusIcon('Attack')} size={a.image ? 22 : 16} />
            <b>{a.image ? a.name : dmg(a)}</b>
            <span className="chip-extra">
              {[a.cooldown !== undefined && `${a.image ? '' : 'every '}${a.cooldown}s${a.hits > 1 ? ` ×${a.hits}` : ''}`, a.powerful_attack && `Powerful ×${a.powerful_attack.hits}`].filter(Boolean).join(', ')}
            </span>
            {data &&
              (a.on_hit ?? []).map((h, k) => (
                <span key={k} className="chip-extra" title={`On hit: ${h.self ? 'gains' : 'inflicts'} ${h.stacks} ${h.status}`}>
                  {h.self ? '+' : '→'} <StatusChip data={data} id={h.status} stacks={h.stacks} />
                </span>
              ))}
            {!data && a.on_hit?.length ? <span className="chip-extra">on hit {a.on_hit.map((h) => `${h.self ? 'gains' : 'inflicts'} ${h.stacks} ${h.status}`).join(', ')}</span> : null}
          </AttackChip>
        ))}
      </ChipGroup>
      {picked && (
        <dl className="attack-facts" aria-label={`${picked.name} details`}>
          {picked.cast_s !== undefined && (
            <>
              <dt>Cast time</dt>
              <dd>
                <b>{picked.cast_s}s</b> <span className="badge" title="The game doesn't show it. Worked out from fight recordings.">assumption</span>
              </dd>
            </>
          )}
          {picked.cooldown !== undefined && (
            <>
              <dt>Cooldown</dt>
              <dd>{picked.cooldown}s</dd>
            </>
          )}
          <dt>DMG</dt>
          <dd>{dmg(picked)}</dd>
          {picked.powerful_attack && (
            <>
              <dt>Powerful Attack</dt>
              <dd>
                {picked.powerful_attack.hits} hits of {dmg(picked.powerful_attack)}
              </dd>
            </>
          )}
        </dl>
      )}
      {tools.size > 0 && (
        <ChipGroup label="Tools">
          {[...tools].map(([name, t]) => (
            <Chip key={name} src={t.image ? imageUrl(t.image) : undefined} name={name} extra={t.count > 1 ? `×${t.count}` : undefined} title={t.texts.join('\n')} />
          ))}
        </ChipGroup>
      )}
      {enemy.traits.length > 0 && (
        <ChipGroup label="Traits">
          {enemy.traits.map((t) => {
            const d = data?.enemy_traits.get(t);
            return <Chip key={t} src={d?.icon ? assetUrl(d.icon) : undefined} name={d?.name ?? t.replace(/_/g, ' ')} title={d?.descriptions.join('\n')} />;
          })}
        </ChipGroup>
      )}
    </div>
  );
}


const SECTION_TITLE: Record<Section, string> = { chapter: 'Chapters', arena: 'Arena', raid: 'Raid', endless: 'Endless Tower', double_up: 'Double Up', testing: 'Testing' };

/** Testing → Target dummy: never attacks and can't be beaten; the result is the damage dealt per second. */
function TargetDummy({ data }: { data: GameData }) {
  const dummy = data.enemies.get('target_dummy');
  return (
    <Panel id="battle.opponent" title="Target dummy">
      {dummy ? <MonsterSummary enemy={dummy} data={data} /> : <div className="issue error small">The target dummy isn't in the data.</div>}
      <div className="small muted" style={{ marginTop: 6 }}>
        It never attacks and can't be beaten, so the fight always runs the whole time limit (set it below). The result is your damage and damage per second.
      </div>
    </Panel>
  );
}

/** Two heroes come with Double Up builds (being built separately). */
/** Endless Tower and Double Up play two heroes: the build's hero and its second hero (a double-up build). */
function TwoHeroes({ data, profile, heroId, partnerId, onPartner, onProfile }: { onProfile?: () => void; data: GameData; profile: Profile; heroId: string | null; partnerId: string | null; onPartner?: (id: string | null) => void }) {
  const owned = new Map(profile.heroes.map((h) => [h.id, h]));
  const hero = heroId ? data.heroes.get(heroId) : undefined;
  const partner = partnerId ? data.heroes.get(partnerId) : undefined;
  return (
    <div className="two-heroes" data-tour="battle.heroes">
      <h3>Heroes</h3>
      <div className="row small">
        <span className="muted" style={{ width: 90 }}>First hero</span>
        {hero ? (
          <span>
            <Pic icon={hero.icon} src={hero.icon ? undefined : classIcon(hero.class)} size={20} /> <b>{hero.name}</b> <span className="muted">{hero.class}</span>
          </span>
        ) : (
          <span className="muted">none: pick one in the Build page's Hero box</span>
        )}
      </div>
      <div className="row small">
        <span className="muted" style={{ width: 90 }}>Second hero</span>
        {onPartner ? (
          <HeroSelect data={data} owned={owned} value={partnerId} onChange={onPartner} label="Second hero" placeholder="— pick a second hero —" exclude={heroId} {...(hero ? { noClass: hero.class } : {})} onProfile={onProfile} />
        ) : partner ? (
          <b>{partner.name}</b>
        ) : (
          <span className="muted">none</span>
        )}
      </div>
      {!partner && <div className="issue warning small">This mode plays two heroes at once: pick a second hero. Their items, blessings, abilities and skill links all count for this build.</div>}
    </div>
  );
}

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
