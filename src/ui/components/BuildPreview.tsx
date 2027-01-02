/**
 * A build at a glance, in pictures (user, 2026-12-12: the eye beside each Optimize opponent; a random puzzle's opponent): its bag, and
 * everything else that decides how it plays. The same look as an arena puzzle's builds (Discord suggestion, 2027-01-02: "follow arena
 * puzzle ui, it's much more clear"), read from any build's own profile. What it doesn't have isn't listed.
 */
import { artifactStars, artifactStarsOf } from '../../engine/artifacts';
import { tallyText } from '../../engine/arena/league';
import { buildBlessings, buildHeroes, buildHeroIds, type Loadout } from '../../engine/loadout';
import { assetUrl } from '../assets';
import { blessingValue } from '../state/blessingText';
import { Bag, BlessingRow, gearTile, heroTile, linkTile, petTile, PicRow, type Shown, skinTile } from './ArenaPics';

export function BuildPreview({ loadout }: { loadout: Loadout }) {
  const { data, profile } = loadout;
  const own = (id: string) => profile.heroes.find((h) => h.id === id);
  const heroes = buildHeroes(loadout);
  const g = profile.gear;
  const gear = [g.weapon, g.shield, ...g.rings, ...g.gloves].flatMap((x, i) => {
    const def = x && data.gear.get(x.id);
    return def ? [gearTile(def, { rarity: x.rarity, tier: x.tier }, { key: `${x.id}${i}` })] : [];
  });
  const pets = profile.pets.filter((p) => p.active !== false).flatMap((p) => (data.pets.has(p.id) ? [petTile(data.pets.get(p.id)!, p.stars)] : []));
  const skins = profile.equipped_skins.flatMap((id) => (data.skins.has(id) ? [skinTile(data.skins.get(id)!, profile.skins.find((s) => s.id === id)?.stars ?? 0)] : []));
  const links = [...new Set(buildHeroIds(loadout).flatMap((id) => own(id)?.links ?? []))].map((l) => linkTile(data, l));
  const named = (x: { name: string; icon?: string | null } | undefined, stars: number | undefined): Shown[] => (x?.icon ? [{ key: x.name, label: `${x.name}${stars === undefined ? '' : ` ${stars}★`}`, src: assetUrl(x.icon), badge: stars === undefined ? undefined : `${stars}★`, text: x.name }] : []);
  const art = g.weapon ? data.gear.get(g.weapon.id)?.artifact : undefined;
  const artStars = art ? artifactStarsOf(profile, g.weapon!.id) : null;
  const artifact = named(art, artStars === null ? undefined : artifactStars(data.config!, artStars)).map((t) => (artStars === null ? { ...t, label: `${t.label}: not owned, it does nothing`, dim: true } : t));
  const auras = profile.aura ? named(data.auras.get(profile.aura), profile.auras.find((a) => a.id === profile.aura)?.stars) : [];
  const relics = profile.relics.flatMap((r) => named(data.relics.get(r.id), r.stars));
  const blessings = buildBlessings(loadout);
  return (
    <div>
      <Bag loadout={loadout} />
      <PicRow label={heroes.length > 1 ? 'Heroes' : 'Hero'} pics={heroes.map((h) => ({ ...heroTile(h, own(h.id)?.stars), text: h.name }))} />
      <PicRow label="Gear" pics={gear} />
      <PicRow label={skins.length ? 'Pets, skins' : 'Pets'} pics={[...pets, ...skins]} />
      <PicRow label="Links" pics={links} />
      <PicRow label="Artifact" pics={artifact} />
      <PicRow label="Aura" pics={auras} />
      <PicRow label="Relics" pics={relics} />
      {blessings.length > 0 && heroes[0] && <BlessingRow heroClass={heroes[0].class} title={blessings.map((b) => `${data.blessings.get(b.id)?.name ?? b.id} ${blessingValue(data, b)}`).join(', ')} text={tallyText(blessings.map((b) => data.blessings.get(b.id)?.name ?? b.id))} />}
    </div>
  );
}
