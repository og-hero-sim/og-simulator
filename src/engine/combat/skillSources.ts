/** Whose effects work in battle without being in the bag: hero skills and links, active pets and equipped skins. */
import type { Skin } from '../loader';
import { type Loadout, activeLinks, buildBlessings, buildHeroes, skinAvailable, skinWearers } from '../loadout';
import type { ItemEffect } from '../model';
import { checkSkinQuest } from '../skinQuests';
import type { CombatItem } from './types';

export const zeroDynamic = () => ({ haste_pct: 0, damage_pct: 0, accuracy_pct: 0, crit_chance_pct: 0, crit_damage_pct: 0, skill_damage_pct: 0, block_dmg_pct: 0, atk_dmg_pct: 0, atk_ratio_pct: 0 });

/**
 * The active hero's skills in battle: both of their own skills plus the skills linked into their
 * link slots (profile links). Each becomes an effect owner outside the bag (kind 'skill'). A double-up
 * build adds the partner's own skills and links (a skill both have counts once).
 */
export function heroSkillSources(loadout: Loadout, warnings: string[] = []): CombatItem[] {
  const hero = loadout.hero;
  if (!hero) return [];
  const owner = new Map<string, { heroName: string; skill: { id: string; name: string }; data: (typeof hero.skill_effects)[string] | undefined }>();
  for (const h of loadout.data.heroes.values()) for (const s of h.skills) owner.set(s.id, { heroName: h.name, skill: s, data: h.skill_effects[s.id] });
  // A double-up build: each hero's one link slot (activeLinks).
  const ids = buildHeroes(loadout).flatMap((h) => [...h.skills.map((s) => s.id), ...activeLinks(loadout, h.id)]);
  // A unique blessing that buffs a skill is only ever on that skill's own hero (validate.ts), so every build hero's can be read.
  const blessings = buildBlessings(loadout);
  const out: CombatItem[] = [];
  for (const id of [...new Set(ids)]) {
    const o = owner.get(id);
    if (!o) continue;
    if (!o.data) {
      warnings.push(`Hero skill "${o.skill.name}" isn't entered yet, so it isn't simulated.`);
      continue;
    }
    if (o.data.status === 'needs_values' || o.data.status === 'partial') {
      warnings.push(`Hero skill "${o.skill.name}" is ${o.data.status === 'partial' ? 'only partly' : 'not'} simulated${o.data.notes ? `: ${o.data.notes}` : '.'}`);
    }
    if (o.data.effects.length === 0) continue;
    // Unique blessings of the build's heroes that buff this skill change its numbers.
    const effects = o.data.effects.map((effect) => structuredClone(effect));
    for (const b of blessings) {
      const def = loadout.data.blessings.get(b.id);
      if (def?.buffs_skill !== id || !def.skill_mods) continue;
      for (const m of def.skill_mods) {
        const e = effects[m.effect] as Record<string, unknown> | undefined;
        if (!e) continue;
        const keys = m.path.split('.');
        let obj: Record<string, unknown> = e;
        for (const k of keys.slice(0, -1)) obj = (obj[k] as Record<string, unknown>) ?? {};
        const last = keys.at(-1)!;
        const cur = typeof obj[last] === 'number' ? (obj[last] as number) : 0;
        obj[last] = m.op === 'add' ? cur + b.value : m.op === 'add_pct_of_one' ? cur + b.value / 100 : cur * (1 + b.value / 100);
      }
    }
    out.push({
      id: `skill:${id}`,
      itemId: id,
      name: `${o.heroName}: ${o.skill.name}`,
      side: 'player',
      kind: 'skill',
      tags: [],
      damage: null,
      baseCooldown: null,
      staticHastePct: 0,
      accuracy: null,
      critChancePct: 0,
      critDamagePct: 0,
      hits: 1,
      maxAttacks: null,
      alwaysHit: false,
      effects: effects.map((effect, index) => ({ effect, index })),
      effectValues: {},
      dotTargets: [],
      skill: null,
      inflictMultiplier: {},
      temporary: false,
      origin: null,
      progress: 0,
      attacks: 0,
      dynamic: zeroDynamic(),
      sealedUntil: 0,
    });
  }
  return out;
}

/**
 * Equipped skin skills (profile equipped_skins, up to 2) that work right now: owned, quest done, and
 * available to the active hero (everyone, the hero's class, or the hero; either hero in a double-up build). Problems go to `warnings`.
 */
export function activeSkins(loadout: Loadout, warnings: string[] = []): { skin: Skin; stars: number }[] {
  const hero = loadout.hero;
  const out: { skin: Skin; stars: number }[] = [];
  const wearers = skinWearers(loadout, loadout.profile.equipped_skins ?? []);
  for (const id of loadout.profile.equipped_skins ?? []) {
    const skin = loadout.data.skins.get(id);
    const owned = loadout.profile.skins?.find((s) => s.id === id);
    if (!skin || !skin.skill) continue;
    if (!owned) {
      warnings.push(`Skin skill "${skin.skill.name}" is equipped but ${skin.name} isn't owned (set its stars in the Profile tab).`);
      continue;
    }
    const ok = !!hero && skinAvailable(loadout, skin.available);
    if (!ok) {
      warnings.push(`Skin skill "${skin.skill.name}" isn't available to ${hero ? buildHeroes(loadout).map((h) => h.name).join(' or ') : 'this hero'}, so it does nothing.`);
      continue;
    }
    // A double-up build: each hero wears one skin that fits them.
    if (!wearers.get(id)) {
      warnings.push(`Skin skill "${skin.skill.name}" does nothing: no hero is free to wear ${skin.name} (one skin per hero in a double-up build).`);
      continue;
    }
    // Forced on: whatever the bag holds now (the quest was met earlier in the run).
    if ((loadout.profile.skin_quests_forced ?? []).includes(id)) {
      out.push({ skin, stars: owned.stars });
      continue;
    }
    // The bag decides quests about what's in it; for the rest, the profile's "quest done" tick does.
    const q = checkSkinQuest(loadout, skin);
    if (q.status === 'not_met') {
      warnings.push(`Skin skill "${skin.skill.name}" is off: this bag doesn't meet its quest (${q.detail}).`);
      continue;
    }
    if (q.status !== 'met' && !(loadout.profile.skin_quests_done ?? []).includes(id)) continue;
    out.push({ skin, stars: owned.stars });
  }
  return out;
}

/** Skin skills in battle: an effect owner outside the bag each, the effects for the skin's stars. */
export function skinSkillSources(loadout: Loadout, warnings: string[] = []): CombatItem[] {
  const out: CombatItem[] = [];
  for (const { skin, stars } of activeSkins(loadout, warnings)) {
    if (skin.status === 'needs_values' || skin.status === 'partial') {
      warnings.push(`Skin skill "${skin.skill!.name}" is ${skin.status === 'partial' ? 'only partly' : 'not'} simulated${skin.notes ? `: ${skin.notes}` : '.'}`);
    }
    const effects = skin.effects.map((effect, index) => ({ effect, index })).filter(({ effect }) => (effect.min_stars ?? 0) <= stars && (effect.max_stars ?? Infinity) >= stars);
    if (effects.length === 0) continue;
    out.push({
      id: `skin:${skin.id}`,
      itemId: skin.id,
      name: `${skin.name}: ${skin.skill!.name}`,
      side: 'player',
      kind: 'skill',
      tags: [],
      damage: null,
      baseCooldown: null,
      staticHastePct: 0,
      accuracy: null,
      critChancePct: 0,
      critDamagePct: 0,
      hits: 1,
      maxAttacks: null,
      alwaysHit: false,
      effects,
      effectValues: {},
      dotTargets: [],
      skill: null,
      inflictMultiplier: {},
      temporary: false,
      origin: null,
      progress: 0,
      attacks: 0,
      dynamic: zeroDynamic(),
      sealedUntil: 0,
    });
  }
  return out;
}

/** Active pets with battle effects: an effect owner outside the bag each, effects up to the pet's stars. */
export function petSkillSources(loadout: Loadout): CombatItem[] {
  const out: CombatItem[] = [];
  for (const p of loadout.profile.pets) {
    const pet = loadout.data.pets.get(p.id);
    if (!pet || !p.active || pet.ignored) continue;
    const effects = pet.effects.map((effect, index) => ({ effect, index })).filter(({ effect }) => (effect.min_stars ?? 0) <= p.stars && (effect.max_stars ?? Infinity) >= p.stars);
    if (effects.length === 0) continue;
    out.push({
      id: `pet:${pet.id}`,
      itemId: pet.id,
      name: `${pet.name}: ${pet.skill.name}`,
      side: 'player',
      kind: 'skill',
      tags: [],
      damage: null,
      baseCooldown: null,
      staticHastePct: 0,
      accuracy: null,
      critChancePct: 0,
      critDamagePct: 0,
      hits: 1,
      maxAttacks: null,
      alwaysHit: false,
      effects,
      effectValues: {},
      dotTargets: [],
      skill: null,
      inflictMultiplier: {},
      temporary: false,
      origin: null,
      progress: 0,
      attacks: 0,
      dynamic: zeroDynamic(),
      sealedUntil: 0,
    });
  }
  return out;
}

/** Whether any of these has an add_atk_pct effect that carries over between fights (carries_over). */
export function carriesOverAtk(sources: Pick<CombatItem, 'effects'>[]): boolean {
  return sources.some((s) => s.effects.some(({ effect }) => effect.action === 'add_atk_pct' && effect.carries_over));
}

/**
 * The names of what in this build gains Total ATK that carries over between fights (hero skills and links, pets,
 * skins, bag items): the build then takes the bonus ATK already gained (layout carried_atk). Empty = the field does nothing.
 */
export function carryOverAtkSources(loadout: Loadout): string[] {
  const out: string[] = [];
  for (const s of [...heroSkillSources(loadout), ...petSkillSources(loadout), ...skinSkillSources(loadout)]) if (carriesOverAtk([s])) out.push(s.name);
  for (const e of loadout.entries.values()) {
    const effects = (e.def as { effects?: { action: string; carries_over?: boolean }[] }).effects ?? [];
    if (effects.some((f) => f.action === 'add_atk_pct' && f.carries_over) && !out.includes(e.def.name)) out.push(e.def.name);
  }
  return out;
}

/** The counter statuses this build carries over from the last round (gain_carried_counter: Banshee's Hairpin's Echo): the build then takes how much was charged. */
export function carriedCounterSources(loadout: Loadout): { status: string; name: string }[] {
  const out = new Map<string, string>();
  for (const e of loadout.entries.values()) {
    for (const f of (e.def.effects ?? []) as ItemEffect[]) if (f.action === 'gain_carried_counter' && !out.has(f.status!)) out.set(f.status!, e.def.name);
  }
  return [...out].map(([status, name]) => ({ status, name }));
}
