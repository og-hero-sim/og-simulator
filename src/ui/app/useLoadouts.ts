/** The builds as the engine sees them (mine, the enemy's, the one being edited) and the numbers worked out from them. */
import { stringify } from 'yaml';
import { useEffect, useMemo, useState } from 'react';
import { aggregateStats } from '../../engine/stats';
import { battleStartStats } from '../../engine/combat/battle';
import { resolveEnemy } from '../../engine/combat/montecarlo';
import { syncSpawnPlacements, wantedSpawns, withPetSpawns, withoutPets, withoutSpawnPlacements } from '../../engine/combat/spawns';
import { withTestStats } from '../../engine/combat/setup';
import { buildSynergyReport } from '../../engine/effects/synergy';
import { applySetup } from '../../engine/layoutSetup';
import { type GameData, loadProfile } from '../../engine/loader';
import { buildLoadout, buildValue } from '../../engine/loadout';
import type { LayoutData, Profile } from '../../engine/model';
import { availableSupplies, validateLoadout } from '../../engine/validate';
import { rarityColor } from '../components/BagGrid';
import { spriteOf } from '../components/Sprite';
import type { StatTotals } from '../components/TestStats';
import type { Settings } from '../settings';
import { type UiLayout, withIds } from '../state/layoutOps';
import { maxedProfile } from '../state/maxAll';
import type { Navigation } from './useNavigation';
import type { Saves } from './useSaves';

/** Modes where a build can play two heroes. */
const DUAL_SECTIONS: string[] = ['endless', 'double_up', 'testing'];
type InlineEnemy = Exclude<NonNullable<NonNullable<LayoutData['battle']>['enemy']>, string>;

interface Inputs {
  data: GameData | null;
  saves: Saves;
  settings: Settings;
  modeSection: Navigation['modeSection'];
}

export function useLoadouts({ data, saves: { account, layout, setLayout }, settings, modeSection }: Inputs) {
  /** Whose build the Build and Profile tabs edit: mine, or the typed-in enemy's (when it has a build). */
  const [side, setSide] = useState<'me' | 'enemy'>('me');
  /** Stats typed over to try things out (the Items box's Stats tab): never saved, in every fight until reverted. */
  const [testStats, setTestStats] = useState<StatTotals>({});

  /** My profile as the engine uses it: the account with this build's setup put in. */
  const realProfile = useMemo(() => (account ? applySetup(account, layout.setup) : null), [account, layout.setup]);
  // Max everything (Profile page, user 2026-12-13): builds see every hero, pet and skin owned at max stars.
  const maxAll = settings.maxEverything && !!data;
  const profile = useMemo(() => (realProfile && maxAll ? maxedProfile(data!, realProfile) : realProfile), [realProfile, maxAll, data]);

  // The enemy's build (when the typed-in enemy has one) is edited with the same Build / Profile tabs.
  const inlineEnemy: InlineEnemy | null = typeof layout.battle?.enemy === 'object' ? layout.battle.enemy : null;
  const enemyBuild = inlineEnemy?.build ?? null;
  const enemyName = inlineEnemy?.name ?? 'Enemy';
  const editingEnemy = side === 'enemy' && !!enemyBuild;
  const bagLayout: UiLayout = useMemo(
    () => (editingEnemy && enemyBuild ? withIds({ placements: enemyBuild.placements, bag: enemyBuild.bag, enhanced_cells: enemyBuild.enhanced_cells, storage: enemyBuild.storage }) : layout),
    [editingEnemy, enemyBuild, layout],
  );
  const bagProfile: Profile | null = editingEnemy && enemyBuild ? enemyBuild.profile : profile;
  /** Two heroes only play in Endless Tower, Double Up and Testing (user, 2026-12-12); elsewhere a saved second hero is kept but sits out. */
  const dualAllowed = DUAL_SECTIONS.includes(modeSection);
  const modeLayout = useMemo(() => (dualAllowed || !layout.partner_hero ? layout : { ...layout, partner_hero: undefined }), [layout, dualAllowed]);
  const ownLoadout = useMemo(() => (data && profile ? buildLoadout(data, profile, modeLayout) : null), [data, profile, modeLayout]);
  const playerLoadout = useMemo(() => (ownLoadout ? withTestStats(ownLoadout, testStats) : null), [ownLoadout, testStats]);
  // Raids have no pets (owner, 2026-12-25): the pages show the build without them; the build itself keeps its pets for the other modes.
  const noPets = modeSection === 'raid' && !editingEnemy && data?.config?.modes.raid?.pets === false;
  const loadout = useMemo(
    () => (editingEnemy ? (data && bagProfile ? buildLoadout(data, bagProfile, bagLayout) : null) : playerLoadout && noPets ? withoutPets(playerLoadout) : playerLoadout),
    [editingEnemy, data, bagProfile, bagLayout, playerLoadout, noPets],
  );
  // Pet and skin spawns are real items in my bag while the pet / skin is on, so they can be moved (user, 2026-11-06).
  // Not an edit of mine: no undo step, and the build isn't marked unsaved.
  useEffect(() => {
    if (!playerLoadout) return;
    // Hidden (user, 2026-12-14): out of the bag; the battle puts them in the first free spots.
    const next = settings.hideSpawns ? withoutSpawnPlacements(playerLoadout.data, playerLoadout.layoutData) : syncSpawnPlacements(playerLoadout);
    if (next) setLayout((l) => (l === layout ? withIds({ ...l, placements: next.placements, storage: next.storage }) : l));
  }, [playerLoadout, settings.hideSpawns]); // eslint-disable-line react-hooks/exhaustive-deps
  // Whether any pet or skin on this build puts items in the bag (the Pet spawns switch only shows then).
  const hasSpawns = useMemo(() => (playerLoadout ? wantedSpawns(noPets ? withoutPets(playerLoadout) : playerLoadout).size > 0 : false), [playerLoadout, noPets]);
  // The chapter's wave counts on the Chapters pages only: the saved battle can still be another mode's until its Battle page opens.
  const chapter = layout.battle?.chapter;
  const roundBattle = useMemo(() => (modeSection === 'chapter' && !editingEnemy ? { mode: 'stage', seed: 1, runs: 1, chapter } : null), [modeSection, editingEnemy, chapter]);
  const issues = useMemo(() => (loadout ? validateLoadout(loadout, roundBattle) : []), [loadout, roundBattle]);
  // Where pets' (and skins') spawned items land at the start of battle, to show over the bag.
  const spawned = useMemo(() => {
    if (!loadout) return [];
    try {
      const r = withPetSpawns(loadout);
      return [...r.loadout.layout.items.entries()]
        .filter(([id]) => id.startsWith('spawn:'))
        .map(([id, it]) => ({ id, name: String(it.def.name ?? ''), cells: it.cells, sprite: spriteOf(it.def as Parameters<typeof spriteOf>[0], it.placement.rotation), color: rarityColor('rarity' in it.def ? (it.def.rarity as string) : null) }));
    } catch {
      return [];
    }
  }, [loadout]);
  const value = useMemo(() => (loadout ? buildValue(loadout) : null), [loadout]);
  const stats = useMemo(() => (loadout ? aggregateStats(loadout) : null), [loadout]);
  const synergy = useMemo(() => (loadout ? buildSynergyReport(loadout) : new Map()), [loadout]);
  // Battle-start numbers for the side panel (against the layout's enemy, or a dummy).
  const startStats = useMemo(() => {
    if (!loadout || !data || editingEnemy) return null;
    try {
      return battleStartStats(loadout, resolveEnemy(data, layout.battle?.enemy));
    } catch {
      return null;
    }
  }, [loadout, data, editingEnemy, layout.battle?.enemy]);
  const supplyIds = useMemo(() => new Set(loadout ? availableSupplies(loadout).map((s) => s.item.id) : []), [loadout]);
  const profileIssues = useMemo(
    () => (data && bagProfile ? loadProfile({ path: 'profile', text: stringify(bagProfile) }, data).issues : []),
    [data, bagProfile],
  );
  return {
    side, setSide, testStats, setTestStats, realProfile, maxAll, profile, enemyBuild, enemyName, editingEnemy, bagLayout, bagProfile,
    dualAllowed, modeLayout, ownLoadout, playerLoadout, noPets, loadout, hasSpawns, issues, spawned, value, stats, synergy, startStats, supplyIds, profileIssues,
  };
}
export type Loadouts = ReturnType<typeof useLoadouts>;
