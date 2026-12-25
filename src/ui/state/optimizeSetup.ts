/**
 * What the Optimize page does in each game mode (user, 2026-12-24: "each mode needs its own tailored optimize mode"):
 * which rules its battles use, who they are against, and what counts as a better build.
 *
 * - Arena: beat other players' builds.
 * - Chapters and the sandbox: beat the enemy picked on the Battle page.
 * - Raid and the target dummy: deal the most damage.
 * - Endless Tower and Double Up: can't be fought yet, so there's nothing to optimize against.
 */
import { BattleSetupError } from '../../engine/combat/battle';
import { resolveEnemies } from '../../engine/combat/montecarlo';
import type { EnemyInput } from '../../engine/combat/setup';
import type { GameData } from '../../engine/loader';
import type { LayoutData } from '../../engine/model';
import type { BattleKind, Section } from '../components/BattleTab';

type Battle = NonNullable<LayoutData['battle']>;

export interface OptimizeSetup {
  kind: BattleKind;
  label: string;
  /** The battle mode (config `modes`) its battles are played in. */
  mode: string;
  goal: 'win' | 'damage';
  /** Shop items may be in the bag (not in raids). */
  shopItems: boolean;
  /** Pets can be on (not in raids). */
  pets: boolean;
  /** Who it's against: builds ticked here (Arena), or the enemy of the mode's Battle page. */
  against: 'builds' | 'enemy';
  enemy?: { name: string; fights: EnemyInput[]; picture?: string };
  /** Seconds per fight; not set where the mode's time can't be changed. */
  durationS?: number;
  /** Why it can't run (yet). */
  problem?: string;
  /** The problem is solved on the Battle page. */
  pickOnBattlePage?: boolean;
}

const LABEL: Record<BattleKind, string> = { arena: 'Arena', raid: 'Raid', chapter: 'Chapters', endless: 'Endless Tower', double_up: 'Double Up', sandbox: 'Sandbox', dummy: 'Target dummy' };
const CHAPTER_MODES = ['stage', 'boss_rush', 'gauntlet'];

/** The kind of battle a mode's Optimize page is for; Testing has two, picked on its Battle page. */
export function optimizeKind(section: Section, battle: Battle | undefined): BattleKind {
  if (section === 'testing') return battle?.mode === 'target_dummy' ? 'dummy' : 'sandbox';
  return section;
}

export function optimizeSetup(data: GameData, section: Section, battle: Battle | undefined): OptimizeSetup {
  const kind = optimizeKind(section, battle);
  const own = battle?.mode ?? 'stage';
  const mode = { arena: 'arena', raid: 'raid', endless: 'endless_tower', double_up: 'double_up', dummy: 'target_dummy', sandbox: 'sandbox', chapter: CHAPTER_MODES.includes(own) ? own : 'stage' }[kind];
  const rules = data.config?.modes[mode];
  const setup: OptimizeSetup = {
    kind,
    label: LABEL[kind],
    mode,
    goal: rules?.score === 'damage' ? 'damage' : 'win',
    shopItems: rules?.shop_items ?? true,
    pets: rules?.pets ?? true,
    against: kind === 'arena' ? 'builds' : 'enemy',
    // A time limit typed for another mode doesn't count here.
    durationS: rules?.fixed_time || own !== mode ? undefined : battle?.duration_s,
  };
  if (rules?.later) return { ...setup, problem: `${LABEL[kind]} can't be optimized yet: its monsters aren't entered, so there's nothing to fight.` };
  if (kind === 'arena') return setup;
  if (kind === 'chapter' && battle?.chapter?.play === 'playthrough') return { ...setup, problem: "A full playthrough isn't built yet: pick Sandbox on the Battle page.", pickOnBattlePage: true };
  // The enemy on the Battle page, unless it's still the one of another mode.
  const picked: Pick<Battle, 'mode' | 'enemy' | 'enemies'> =
    kind === 'raid' ? { mode, enemy: 'raid_boss' } : kind === 'dummy' ? { mode, enemy: 'target_dummy' } : own === mode ? { mode, enemy: battle?.enemy, enemies: battle?.enemies } : { mode };
  try {
    const fights = resolveEnemies(data, picked);
    const known = typeof picked.enemy === 'string' ? data.enemies.get(picked.enemy) : undefined;
    const names = [...new Set(fights.map((f) => f.name))].join(', ');
    return { ...setup, enemy: { name: kind === 'chapter' && battle?.chapter ? `${names} (chapter ${battle.chapter.number})` : names, fights, picture: known?.image ?? (known?.image_item ? data.items.get(known.image_item)?.image : undefined) } };
  } catch (e) {
    if (!(e instanceof BattleSetupError)) throw e;
    return { ...setup, problem: 'Pick who to fight on the Battle page first.', pickOnBattlePage: true };
  }
}

/** The bag this mode allows: a raid bag has no shop items, so they're left out (`left`; gear and starting equipment stay), and pets are off there, so their items go too. */
export function bagForMode<P extends { item: string; supply?: boolean }>(data: GameData, setup: Pick<OptimizeSetup, 'shopItems' | 'pets'>, all: P[]): { placements: P[]; left: P[] } {
  const placements = setup.pets ? all : all.filter((p) => data.items.get(p.item)?.kind !== 'pet_spawn');
  if (setup.shopItems) return { placements, left: [] };
  const left = placements.filter((p) => !p.supply && data.items.get(p.item)?.kind === 'item');
  return { placements: placements.filter((p) => !left.includes(p)), left };
}
