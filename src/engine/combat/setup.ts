/** My side of a battle, built from a loadout (SPEC §7): final stats, bag items and their effects. An enemy with a build is made the same way (enemy.ts). */
import { withStatTotals } from '../accountStats';
import { artifactAssumptions, artifactStarsOf, modEffects } from '../artifacts';
import { type Cell, type Rotation, footprintOf, placeFootprint, resolveDots } from '../bag';
import { activeEffects } from '../effects/resolve';
import type { Gear, Item } from '../loader';
import { type Loadout, buildBlessings, buildHeroIds, buildHeroNames, buildLoadout, copyName, copyNumbers } from '../loadout';
import { statBoostsItem } from '../model';
import { parseAbbrev, resolveRatio } from '../numbers';
import { aggregateStats, blessingTagBonus } from '../stats';
import { zeroDynamic } from './item';
import { activeSkins, carriesOverAtk, heroSkillSources, petSkillSources, skinSkillSources } from './skillSources';
import { withPetSpawns } from './spawns';
import type { CombatItem, CombatSkill, Combatant } from './types';

/** The build with some stats at typed-in totals (accountStats withStatTotals); the build itself when none are. */
export function withTestStats(loadout: Loadout, totals: Readonly<Record<string, number>>): Loadout {
  const profile = withStatTotals(loadout.data, loadout.profile, buildHeroIds(loadout), totals);
  return profile === loadout.profile ? loadout : buildLoadout(loadout.data, profile, loadout.layoutData);
}

/** The build's blessings (both heroes' in a double-up build) that only apply while a condition holds. */
function conditionalBlessings(loadout: Loadout): Combatant['conditionalStats'] {
  return buildBlessings(loadout).flatMap((b) => {
    const def = loadout.data.blessings.get(b.id);
    return def?.combat_bonus ? [{ stat: def.combat_bonus.stat, amount: b.value, when: def.combat_bonus.when, label: def.name }] : [];
  });
}

/** The build's blessings (both heroes' in a double-up build) that raise statuses inflicted or gained by tagged items. */
function taggedInflictBlessings(loadout: Loadout): NonNullable<Combatant['taggedInflict']> {
  return buildBlessings(loadout).flatMap((b) => {
    const def = loadout.data.blessings.get(b.id);
    return def?.item_inflict_statuses ? [{ tags: def.target_tags, statuses: def.item_inflict_statuses, pct: b.value }] : [];
  });
}

function buildSkill(gear: { skill?: Gear['skill'] }, loadout: Loadout, atk: number, attackDmg: number, basicAcc: number | null, basicCrit: number, tickS: number, critRate: number): CombatSkill | null {
  const s = gear.skill;
  if (!s || (s.damage === undefined && s.interval_s === undefined && !s.gauge)) return null;
  const cfg = loadout.data.config!;
  const ratio = s.damage ? resolveRatio(s.damage, cfg.observations.display_rounding).ratio : null;
  return {
    damage: ratio !== null ? { base: ratio * atk, typePct: cfg.combat.skill_damage_gets_attack_dmg ? attackDmg : 0 } : null,
    hits: s.hits ?? 1,
    intervalTicks: s.interval_s !== undefined ? Math.max(1, Math.round(s.interval_s / tickS)) : null,
    gauge: s.gauge ?? false,
    castTicks: s.cast_s ? Math.max(1, Math.round(s.cast_s / tickS)) : 0,
    spacingTicks: s.hit_spacing_s !== undefined ? Math.max(1, Math.round(s.hit_spacing_s / tickS)) : null,
    accuracy: s.accuracy ?? basicAcc,
    critChancePct: s.crit_chance !== undefined ? s.crit_chance + critRate : basicCrit,
    alwaysHit: s.always_hit ?? false,
    extraHitsStatus: s.extra_hits_per_status ?? null,
    bonusHits: 0,
    ticks: 0,
    gaugePct: 0,
    activations: 0,
  };
}

/**
 * DMG Reduction stats from my gear and artifacts (Staff of Vitality's "All DMG Reduction +12.5%", Flameheart's main
 * stat): battle reads reductions from combat stats, so they're carried over from the calculated stats.
 */
function playerReductions(detailed: Record<string, number>): Record<string, number> {
  return Object.fromEntries(Object.entries(detailed).filter(([k, v]) => /(^|_)dmg_reduction$/.test(k) && v !== 0));
}

export function buildPlayer(input: Loadout): { player: Combatant; loadout: Loadout; warnings: string[] } {
  const spawn = withPetSpawns(input);
  const loadout = spawn.loadout;
  const warnings = [...spawn.warnings];
  const cfg = loadout.data.config!;
  const { player: stats, items: final, issues } = aggregateStats(loadout);
  for (const i of issues) if (i.code === 'blessing_not_simulated' || i.code === 'gear_bonus_missing') warnings.push(i.message);
  // Artifact numbers not from the game (placed weapons only).
  const g = loadout.profile.gear;
  for (const ref of [g.weapon, g.shield, ...g.rings, ...g.gloves]) {
    const gear = ref ? loadout.data.gear.get(ref.id) : undefined;
    if (!gear?.artifact || ![...loadout.entries.values()].some((e) => e.kind === 'gear' && e.def.id === gear.id)) continue;
    for (const a of artifactAssumptions(cfg, gear, artifactStarsOf(loadout.profile, gear.id))) warnings.push(`Assumption — ${a}`);
  }
  const items: CombatItem[] = [];
  // What skin skills change in an item's own effects.
  const skinMods = activeSkins(loadout).flatMap(({ skin, stars }) => skin.item_mods.map((m) => ({ ...m, stars })));
  const copies = copyNumbers(loadout.layout);
  const enhancedCells = new Set((loadout.layoutData.enhanced_cells ?? []).map((c) => `${c.x},${c.y}`));
  for (const [id, placed] of loadout.layout.items) {
    const entry = loadout.entries.get(id);
    const s = final.get(id);
    if (!entry || !s) continue;
    const raw = entry.kind === 'item' ? (entry.def as Item).stats : ((entry.def as Gear).basic_attack ?? {});
    const p = placed.placement;
    items.push({
      id,
      itemId: entry.def.id,
      name: copyName(entry.def.name, copies.get(id)),
      side: 'player',
      kind: entry.kind,
      tags: entry.def.tags,
      rarity: entry.kind === 'gear' ? entry.gearRarity : (entry.def as Item).rarity,
      damage: s.damage ? { base: s.damage.base, typePct: s.damage.typePct.total } : null,
      baseCooldown: withCooldownDelta(s.cooldown?.base ?? null, spawn.cooldownDeltas.get(id), cfg.timing.tick_seconds),
      staticHastePct: s.haste.total,
      accuracy: s.accuracy?.total ?? null,
      critChancePct: s.critChance?.total ?? 0,
      critDamagePct: s.critDamage?.total ?? stats.detailed.crit_dmg ?? 100,
      hits: raw.hits ?? 1,
      castTicks: raw.cast_s ? Math.max(1, Math.round(raw.cast_s / cfg.timing.tick_seconds)) : 0,
      activatedCastTicks: (raw as Item['stats']).activated_cast_s ? Math.max(1, Math.round((raw as Item['stats']).activated_cast_s! / cfg.timing.tick_seconds)) : undefined,
      hitSpacingTicks: (raw as Item['stats']).hit_spacing_s ? Math.max(1, Math.round((raw as Item['stats']).hit_spacing_s! / cfg.timing.tick_seconds)) : 0,
      randomExtraHits: (raw as Item['stats']).random_extra_hits,
      autoCritWhen: (raw as Item['stats']).auto_crit_when,
      maxAttacks: (raw as Item['stats']).max_attacks ?? null,
      alwaysHit: (raw as Item['stats']).always_hit ?? false,
      effects: skinMods
        .filter((m) => m.item === entry.def.id)
        .reduce((list, m) => modEffects(list.map((x) => x.effect), m.mods, m.stars).map((effect, i) => ({ effect, index: list[i]!.index })), activeEffects(entry)),
      effectValues: entry.kind === 'item' ? (entry.def as Item).effect_values : {},
      dotTargets: resolveDots(loadout.layout, id).targets,
      // Gear skills, and gear-style skills on custom items.
      skill:
        entry.kind === 'gear' || (entry.def as Item).skill
          ? buildSkill(entry.def as Gear, loadout, stats.atk, stats.detailed.attack_dmg_increase ?? 0, s.accuracy?.total ?? null, s.critChance?.total ?? 0, cfg.timing.tick_seconds, stats.detailed.crit_rate ?? 0)
          : null,
      inflictMultiplier: spawn.multipliers.get(id) ?? {},
      cooldownDeltaS: spawn.cooldownDeltas.get(id),
      temporary: entry.kind === 'item' && (entry.def as Item).temporary,
      enhanced: placed.cells.some((c) => enhancedCells.has(`${c.x},${c.y}`)),
      origin: { x: p.x, y: p.y, rotation: p.rotation },
      progress: 0,
      attacks: 0,
      dynamic: zeroDynamic(),
      sealedUntil: 0,
    });
  }
  const player: Combatant = {
    side: 'player',
    name: buildHeroNames(loadout) || 'Hero',
    maxHp: stats.hp,
    hp: stats.hp,
    block: stats.initialBlock,
    atk: stats.atk,
    stats: stats.detailed,
    combatStats: playerReductions(stats.detailed),
    timedStats: [],
    immunities: new Set(),
    boss: false,
    statuses: new Map(),
    items,
    berserkEnabled: false,
    berserkStacks: 0,
    conditionalStats: conditionalBlessings(loadout),
    taggedInflict: taggedInflictBlessings(loadout),
    skillSources: [...heroSkillSources(loadout, warnings), ...petSkillSources(loadout), ...skinSkillSources(loadout, warnings)],
    atkPct: 0,
  };
  // Bonus ATK already gained this run (flat, as the stats page shows it), only while something in the build carries
  // it over (user, 2026-12-12): as the Total ATK % it is of my ATK, so hits keep stacking their % on top.
  const carried = parseAbbrev(loadout.layoutData.carried_atk ?? 0);
  if (carried > 0 && stats.atk > 0 && carriesOverAtk([...player.items, ...(player.skillSources ?? [])])) player.atkPct = (100 * carried) / stats.atk;
  return { player, loadout, warnings };
}

/** A Base Cooldown changed by a pet's star effect, never below one tick. No cooldown stays none. */
export function withCooldownDelta(base: number | null, deltaS: number | undefined, tickS: number): number | null {
  if (base === null || !deltaS) return base;
  return Math.max(tickS, base + deltaS);
}

/**
 * A combat item for an item that appears mid-battle (transform_item), at the same bag position.
 * Uses global bonuses and blessing tag bonuses; bonuses from other items' start-of-battle effects
 * don't apply to it (they already resolved).
 */
export function combatItemFromDef(loadout: Loadout, player: Combatant, def: Item, id: string, origin: NonNullable<CombatItem['origin']>, occupantAt: (c: Cell) => string | undefined): CombatItem {
  const st = player.stats;
  const s = def.stats;
  const ratio = s.damage ? resolveRatio(s.damage, loadout.data.config!.observations.display_rounding).ratio : null;
  const typePct =
    (def.tags.includes('weapon') ? (st.attack_dmg_increase ?? 0) : 0) + [...loadout.data.stats.values()].filter((d) => statBoostsItem(d, def)).reduce((a, d) => a + (st[d.id] ?? 0), 0) + blessingTagBonus(loadout, def.tags);
  const fp = footprintOf(def);
  const dots = fp ? placeFootprint(fp, { x: origin.x, y: origin.y, rotation: origin.rotation as Rotation }).dots : [];
  const dotTargets = [...new Set(dots.map(occupantAt).filter((x): x is string => !!x && x !== id))];
  return {
    id,
    itemId: def.id,
    name: def.name,
    side: 'player',
    kind: 'item',
    tags: def.tags,
    damage: ratio !== null ? { base: ratio * player.atk, typePct } : null,
    baseCooldown: s.cooldown ?? null,
    staticHastePct: st.item_haste ?? 0,
    accuracy: s.accuracy !== undefined ? s.accuracy + (st.accuracy_bonus ?? 0) : null,
    critChancePct: (s.crit_chance ?? 0) + (st.crit_rate ?? 0),
    critDamagePct: (st.crit_dmg ?? 100) + (s.crit_damage ?? 0),
    hits: s.hits ?? 1,
    maxAttacks: s.max_attacks ?? null,
    alwaysHit: s.always_hit ?? false,
    effects: def.effects.map((effect, index) => ({ effect, index })),
    effectValues: def.effect_values,
    dotTargets,
    skill: null,
    inflictMultiplier: {},
    temporary: def.temporary,
    origin,
    progress: 0,
    attacks: 0,
    dynamic: zeroDynamic(),
    sealedUntil: 0,
  };
}
