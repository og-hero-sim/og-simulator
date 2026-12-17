import type { GameData } from '../loader';
import type { LayoutData } from '../model';
import { resolveEnemies } from './montecarlo';
import { enemyKind } from './setup';

/** What kinds of fight a battle holds: a fight against a player (PvP) and/or against a boss. */
export interface FightFlags {
  pvp: boolean;
  boss: boolean;
}

/**
 * Stats that only count in some fights (the same rule as the engine's final DMG): boss DMG only against a boss,
 * PvP DMG only against a player. Every other stat always counts.
 */
export const CONDITIONAL_STATS: Record<string, keyof FightFlags> = {
  final_dmg_boss_increase: 'boss',
  final_dmg_pvp_increase: 'pvp',
};

export const statApplies = (stat: string | undefined, flags: FightFlags): boolean => {
  const need = stat ? CONDITIONAL_STATS[stat] : undefined;
  return !need || flags[need];
};

/**
 * Which kinds of fight a battle's settings hold, worked out like the engine's fight setup: a player opponent
 * (or a PvP mode) is never a boss; a monster is a boss when it's marked one or its fight is a mode's boss fight.
 */
export function battleFlags(data: GameData, battle: Pick<NonNullable<LayoutData['battle']>, 'mode' | 'enemy' | 'enemies'> | undefined): FightFlags {
  const mode = data.config?.modes[battle?.mode ?? 'stage'];
  const modePvp = mode?.pvp ?? false;
  const bossFights = new Set<number>(mode?.boss_fights ?? []);
  let enemies;
  try {
    enemies = resolveEnemies(data, battle);
  } catch {
    // No enemy picked yet: go by the mode alone.
    return { pvp: modePvp, boss: !modePvp && bossFights.size > 0 };
  }
  const flags: FightFlags = { pvp: false, boss: false };
  enemies.forEach((e, i) => {
    const player = modePvp || enemyKind(e, data) === 'player';
    if (player) flags.pvp = true;
    else if (bossFights.has(i + 1) || e.boss) flags.boss = true;
  });
  return flags;
}
