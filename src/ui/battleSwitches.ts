/**
 * What can be switched off (or, for an artifact that isn't owned, on) for the fights on the Battle page, to see what it
 * does (tester, 2026-12-28). None of it touches the build or the account. Pets aren't here: their switch is the build's own.
 */
import { artifactStarsOf, setArtifactStars } from '../engine/artifacts';
import type { Profile } from '../engine/model';

export const switchKey = {
  artifact: (gearId: string) => `artifact:${gearId}`,
  blessing: (heroId: string, index: number) => `blessing:${heroId}:${index}`,
  skin: (id: string) => `skin:${id}`,
  aura: (id: string) => `aura:${id}`,
};

/** The profile with these flipped: what counts now is left out; an artifact that isn't owned counts at 0★. */
export function withSwitched(profile: Profile, flipped: ReadonlySet<string>): Profile {
  if (!flipped.size) return profile;
  const weapon = profile.gear.weapon?.id;
  return {
    ...profile,
    artifacts: weapon && flipped.has(switchKey.artifact(weapon)) ? setArtifactStars(profile.artifacts, weapon, artifactStarsOf(profile, weapon) === null ? 0 : null) : profile.artifacts,
    heroes: profile.heroes.map((h) => (h.blessings ? { ...h, blessings: { ...h.blessings, equipped: h.blessings.equipped.filter((_, i) => !flipped.has(switchKey.blessing(h.id, i))) } } : h)),
    equipped_skins: profile.equipped_skins.filter((id) => !flipped.has(switchKey.skin(id))),
    auras: profile.auras.filter((a) => !flipped.has(switchKey.aura(a.id))),
    aura: profile.aura && flipped.has(switchKey.aura(profile.aura)) ? null : profile.aura,
  };
}
