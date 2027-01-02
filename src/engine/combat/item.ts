/** The combat item behind effects that never attack by themselves: skills, pets, skins and an enemy's tools. */
import type { CombatItem } from './types';

/** What an item has gained in battle so far: nothing. */
export const zeroDynamic = () => ({ haste_pct: 0, damage_pct: 0, accuracy_pct: 0, crit_chance_pct: 0, crit_damage_pct: 0, skill_damage_pct: 0, block_dmg_pct: 0, atk_dmg_pct: 0, atk_ratio_pct: 0 });

/** An item with effects only: no damage, cooldown or place in the bag. */
export function effectsOnlyItem(who: Pick<CombatItem, 'id' | 'itemId' | 'name' | 'side' | 'kind' | 'tags' | 'critDamagePct' | 'dotTargets' | 'effects'>): CombatItem {
  return {
    id: who.id,
    itemId: who.itemId,
    name: who.name,
    side: who.side,
    kind: who.kind,
    tags: who.tags,
    damage: null,
    baseCooldown: null,
    staticHastePct: 0,
    accuracy: null,
    critChancePct: 0,
    critDamagePct: who.critDamagePct,
    hits: 1,
    maxAttacks: null,
    alwaysHit: false,
    effects: who.effects,
    effectValues: {},
    dotTargets: who.dotTargets,
    skill: null,
    inflictMultiplier: [],
    temporary: false,
    origin: null,
    progress: 0,
    attacks: 0,
    dynamic: zeroDynamic(),
    sealedUntil: 0,
  };
}
