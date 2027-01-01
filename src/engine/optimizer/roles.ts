/** What an item does, in a few generic words read from its effects: how the optimizer finds items that counter or push something. */
import { heroSkillSources } from '../combat/skillSources';
import type { GameData, Item } from '../loader';
import type { Loadout } from '../loadout';
import type { ItemEffect } from '../model';

/** What an item does, in a few generic words, read from its effects (used to pick swaps). */
export function rolesOf(item: Item): Set<string> {
  const roles = new Set<string>();
  if (item.stats.damage) roles.add('weapon');
  for (const e of item.effects as ItemEffect[]) {
    const onEnemy = e.target === 'enemy';
    switch (e.action) {
      case 'remove_status':
      case 'steal_status':
        if ((onEnemy || e.action === 'steal_status') && !e.consume) {
          roles.add('strip_buffs');
          if (!e.status || e.status === 'spike' || e.pick_from?.includes('spike')) roles.add('strip_spike');
          for (const s of e.pick_from ?? (e.status ? [e.status] : [])) roles.add(`strip_${s}`);
        }
        break;
      case 'cleanse':
        roles.add('cleanse');
        break;
      case 'gain_block':
        roles.add('block');
        break;
      case 'heal':
        roles.add('heal');
        break;
      case 'reduce_hit_damage':
        roles.add('reduce_damage');
        break;
      case 'add_combatant_stat':
        if (!onEnemy && /_(reduction|resistance)$/.test(e.combat_stat ?? '')) roles.add('reduce_damage');
        if (onEnemy && /vulnerability$/.test(e.combat_stat ?? '')) roles.add('boost_weapon');
        break;
      case 'apply_status':
        if (e.status) roles.add(onEnemy ? `inflict_${e.status}` : `gain_${e.status}`);
        break;
      case 'trigger_status':
        if (e.status) roles.add(`trigger_${e.status}`);
        break;
      case 'add_player_stat': {
        const m = /^(\w+)_dmg_increase$/.exec(e.player_stat ?? '');
        if (m) roles.add(m[1] === 'attack' || m[1] === 'all' ? 'boost_weapon' : `boost_${m[1]}`);
        break;
      }
      case 'add_stat_pct':
        if (e.stat === 'haste_pct' && (e.amount ?? 0) > 0) roles.add('haste');
        if (e.stat === 'crit_chance_pct' || e.stat === 'crit_damage_pct') roles.add('crit');
        if (e.stat === 'damage_pct' || e.stat === 'atk_dmg_pct' || e.stat === 'atk_ratio_pct') roles.add('boost_weapon');
        break;
      case 'deal_damage':
        roles.add('weapon');
        break;
      default:
        break;
    }
  }
  return roles;
}

/** Roles that cut damage from a source (an enemy status, or its weapon hits). */
export function countersFor(source: string): string[] {
  if (source === 'weapon hits') return ['block', 'reduce_damage', 'gain_dodge', 'heal', 'inflict_freeze', 'inflict_stun'];
  if (source === 'spike') return ['strip_spike', 'strip_buffs', 'block', 'heal'];
  if (source === 'burn' || source === 'poison') return ['cleanse', 'heal', 'block'];
  return ['heal', 'block', 'reduce_damage'];
}

/**
 * Roles that push a damage source of mine further (a status, or a weapon's hits). When my build steals
 * enemy buffs (Trixie), taking the enemy's stacks of a buff status is a way to gain it too.
 */
export function boostsFor(source: string, data: GameData, steals = false): string[] {
  const st = data.statuses.get(source);
  if (st) return [`gain_${source}`, `inflict_${source}`, `boost_${source}`, `trigger_${source}`, ...(steals && st.polarity === 'buff' ? [`strip_${source}`, 'strip_buffs'] : [])];
  return ['weapon', 'boost_weapon', 'haste', 'crit'];
}

/** Does this build steal enemy buffs (a steal effect, or "steal instead of remove")? */
export function buildSteals(lo: Loadout): boolean {
  const owners = [...heroSkillSources(lo).map((s) => s.effects.map((e) => e.effect)), ...[...lo.entries.values()].map((e) => (e.def.effects ?? []) as ItemEffect[])];
  return owners.some((es) => es.some((e) => e.action === 'steal_status' || e.player_stat === 'steal_on_remove_pct'));
}
