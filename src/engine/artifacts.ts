/**
 * Weapon artifacts (user, 2026-12-12; SPEC §4.5): each is exclusive to one weapon, always on (it can't be taken
 * off) once owned, with an account-wide star level (profile `artifacts`). A weapon not listed there has its
 * artifact not owned ("-" in the star pickers, user 2026-12-13): no main stat, no special ability. It brings
 *   - a main stat: config gear.artifact (25% at 0★, +3% per star, the same for every artifact), added to my stats
 *     while its weapon is equipped (accountStats.ts),
 *   - its Special Ability: effects added to the weapon and mods to the weapon's own effects or skill numbers,
 *     each from a star level (data: gear `artifact`). Nothing here knows any one artifact.
 */
import type { Config, Profile } from './model';
import type { Gear } from './loader';
import type { Artifact, ArtifactMod, ItemEffect } from './model';

type Cfg = Pick<Config, 'gear'>;

/** A weapon's artifact stars from the account; null = not owned (not listed). */
export function artifactStarsOf(profile: Pick<Profile, 'artifacts'>, gearId: string): number | null {
  return profile.artifacts?.find((a) => a.id === gearId)?.stars ?? null;
}

/** The account with this weapon's artifact at these stars, or not owned (null). */
export function setArtifactStars(artifacts: Profile['artifacts'] | undefined, gearId: string, stars: number | null): Profile['artifacts'] {
  const rest = (artifacts ?? []).filter((x) => x.id !== gearId);
  return stars === null ? rest : [...rest, { id: gearId, stars }];
}

/** The stars to use: the build's, capped at config gear.artifact.max_stars (0 when left out). */
export function artifactStars(cfg: Cfg, stars: number | undefined): number {
  return Math.max(0, Math.min(cfg.gear.artifact.max_stars, Math.floor(stars ?? 0)));
}

/** The artifact's main stat at these stars. */
export function artifactMainStat(cfg: Cfg, artifact: Artifact, stars: number | undefined): { stat: string; amount: number } {
  const a = cfg.gear.artifact;
  const amount = a.main_stat_base_pct + a.main_stat_per_star_pct * artifactStars(cfg, stars);
  return { stat: artifact.main_stat.stat, amount: Math.round(amount * 1000) / 1000 };
}

const atStars = (x: { min_stars?: number; max_stars?: number }, stars: number) => (x.min_stars ?? 0) <= stars && (x.max_stars === undefined || stars <= x.max_stars);

/** The artifact's effects and mods that are on at these stars. */
export function activeArtifactParts(artifact: Artifact, stars: number): { effects: ItemEffect[]; mods: ArtifactMod[] } {
  return { effects: artifact.effects.filter((e) => atStars(e, stars)), mods: artifact.mods.filter((m) => atStars(m, stars)) };
}

function applyMod(obj: Record<string, unknown>, mod: ArtifactMod): boolean {
  const keys = mod.path.split('.');
  let at: Record<string, unknown> = obj;
  for (const k of keys.slice(0, -1)) {
    if (typeof at[k] !== 'object' || at[k] === null) at[k] = {};
    at = at[k] as Record<string, unknown>;
  }
  const last = keys.at(-1)!;
  if (mod.op === 'set') at[last] = mod.value;
  else at[last] = (typeof at[last] === 'number' ? (at[last] as number) : 0) + (mod.value as number);
  return true;
}

/** Copies of an item's effects with a skin's mods for them at these stars (skin item_mods). */
export function modEffects(effects: ItemEffect[], mods: ArtifactMod[], stars: number): ItemEffect[] {
  const on = mods.filter((m) => m.target === 'effect' && atStars(m, stars));
  if (on.length === 0) return effects;
  return effects.map((e) => {
    const mine = on.filter((m) => matches(e, m.match!));
    if (mine.length === 0) return e;
    const out = structuredClone(e);
    for (const m of mine) applyMod(out as unknown as Record<string, unknown>, m);
    return out;
  });
}

const matches = (e: ItemEffect, match: Record<string, unknown>) => Object.entries(match).every(([k, v]) => (e as Record<string, unknown>)[k] === v);

/**
 * The weapon with its artifact at these stars: a copy whose effects include the artifact's and whose numbers carry
 * its mods. `problems` gets a line for each mod that finds nothing to change (a data mistake). Gear without an
 * artifact, or whose artifact isn't owned (stars null), comes back as it is.
 */
export function gearWithArtifact(cfg: Cfg, gear: Gear, stars: number | null | undefined, problems: string[] = []): Gear {
  const artifact = gear.artifact;
  if (!artifact || stars === null) return gear;
  const n = artifactStars(cfg, stars);
  const { effects: added, mods } = activeArtifactParts(artifact, n);
  const out = structuredClone(gear);
  out.effects = [...out.effects, ...added.map((e) => structuredClone(e))];
  for (const mod of mods) {
    if (mod.target === 'skill') {
      if (!out.skill) {
        problems.push(`${artifact.name}: ${gear.name} has no skill for "${mod.path}".`);
        continue;
      }
      applyMod(out.skill as unknown as Record<string, unknown>, mod);
      continue;
    }
    // The weapon's own effects only (not ones the artifact adds).
    const own = out.effects.slice(0, gear.effects.length).filter((e) => matches(e, mod.match!));
    if (own.length === 0) problems.push(`${artifact.name}: no ${gear.name} effect matches ${JSON.stringify(mod.match)}.`);
    for (const e of own) applyMod(e as unknown as Record<string, unknown>, mod);
  }
  return out;
}

/** Assumptions (numbers not from the game) in the artifact's parts that are on at these stars. */
export function artifactAssumptions(cfg: Cfg, gear: Gear, stars: number | null | undefined): string[] {
  if (!gear.artifact || stars === null) return [];
  const { effects, mods } = activeArtifactParts(gear.artifact, artifactStars(cfg, stars));
  return [...effects, ...mods].flatMap((x) => (x.assumption ? [`${gear.artifact!.name}: ${x.assumption}`] : []));
}
