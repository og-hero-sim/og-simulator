/** The enemy's side of a battle: a monster typed in or from data/enemies.yaml, or a player's build. */
import type { GameData } from '../loader';
import { type Loadout, buildLoadout } from '../loadout';
import { type EnemyData, ItemEffectSchema } from '../model';
import { parseAbbrev } from '../numbers';
import { buildPlayer } from './setup';
import { zeroDynamic } from './skillSources';
import type { CombatItem, Combatant } from './types';

/** An enemy from data/enemies or typed into a layout. */
export type EnemyInput = Omit<EnemyData, 'source' | 'verified' | 'url' | 'observed_with'> & { source?: string; verified?: boolean };

/** Does the enemy's build hold player items (shop items or gear, not items made in the enemy item editor)? */
export function hasPlayerItems(data: GameData, e: { build?: { placements: { item: string }[] } }): boolean {
  return (e.build?.placements ?? []).some((p) => data.gear.has(p.item) || (data.items.has(p.item) && !data.items.get(p.item)!.enemy_item));
}

/** Monster or player (PvP). Unless set, a player when its build has player items (without data: when it has a build). */
export const enemyKind = (e: { kind?: 'monster' | 'player'; build?: { placements: { item: string }[] } }, data?: GameData): 'monster' | 'player' =>
  e.kind ?? (e.build ? (!data || hasPlayerItems(data, e) ? 'player' : 'monster') : 'monster');

/** Instance-id prefix for an enemy's items (kept apart from mine in reports and lookups). */
export const enemyPrefix = (index: number) => (index > 0 ? `enemy${index + 1}:` : 'enemy:');

/**
 * An enemy fought as a player. A player is never a boss, and monster-only settings (DMG reduction, starting statuses,
 * resistances, vulnerabilities, immunities) never apply to one (user, 2026-10-18). `ignored`: the ones it had.
 */
export function asPlayer(enemy: EnemyInput): { input: EnemyInput; ignored: string[] } {
  const ignored = [
    enemy.damage_reduction ? 'DMG reduction' : '',
    enemy.starting_statuses?.length ? 'starting statuses' : '',
    Object.keys(enemy.resistances ?? {}).length ? 'resistances' : '',
    Object.keys(enemy.vulnerabilities ?? {}).length ? 'vulnerabilities' : '',
    enemy.immunities?.length ? 'immunities' : '',
  ].filter(Boolean);
  return { input: { ...enemy, boss: false, damage_reduction: 0, starting_statuses: [], resistances: {}, vulnerabilities: {}, immunities: [] }, ignored };
}

/**
 * An enemy with a build: built exactly like me (bag items, gear and its skills, hero skills,
 * blessings, pets, auras, calculated stats), then moved to the enemy side.
 */
export function buildEnemyFromBuild(data: GameData, enemy: EnemyInput, boss: boolean, index = 0): { enemy: Combatant; loadout: Loadout; warnings: string[] } {
  const b = enemy.build!;
  const lo = buildLoadout(data, b.profile, { placements: b.placements, bag: b.bag, enhanced_cells: b.enhanced_cells });
  const p = buildPlayer(lo);
  const prefix = enemyPrefix(index);
  const move = (it: CombatItem) => {
    it.id = prefix + it.id;
    it.side = 'enemy';
    it.dotTargets = it.dotTargets.map((d) => prefix + d);
  };
  p.player.items.forEach(move);
  p.player.skillSources?.forEach(move);
  const c = p.player;
  c.side = 'enemy';
  c.name = enemy.name;
  c.boss = boss;
  c.combatStats = { ...c.combatStats, ...(enemy.resistances ?? {}), ...(enemy.vulnerabilities ?? {}) };
  if (enemy.damage_reduction) c.combatStats.dmg_reduction = (c.combatStats.dmg_reduction ?? 0) + enemy.damage_reduction;
  c.immunities = new Set(enemy.immunities ?? []);
  const warnings = p.warnings.map((w) => `${enemy.name}: ${w}`);
  if ((enemy.attacks ?? []).length) warnings.push(`${enemy.name}: has a build, so its typed-in attacks are ignored.`);
  const others = (enemy.traits ?? []).filter((t) => t !== 'short_time_limit');
  if (others.length) warnings.push(`${enemy.name}: traits (${others.join(', ')}) are descriptions only [later].`);
  return { enemy: c, loadout: p.loadout, warnings };
}

export function buildEnemy(enemy: EnemyInput, defaultCritDmg: number, boss = enemy.boss ?? false, index = 0, tickS = 0.02): { enemy: Combatant; warnings: string[] } {
  const warnings: string[] = [];
  const others = (enemy.traits ?? []).filter((t) => t !== 'short_time_limit');
  if (others.length) warnings.push(`${enemy.name}: traits (${others.join(', ')}) are descriptions only [later].`);
  const casts = (enemy.attacks ?? []).flatMap((a) => ('cast_s' in a && a.cast_s ? [`${a.name} ${a.cast_s}s`] : []));
  if (casts.length) warnings.push(`Assumption — cast times of ${enemy.name}'s weapons: ${casts.join(', ')} (worked out from raid recordings).`);
  const hp = parseAbbrev(enemy.hp);
  const prefix = index > 0 ? `enemy${index + 1}` : 'enemy';
  const items: CombatItem[] = (enemy.attacks ?? []).map((a, i) => ({
    id: `${prefix}:${i + 1}`,
    itemId: `enemy_attack_${i + 1}`,
    name: a.name ?? `${enemy.name} attack${(enemy.attacks ?? []).length > 1 ? ` ${i + 1}` : ''}`,
    side: 'enemy',
    kind: 'enemy_attack',
    tags: ['weapon'],
    damage: { base: parseAbbrev(a.damage), typePct: 0, ...(a.pct_max_hp ? { pctOfFoeMaxHp: a.pct_max_hp } : {}) },
    baseCooldown: a.cooldown ?? null,
    ...('cast_s' in a && a.cast_s ? { castTicks: Math.round(a.cast_s / tickS) } : {}),
    ...('schedule' in a && a.schedule ? { schedule: { hits: [...a.schedule].sort((x, y) => x.at_s - y.at_s), clock: 0, next: 0 } } : {}),
    staticHastePct: 0,
    accuracy: a.accuracy,
    critChancePct: a.crit_chance ?? 0,
    critDamagePct: defaultCritDmg,
    hits: a.hits ?? 1,
    maxAttacks: null,
    alwaysHit: false,
    // "On Hit: inflict …" typed in on the attack.
    effects: (a.on_hit ?? []).map((st, index) => ({
      index,
      effect: ItemEffectSchema.parse({
        text: `On Hit: ${st.self ? 'Gain' : 'Inflict'} ${st.stacks} ${st.status}${st.duration_s ? ` for ${st.duration_s}s` : ''}.`,
        trigger: 'on_hit',
        action: 'apply_status',
        // Inflicted on me, or gained by the enemy itself.
        target: st.self ? 'player' : 'enemy',
        status: st.status,
        stacks: st.stacks,
        ...(st.duration_s ? { duration_s: st.duration_s } : {}),
      }),
    })),
    effectValues: {},
    dotTargets: [],
    skill: a.powerful_attack
      ? {
          damage: { base: parseAbbrev(a.powerful_attack.damage), typePct: 0, ...(a.powerful_attack.pct_max_hp ? { pctOfFoeMaxHp: a.powerful_attack.pct_max_hp } : {}) },
          hits: a.powerful_attack.hits,
          takesTurn: a.powerful_attack.takes_turn,
          intervalTicks: null,
          gauge: true,
          castTicks: 'cast_s' in a && a.cast_s ? Math.round(a.cast_s / tickS) : 0,
          spacingTicks: null,
          accuracy: a.accuracy,
          critChancePct: a.crit_chance ?? 0,
          alwaysHit: false,
          extraHitsStatus: null,
          bonusHits: 0,
          ticks: 0,
          gaugePct: 0,
          activations: 0,
        }
      : null,
    inflictMultiplier: {},
    temporary: false,
    origin: null,
    progress: 0,
    attacks: 0,
    dynamic: zeroDynamic(),
    sealedUntil: 0,
  }));
  const weaponIds = new Map((enemy.attacks ?? []).map((a, i) => [a.name, items[i]!.id]));
  (enemy.tools ?? []).forEach((tool, i) =>
    items.push({
      id: `${prefix}:tool${i + 1}`,
      itemId: `enemy_tool_${i + 1}`,
      name: tool.name,
      side: 'enemy',
      kind: 'enemy_attack',
      tags: ['tool'],
      damage: null,
      baseCooldown: null,
      staticHastePct: 0,
      accuracy: null,
      critChancePct: 0,
      critDamagePct: defaultCritDmg,
      hits: 1,
      maxAttacks: null,
      alwaysHit: false,
      effects: tool.effects.map((effect, index) => ({ effect, index })),
      effectValues: {},
      dotTargets: tool.dots.map((name) => weaponIds.get(name)!),
      skill: null,
      inflictMultiplier: {},
      temporary: false,
      origin: null,
      progress: 0,
      attacks: 0,
      dynamic: zeroDynamic(),
      sealedUntil: 0,
    }),
  );
  return {
    enemy: {
      side: 'enemy',
      name: enemy.name,
      maxHp: hp,
      hp,
      block: parseAbbrev(enemy.block ?? 0),
      atk: parseAbbrev(enemy.atk ?? 0),
      stats: { crit_dmg: defaultCritDmg },
      combatStats: { ...(enemy.resistances ?? {}), ...(enemy.vulnerabilities ?? {}), dmg_reduction: enemy.damage_reduction ?? 0 },
      timedStats: [],
      immunities: new Set(enemy.immunities ?? []),
      boss,
      statuses: new Map(),
      items,
      berserkEnabled: false,
      berserkStacks: 0,
      conditionalStats: [],
      atkPct: 0,
    },
    warnings,
  };
}
