/** Changes to the build being edited, mine or the enemy's (bag, hero, profile), and undoing them. */
import { useEffect, useRef } from 'react';
import { applySetup, setupFromProfile, withHeroSkins, withPetStars } from '../../engine/layoutSetup';
import type { GameData } from '../../engine/loader';
import type { EnemyBuild, Profile } from '../../engine/model';
import { writeAccount, writeBuild } from '../../engine/saves';
import { type UiLayout, withIds } from '../state/layoutOps';
import { unmaxProfile } from '../state/maxAll';
import { DEFAULT_PROFILE } from './defaultProfile';
import type { Loadouts } from './useLoadouts';
import type { Messages } from './useMessages';
import { type Saves, accountOf } from './useSaves';

interface Inputs {
  data: GameData | null;
  saves: Saves;
  loadouts: Loadouts;
  messages: Messages;
  setSelected: (id: string | null) => void;
  setPinned: (key: string | null) => void;
}

export function useBuildEdit({ data, saves, loadouts, messages: { say, setMessage }, setSelected, setPinned }: Inputs) {
  const { account, setAccount, layout, setLayout, layoutName, setLayoutDirty, loadBuild } = saves;
  const { editingEnemy, maxAll, realProfile, profile } = loadouts;
  /** Earlier versions of the open build, newest last, for Ctrl+Z (user, 2026-10-22). Battle settings aren't kept. */
  const history = useRef<UiLayout[]>([]);
  useEffect(() => void (history.current = []), [layoutName]);
  /** markDirty false: not an edit of the build (opening a mode's Battle page switches its battle to that mode). */
  const editLayout = (fn: (l: UiLayout) => UiLayout, record = true, markDirty = true) => {
    // A warning about the bag as it was is out of date once it changes (user, 2026-10-22).
    setMessage((m) => (m?.error ? null : m));
    setLayout((l) => {
      const next = fn(l);
      if (record && next !== l && history.current.at(-1) !== l) {
        history.current.push(l);
        if (history.current.length > 100) history.current.shift();
      }
      return next;
    });
    if (markDirty) setLayoutDirty(true);
  };
  /** Back to the build as it was before the last change. */
  const undo = () => {
    const prev = history.current.pop();
    if (!prev) return say('Nothing to undo.');
    setLayout(prev);
    setLayoutDirty(true);
    setSelected(null);
    setPinned(null);
  };

  /** Edit the bag being shown: mine, or the enemy build's. */
  const editBag = (fn: (l: UiLayout) => UiLayout) => {
    if (!editingEnemy) return editLayout(fn);
    editLayout((l) => {
      const en = l.battle?.enemy;
      if (!en || typeof en !== 'object' || !en.build) return l;
      const b = en.build;
      const next = fn(withIds({ placements: b.placements, bag: b.bag, enhanced_cells: b.enhanced_cells, storage: b.storage }));
      const build: EnemyBuild = { ...b, placements: next.placements, bag: next.bag, enhanced_cells: next.enhanced_cells, storage: next.storage };
      return { ...l, battle: { ...l.battle!, enemy: { ...en, build } } };
    });
  };
  const setEnemyBuild = (fn: (b: EnemyBuild) => EnemyBuild) =>
    editLayout((l) => {
      const en = l.battle?.enemy;
      if (!en || typeof en !== 'object' || !en.build) return l;
      return { ...l, battle: { ...l.battle!, enemy: { ...en, build: fn(en.build) } } };
    });
  /**
   * An edit to my profile in the Build tab: the account-wide part (stars, blessings, HP / ATK / Block) goes to
   * the account (saved automatically), the rest (hero, gear, which pets and skins) to this build.
   */
  const editMyProfile = (edited: Profile) => {
    // Edits made on the maxed profile keep your own stars.
    const p = maxAll && realProfile ? unmaxProfile(data!, realProfile, edited) : edited;
    const acc = accountOf(withHeroSkins(withPetStars(p)));
    setAccount((cur) => (cur && writeAccount(cur, null) === writeAccount(acc, null) ? cur : acc));
    const heroId = p.active_hero ?? layout.hero ?? null;
    const setup = setupFromProfile(p, heroId);
    // A hero I don't own keeps whatever the build saved for it.
    if (heroId && !setup.hero) setup.hero = layout.setup?.hero?.id === heroId ? layout.setup.hero : { id: heroId, stars: 0, links: [], skin: null };
    const next: UiLayout = { ...layout, ...(heroId ? { hero: heroId } : {}), setup };
    if (writeBuild(next) !== writeBuild(layout)) editLayout((l) => ({ ...l, ...(heroId ? { hero: heroId } : {}), setup }));
  };
  const setBagProfile = (p: Profile) => {
    if (editingEnemy) setEnemyBuild((b) => ({ ...b, profile: p }));
    else editMyProfile(p);
  };
  /** Pick this build's hero: its blessings start empty unless the build already had them for that hero. */
  const setBuildHero = (heroId: string | null) =>
    editLayout((l) => {
      const keep = l.setup?.hero?.id === heroId ? l.setup.hero : heroId ? { id: heroId, stars: 0, links: [], skin: null } : undefined;
      const { hero: _old, ...rest } = l.setup ?? {};
      // The second hero of a double-up build can't also be the main hero.
      const second = l.partner_hero && l.partner_hero !== heroId ? l.partner_hero : undefined;
      // Nor one of the same class (user, 2026-12-29).
      const partner = second && heroId && data && !data.config?.dual_hero.same_class && data.heroes.get(second)?.class === data.heroes.get(heroId)?.class ? undefined : second;
      return { ...l, hero: heroId ?? undefined, partner_hero: partner, setup: { ...rest, ...(keep ? { hero: keep } : {}) } };
    });
  /** The second hero becomes the first one, whose skill link opens at 4★ instead of 8★ (user, 2026-12-29: "You can pick the order"). */
  const swapHeroes = () => {
    const [first, second] = [layout.hero, layout.partner_hero];
    if (!first || !second || !profile) return;
    // The skins the build brings stay: they're saved with the first hero.
    editMyProfile({ ...structuredClone(profile), active_hero: second });
    editLayout((l) => ({ ...l, partner_hero: first }), false);
  };
  /** My current build, as an enemy build (a starting point for the enemy). */
  const myBuild = (): EnemyBuild => ({
    profile: structuredClone({ ...(profile ?? DEFAULT_PROFILE), active_hero: layout.hero ?? profile?.active_hero ?? null }),
    placements: structuredClone(layout.placements),
    ...(layout.bag ? { bag: structuredClone(layout.bag) } : {}),
    ...(layout.enhanced_cells ? { enhanced_cells: structuredClone(layout.enhanced_cells) } : {}),
  });
  /** A saved build as an enemy build: its bag, and my account with the build's setup put in. */
  const layoutAsBuild = async (name: string): Promise<EnemyBuild> => {
    const l = (await loadBuild(name)).layout;
    return {
      source_layout: name,
      profile: applySetup(account ?? DEFAULT_PROFILE, l.setup),
      placements: l.placements,
      ...(l.bag ? { bag: l.bag } : {}),
      ...(l.enhanced_cells ? { enhanced_cells: l.enhanced_cells } : {}),
    };
  };
  return { editLayout, undo, editBag, setEnemyBuild, editMyProfile, setBagProfile, setBuildHero, swapHeroes, myBuild, layoutAsBuild };
}
export type BuildEdit = ReturnType<typeof useBuildEdit>;
