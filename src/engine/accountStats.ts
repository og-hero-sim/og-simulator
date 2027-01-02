/**
 * My stats, calculated (user, 2026-10-16): nothing is typed in as a percentage. They come from
 *   - equipped gear: each piece's stat lines up to its rarity, and its bonus stat × the rarity scale,
 *   - the active hero's stat blessings,
 *   - auras (none of the known auras gives a battle stat yet),
 *   - the equipped weapon's artifact main stat (artifacts.ts), and owned relics.
 * HP / ATK / Block are typed in as the game shows them, gear bonuses already included (user, 2026-10-16),
 * so HP % / ATK % lines are listed (Gigantization reads HP %) but never applied to them again.
 * profile.detailed_stats is only an optional manual adjustment on top (tests use it).
 *
 * HP / ATK / Block are always typed in (user, 2026-12-12: the "Calculate" mode from Combat Training is gone).
 * Old saves with stat_mode: calculated still load and use their typed-in basic_stats.
 */
import type { GameData, Gear } from './loader';
import { type Profile, RARITIES, type Rarity } from './model';
import { parseAbbrev } from './numbers';
import { artifactMainStat, artifactStars, artifactStarsOf } from './artifacts';

interface StatPart {
  stat: string;
  amount: number;
  /** "Primal Flame (mythic): Burn DMG +35%", "Blessing: All DMG". */
  label: string;
}

interface AccountStats {
  /** Every non-basic stat: defaults + gear + blessings + auras + manual adjustments. */
  detailed: Record<string, number>;
  hp: number;
  atk: number;
  initialBlock: number;
  /** Where each calculated amount came from. */
  parts: StatPart[];
  /** Things that couldn't be counted (unknown stats, non-% blessings …). */
  notes: string[];
  /** Weapon bonus stats that need the in-game value (shown as red warnings). */
  bonusMissing: BonusMissing[];
  /** How HP / ATK / Block were found (always typed in). */
  basic: BasicStatsSource;
}

interface BasicStatsSource {
  mode: 'direct';
}

/** HP / ATK / Block as typed in (the game's Stat Details screen). */
export function basicStats(_data: GameData, profile: Profile): { hp: number; atk: number; initialBlock: number; source: BasicStatsSource } {
  return {
    hp: parseAbbrev(profile.basic_stats.hp),
    atk: parseAbbrev(profile.basic_stats.atk),
    initialBlock: parseAbbrev(profile.basic_stats.initial_block),
    source: { mode: 'direct' },
  };
}

interface BonusMissing {
  slot: string;
  gearId: string;
  name: string;
  /** "Crit Rate +12.5%" (the wiki's base value). */
  text: string;
  rarity: Rarity;
  tier: number;
  message: string;
}

/** The weapon bonus stat to use: the typed-in value, else a confirmed one for this rarity + tier, else null. */
export function weaponBonusValue(cfg: NonNullable<GameData['config']>, ref: { rarity: Rarity; tier?: number; bonus_value?: number }, sRank: boolean): { amount: number; from: 'typed' | 'known' } | null {
  if (ref.bonus_value !== undefined) return { amount: ref.bonus_value, from: 'typed' };
  // The known values (config gear.bonus_stat_known) are the same for every weapon, S rank or not (user, 2026-12-13).
  void sRank;
  const known = cfg.gear.bonus_stat_known[`${ref.rarity}+${ref.tier ?? 0}`];
  return known !== undefined ? { amount: known, from: 'known' } : null;
}

/** What an equipped piece adds to my stats by itself: its stat lines up to its rarity and a weapon's bonus stat (left out while it has to be typed in), one entry per stat. */
export function gearStats(cfg: NonNullable<GameData['config']>, gear: Gear, ref: NonNullable<Profile['gear']['weapon']>): { stat: string; label: string; amount: number }[] {
  const all = gear.stat_lines.filter((l) => rank(l.rarity) <= rank(ref.rarity)).map((l) => ({ stat: l.stat, label: l.text ?? l.stat, amount: l.amount }));
  const v = gear.bonus && weaponBonusValue(cfg, ref, !!gear.s_rank);
  if (gear.bonus && v) all.push({ stat: gear.bonus.stat, label: gear.bonus.text ?? gear.bonus.stat, amount: v.amount });
  return [...new Set(all.map((x) => x.stat))].map((stat) => {
    const same = all.filter((x) => x.stat === stat);
    return { stat, label: same[0]!.label.replace(/\s*\+.*$/, ''), amount: same.reduce((a, x) => a + x.amount, 0) };
  });
}

/**
 * The profile with some stats at typed-in totals, for trying things out (tester, 2026-12-28): the manual adjustment
 * makes up the difference to what gear, blessings and auras give, so the total stays put when those change.
 */
export function withStatTotals(data: GameData, profile: Profile, heroIds: readonly string[], totals: Readonly<Record<string, number>>): Profile {
  const ids = Object.keys(totals);
  if (!ids.length) return profile;
  const { parts } = computeAccountStats(data, profile, heroIds);
  const given = (id: string) => parts.filter((p) => p.stat === id && p.label !== 'Manual adjustment').reduce((a, p) => a + p.amount, 0);
  const typed = Object.fromEntries(ids.map((id) => [id, Math.round((totals[id]! - given(id)) * 1e6) / 1e6]));
  return { ...profile, detailed_stats: { ...profile.detailed_stats, ...typed } };
}

const rank = (r: Rarity) => RARITIES.indexOf(r);
const BASIC_PCT: Record<string, string> = { hp: 'hp_pct', atk: 'atk_pct' };

/** heroId: the build's hero, or its heroes in a double-up build (both heroes' blessings add up). */
export function computeAccountStats(data: GameData, profile: Profile, heroId: string | null | undefined | readonly string[]): AccountStats {
  const cfg = data.config!;
  const parts: StatPart[] = [];
  const notes: string[] = [];
  const bonusMissing: BonusMissing[] = [];
  const add = (stat: string, amount: number, label: string) => {
    if (!data.stats.has(stat)) {
      notes.push(`${label}: unknown stat "${stat}".`);
      return;
    }
    parts.push({ stat, amount, label });
  };

  // Gear.
  const g = profile.gear;
  const slotted: [string, (typeof g)['weapon']][] = [['weapon', g.weapon], ['shield', g.shield], ...g.rings.map((r, i) => [`ring ${i + 1}`, r] as [string, typeof r]), ...g.gloves.map((r, i) => [`glove ${i + 1}`, r] as [string, typeof r])];
  for (const [slot, ref] of slotted) {
    if (!ref) continue;
    const gear = data.gear.get(ref.id);
    if (!gear) continue;
    const name = `${gear.name} (${ref.rarity})`;
    if (gear.s_rank && rank(ref.rarity) < rank(cfg.gear.s_rank_min_rarity as Rarity))
      notes.push(`${gear.name} is S rank: it starts at ${cfg.gear.s_rank_min_rarity}, not ${ref.rarity}. Pick its rarity in the Gear box.`);
    for (const l of gear.stat_lines) if (rank(l.rarity) <= rank(ref.rarity)) add(l.stat, l.amount, `${name}: ${l.text ?? `${l.stat} +${l.amount}`}`);
    // Its artifact's main stat (always on while the weapon is equipped, once owned; user, 2026-12-12/13).
    const artStars = gear.artifact ? artifactStarsOf(profile, gear.id) : null;
    if (gear.artifact && artStars !== null) {
      const m = artifactMainStat(cfg, gear.artifact, artStars);
      add(m.stat, m.amount, `${gear.artifact.name} (${artifactStars(cfg, artStars)}★): ${gear.artifact.main_stat.text} +${m.amount}%`);
    }
    if (gear.bonus) {
      const text = gear.bonus.text ?? gear.bonus.stat;
      const v = weaponBonusValue(cfg, ref, !!gear.s_rank);
      if (!v) {
        const statName = text.replace(/\s*\+.*$/, '');
        bonusMissing.push({
          slot,
          gearId: gear.id,
          name: gear.name,
          text,
          rarity: ref.rarity,
          tier: ref.tier ?? 0,
          message: `${gear.name} (${ref.rarity} +${ref.tier ?? 0}): enter its ${statName} bonus as shown in game. It isn't applied until you do.`,
        });
        continue;
      }
      add(gear.bonus.stat, v.amount, `${name} +${ref.tier ?? 0}: ${text.replace(/[\d.]+%/, `${v.amount}%`)}${v.from === 'typed' ? ' (typed in)' : ''}`);
    }
  }

  // Owned auras: ownership effect at their star level.
  for (const owned of profile.auras) {
    const aura = data.auras.get(owned.id);
    if (!aura?.ownership) continue;
    const o = aura.ownership;
    const amount = owned.stars > 0 ? (o.by_stars[owned.stars - 1] ?? o.base) : o.base;
    add(o.stat, amount, `Aura: ${aura.name} (${owned.stars}★)`);
  }

  // Owned relics: one stat each, 1% at 0★ + 1% per star (config relics); their HP line is ignored.
  for (const owned of profile.relics ?? []) {
    const relic = data.relics.get(owned.id);
    if (!relic) continue;
    const r = cfg.relics;
    const stars = Math.max(0, Math.min(r.max_stars, owned.stars));
    add(relic.stat, r.stat_base_pct + r.stat_per_star_pct * stars, `Relic: ${relic.name} (${stars}★)`);
  }

  // Blessings of the active hero (both heroes in a double-up build) that raise a stat (tag stats included: they add per tagged item).
  const heroIds = typeof heroId === 'string' ? [heroId] : (heroId ?? []);
  const heroBlessings = heroIds.flatMap((id) => profile.heroes.find((h) => h.id === id)?.blessings?.equipped ?? []);
  for (const b of heroBlessings) {
    const def = data.blessings.get(b.id);
    if (!def?.stat) continue;
    if (def.unit !== 'pct' && data.stats.get(def.stat)?.unit !== 'flat') {
      notes.push(`Blessing ${def.name}: ${def.unit} values aren't added to stats yet.`);
      continue;
    }
    add(BASIC_PCT[def.stat] ?? def.stat, b.value, `Blessing: ${def.name}`);
  }

  // Start from each stat's default (Crit DMG 100%), or a manual value in its place; then add the parts.
  const detailed: Record<string, number> = {};
  for (const s of data.stats.values()) if (s.group !== 'basic') detailed[s.id] = s.default;
  for (const [k, v] of Object.entries(profile.detailed_stats)) {
    detailed[k] = v;
    if (v) parts.unshift({ stat: k, amount: v, label: 'Manual adjustment' });
  }
  for (const p of parts) if (p.label !== 'Manual adjustment') detailed[p.stat] = (detailed[p.stat] ?? 0) + p.amount;
  const basic = basicStats(data, profile);
  return {
    bonusMissing,
    detailed,
    hp: basic.hp,
    atk: basic.atk,
    initialBlock: basic.initialBlock,
    basic: basic.source,
    parts,
    notes,
  };
}
