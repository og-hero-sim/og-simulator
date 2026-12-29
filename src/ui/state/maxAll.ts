/**
 * "Max everything" (Profile page, user 2026-12-13, for testers): every hero, pet and skin is treated as owned
 * at its highest stars, so anything can be picked (skill links, starting equipment, exclusives …). Your real
 * stars are never changed: edits made while it's on are written back with your own stars.
 */
import type { GameData } from '../../engine/loader';
import type { Profile } from '../../engine/model';

/** Skins go up to 5★ (profile schema). */
export const SKIN_MAX_STARS = 5;

const maxes = (data: GameData) => ({ hero: data.config!.heroes.max_stars, pet: data.config!.pets.max_stars, skin: SKIN_MAX_STARS });

/** The profile with everything owned at max stars. */
export function maxedProfile(data: GameData, real: Profile): Profile {
  const m = maxes(data);
  const p = structuredClone(real);
  p.heroes = [...data.heroes.keys()].map((id) => {
    const h = real.heroes.find((x) => x.id === id);
    return h ? { ...structuredClone(h), stars: m.hero } : { id, stars: m.hero, links: [], skin: null };
  });
  p.owned_pets = [...data.pets.keys()].map((id) => ({ id, stars: m.pet }));
  p.pets = p.pets.map((x) => ({ ...x, stars: m.pet }));
  p.skins = [...data.skins.values()].filter((s) => !s.enemy_only).map((s) => ({ id: s.id, stars: m.skin }));
  return p;
}

/** Every hero, pet and skin is owned at max stars. */
export function isMaxed(data: GameData, p: Profile): boolean {
  const m = maxes(data);
  const all = (ids: Iterable<string>, mine: { id: string; stars: number }[], max: number) => [...ids].every((id) => mine.some((x) => x.id === id && x.stars === max));
  return (
    all(data.heroes.keys(), p.heroes, m.hero) &&
    all(data.pets.keys(), p.owned_pets, m.pet) &&
    all([...data.skins.values()].filter((s) => !s.enemy_only).map((s) => s.id), p.skins, m.skin) &&
    p.pets.every((x) => x.stars === m.pet)
  );
}

/**
 * An edit made on the maxed profile, with your own stars back: a star count still at the max is yours; one you
 * changed is kept. Heroes you don't own come back only if you gave them something (a link, a blessing, a skin),
 * then at 0★ unless you set their stars.
 */
export function unmaxProfile(data: GameData, real: Profile, next: Profile): Profile {
  const m = maxes(data);
  const out = structuredClone(next);
  const back = (now: number, max: number, mine: number | undefined) => (now === max ? (mine ?? 0) : now);
  out.heroes = next.heroes.flatMap((h) => {
    const r = real.heroes.find((x) => x.id === h.id);
    if (r) return [{ ...h, stars: back(h.stars, m.hero, r.stars) }];
    const touched = h.links.length > 0 || !!h.skin || !!h.equipped_skins?.length || (h.blessings?.equipped.length ?? 0) > 0 || h.stars !== m.hero;
    return touched ? [{ ...h, stars: back(h.stars, m.hero, 0) }] : [];
  });
  const ownedPet = new Map(real.owned_pets.map((x) => [x.id, x.stars]));
  out.owned_pets = next.owned_pets.flatMap((x) => (ownedPet.has(x.id) || x.stars !== m.pet ? [{ id: x.id, stars: back(x.stars, m.pet, ownedPet.get(x.id)) }] : []));
  out.pets = next.pets.map((x) => ({ ...x, stars: back(x.stars, m.pet, ownedPet.get(x.id)) }));
  const ownedSkin = new Map(real.skins.map((x) => [x.id, x.stars]));
  out.skins = next.skins.flatMap((x) => (ownedSkin.has(x.id) || x.stars !== m.skin || (next.equipped_skins ?? []).includes(x.id) ? [{ id: x.id, stars: back(x.stars, m.skin, ownedSkin.get(x.id)) }] : []));
  return out;
}
