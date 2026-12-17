/**
 * A saved build at a glance (user, 2026-12-12: the eye beside each Optimize opponent): its bag, and everything
 * else that decides how it plays: heroes and stars, Dragon's Blessings, gear with the weapon's artifact, pets,
 * skins, auras and relics.
 */
import type { ReactNode } from 'react';
import { artifactStars, artifactStarsOf } from '../../engine/artifacts';
import { buildBlessings, buildHeroes, type Loadout } from '../../engine/loadout';
import { BagPreview } from './BagPreview';
import { LockPic, Pic } from './Pic';

const icon = (x: unknown) => (x as { icon?: string } | undefined)?.icon;
const nameOf = (x: unknown, id: string) => (x as { name?: string } | undefined)?.name ?? id;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="bp-row">
      <span className="bp-label muted">{label}</span>
      <span className="bp-items">{children}</span>
    </div>
  );
}

function Chip({ pic, children, title }: { pic?: string; children: ReactNode; title?: string }) {
  return (
    <span className="bp-chip" title={title}>
      <Pic icon={pic} size={20} />
      {children}
    </span>
  );
}

const none = <span className="muted">none</span>;

export function BuildPreview({ loadout }: { loadout: Loadout }) {
  const { data, profile } = loadout;
  const heroes = buildHeroes(loadout);
  const stars = (id: string) => profile.heroes.find((h) => h.id === id)?.stars;
  const blessings = buildBlessings(loadout);
  const g = profile.gear;
  const gear = [g.weapon, g.shield, ...g.rings, ...g.gloves].filter((x): x is NonNullable<typeof x> => !!x);
  const weapon = g.weapon ? data.gear.get(g.weapon.id) : undefined;
  const art = weapon?.artifact;
  const pets = profile.pets.filter((p) => p.active !== false);
  const petStars = (id: string) => profile.owned_pets.find((p) => p.id === id)?.stars ?? profile.pets.find((p) => p.id === id)?.stars ?? 0;
  const skinStars = (id: string) => profile.skins.find((s) => s.id === id)?.stars ?? 0;
  const auraIds = profile.aura ? [profile.aura] : [];
  return (
    <div className="build-preview">
      <BagPreview loadout={loadout} cell={22} />
      <div className="bp-rows small">
        <Row label="Hero">
          {heroes.length
            ? heroes.map((h) => (
                <Chip key={h.id} pic={icon(h)}>
                  {h.name} {stars(h.id) !== undefined && <span className="bp-stars">{stars(h.id)}★</span>}
                </Chip>
              ))
            : none}
        </Row>
        <Row label="Blessings">
          {blessings.length
            ? blessings.map((b, i) => (
                <span key={i} className={`bp-chip r-${b.rarity}`} title={`${cap(b.rarity)}`}>
                  {nameOf(data.blessings.get(b.id), b.id)} {b.value}
                </span>
              ))
            : none}
        </Row>
        <Row label="Gear">
          {gear.length
            ? gear.map((x, i) => (
                <Chip key={i} pic={icon(data.gear.get(x.id))} title={cap(x.rarity)}>
                  {nameOf(data.gear.get(x.id), x.id)}
                </Chip>
              ))
            : none}
        </Row>
        <Row label="Artifact">
          {art && weapon ? (
            artifactStarsOf(profile, weapon.id) === null ? (
              <span className="bp-chip not-owned" title="Not owned: it does nothing">
                <LockPic locked icon={art.icon} size={20} alt={art.name} />
                {art.name} <span className="bp-stars">-</span>
              </span>
            ) : (
              <span className="bp-chip">
                <Pic icon={art.icon} size={20} />
                {art.name} <span className="bp-stars">{artifactStars(data.config!, artifactStarsOf(profile, weapon.id) ?? 0)}★</span>
              </span>
            )
          ) : (
            none
          )}
        </Row>
        <Row label="Pets">
          {pets.length
            ? pets.map((p) => (
                <Chip key={p.id} pic={icon(data.pets.get(p.id))}>
                  {nameOf(data.pets.get(p.id), p.id)} <span className="bp-stars">{petStars(p.id)}★</span>
                </Chip>
              ))
            : none}
        </Row>
        <Row label="Skins">
          {profile.equipped_skins.length
            ? profile.equipped_skins.map((id) => (
                <Chip key={id} pic={icon(data.skins.get(id))}>
                  {nameOf(data.skins.get(id), id)} <span className="bp-stars">{skinStars(id)}★</span>
                </Chip>
              ))
            : none}
        </Row>
        <Row label="Aura">
          {auraIds.length
            ? auraIds.map((id) => (
                <Chip key={id} pic={icon(data.auras.get(id))}>
                  {nameOf(data.auras.get(id), id)} {profile.auras.find((a) => a.id === id) && <span className="bp-stars">{profile.auras.find((a) => a.id === id)!.stars}★</span>}
                </Chip>
              ))
            : none}
        </Row>
        <Row label="Relics">
          {profile.relics.length
            ? profile.relics.map((r) => (
                <Chip key={r.id} pic={icon(data.relics.get(r.id))}>
                  {nameOf(data.relics.get(r.id), r.id)} <span className="bp-stars">{r.stars}★</span>
                </Chip>
              ))
            : none}
        </Row>
      </div>
    </div>
  );
}
