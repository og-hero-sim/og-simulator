/** The Skill links box: the links of the build's hero, or of both heroes. */
import { IconText } from '../keywordIcons';
import { PicGrid, SlotHost } from './SlotPopout';
import type { GameData, Hero } from '../../engine/loader';
import type { Profile } from '../../engine/model';
import { PicSelect } from './PicSelect';
import { assetUrl, classIcon } from '../assets';
import { type SlotTile, SlotTiles, useOpenSlot } from './SlotTiles';
import type { OwnedHero, Update } from './setupTypes';
import { SlotNotes, StarPill } from './SlotNotes';

/**
 * A hero's skill link slots (as many as their stars open): each takes a linkable skill of another hero of the
 * same class, owned with enough stars. In the Profile tab's hero cards and the Build tab's Hero box.
 */
function SkillLinksEditor({ hero, owned, data, profile, update, needs }: { /** The stars each slot opens at, when it isn't a hero's usual ones (two heroes: one slot each). */ needs?: readonly number[]; hero: Hero; owned: OwnedHero; data: GameData; profile: Profile; update: Update }) {
  const cfg = data.config!;
  const edit = (fn: (h: OwnedHero) => void) => update((p) => fn(p.heroes.find((x) => x.id === hero.id)!));
  const slotStars = needs ?? cfg.heroes.skill_link_stars;
  const linkSlots = slotStars.filter((s) => s <= owned.stars).length;
  const ownedStars = new Map(profile.heroes.map((h) => [h.id, h.stars]));
  const linkable = [...data.heroes.values()]
    .filter((h) => h.class === hero.class && h.id !== hero.id)
    .flatMap((h) =>
      h.skill_links
        .filter((l) => (ownedStars.get(h.id) ?? -1) >= l.stars)
        .map((l) => ({ id: l.skill, name: data.skills.get(l.skill)?.name ?? l.skill, from: h.name, src: h.icon ? assetUrl(h.icon) : classIcon(h.class) })),
    );
  return (
    <>
      {linkSlots === 0 && <div className="small muted">{needs ? `${hero.name}'s link slot` : 'First link slot'} opens at {slotStars[0]}★.</div>}
      {Array.from({ length: linkSlots }, (_, i) => (
        <div key={i} className="row small link-row">
          <PicSelect
            label={`Link slot ${i + 1}`}
            value={owned.links[i] ?? ''}
            placeholder="— no link —"
            picSize={24}
            options={linkable.map((s) => ({ value: s.id, label: s.name, src: s.src, tag: s.from, group: s.from }))}
            onChange={(v) =>
              edit((h) => {
                const l = [...h.links];
                l[i] = v;
                h.links = l.filter(Boolean);
              })
            }
          />
        </div>
      ))}
    </>
  );
}

/**
 * The build hero's skill links, in their own box (user, 2026-12-13: separate from Skins). Links are the
 * account's: the same in every build with this hero, also in the Profile tab. Compact view: one picture per
 * slot (a slot the hero's stars haven't opened yet shows dimmed); clicking one opens the link pickers. A
 * double-up build shows both heroes' links.
 */
export function LinksEditor({ data, profile, update, partnerId = null, compact = false, anyLink = false }: { data: GameData; profile: Profile; update: Update; partnerId?: string | null; compact?: boolean; /** An opponent's: every link can be picked (its hero then counts as owned at the stars it needs). */ anyLink?: boolean }) {
  const [openSlot, setOpenSlot] = useOpenSlot();
  const cfg = data.config!;
  const hero = profile.active_hero ? data.heroes.get(profile.active_hero) : undefined;
  if (!hero) return <div className="small muted">Pick a hero first.</div>;
  const partner = partnerId && partnerId !== hero.id ? data.heroes.get(partnerId) : undefined;
  const heroes: [Hero, 'main' | 'partner' | undefined][] = partner ? [[hero, 'main'], [partner, 'partner']] : [[hero, undefined]];
  return (
    <div className={partner ? 'links-two' : undefined}>
      {heroes.map(([h, dualSlot]) => {
        const owned = profile.heroes.find((x) => x.id === h.id);
        // Two heroes: one link each, the first hero's from 4★ and the second one's from 8★ (user, 2026-12-29).
        const need = dualSlot ? [cfg.dual_hero.link_slot_stars[dualSlot]] : cfg.heroes.skill_link_stars;
        const open = owned ? need.filter((st) => st <= owned.stars).length : 0;
        const tiles = need.map((stars, i): SlotTile => {
          const key = `${h.id}:${i}`;
          const owner = dualSlot ? { owner: h.icon ? assetUrl(h.icon) : classIcon(h.class) } : {};
          const slot = dualSlot ? `${h.name}'s link slot` : `Link slot ${i + 1}`;
          if (i >= open) return { ...owner, key, label: `${slot}: opens at ${stars}★`, empty: true, glyph: 'link', dim: true, locked: true, badge: `${stars}★` };
          const l = owned?.links[i];
          const from = l ? [...data.heroes.values()].find((x) => x.skill_links.some((y) => y.skill === l)) : undefined;
          return l
            ? { ...owner, key, label: `${slot}: ${data.skills.get(l)?.name ?? l}`, src: from?.icon ? assetUrl(from.icon) : undefined, glyph: 'link' }
            : { ...owner, key, label: `${slot}: empty`, empty: true, glyph: 'link' };
        });
        const body = owned ? (
          <>
            <SkillLinksEditor hero={h} owned={owned} {...(dualSlot ? { needs: need } : {})} data={data} profile={profile} update={update} />
          </>
        ) : null;
        return (
          <div key={h.id} className="hero-links">
            {partner && !compact && <div className="small"><b>{h.name}</b></div>}
            {/* A hero I don't own: just the locked slots (the Hero box already says they aren't owned, user 2026-12-13). */}
            {compact || !owned ? (
              <>
              <SlotHost
                className="link-host"
                tiles={<SlotTiles label={partner ? `${h.name} link slots` : 'Link slots'} className="link-slots" tiles={tiles} open={owned ? openSlot : null} onOpen={owned ? setOpenSlot : () => {}} />}
                open={!!owned && !!openSlot?.startsWith(`${h.id}:`)}
                title={partner ? `${h.name}'s link` : `Link slot ${Number(openSlot?.split(':')[1] ?? 0) + 1}`}
                onClose={() => setOpenSlot(null)}
              >
                {owned && openSlot?.startsWith(`${h.id}:`) && <LinkPicker anyLink={anyLink} data={data} profile={profile} update={update} hero={h} owned={owned} slot={Number(openSlot.split(':')[1])} />}
              </SlotHost>
              <SlotNotes notes={(owned?.links ?? []).slice(0, open).map((l) => { const k = linkInfo(data, l); return { name: data.skills.get(l)?.name ?? l, ...k, starsTitle: `Needs ${k.from} at ${k.stars}★` }; })} />
              </>
            ) : (
              body
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Whose skill a link is, and what it does. */
const linkInfo = (data: GameData, skill: string) => {
  const from = [...data.heroes.values()].find((h) => h.skills.some((s) => s.id === skill));
  return {
    from: from?.name ?? '',
    text: from?.skills.find((s) => s.id === skill)?.text ?? '',
    src: from && (from.icon ? assetUrl(from.icon) : classIcon(from.class)),
    /** The stars its hero needs for it. */
    stars: from?.skill_links.find((l) => l.skill === skill)?.stars,
  };
};

/**
 * A link slot's picker: every same-class hero's link as that hero's picture; links whose hero isn't at the
 * needed stars yet are greyed out under a faded lock (user, 2026-12-13: show everything).
 */
function LinkPicker({ data, profile, update, hero, owned, slot, note, anyLink = false }: { anyLink?: boolean; data: GameData; profile: Profile; update: Update; hero: Hero; owned: OwnedHero; slot: number; note?: string }) {
  const ownedStars = new Map(profile.heroes.map((h) => [h.id, h.stars]));
  const current = owned.links[slot] ?? null;
  const options = [...data.heroes.values()]
    .filter((h) => h.class === hero.class && h.id !== hero.id)
    .flatMap((h) =>
      h.skill_links.map((l) => {
        const name = data.skills.get(l.skill)?.name ?? l.skill;
        const have = ownedStars.get(h.id);
        const locked = !anyLink && (have ?? -1) < l.stars;
        return {
          value: l.skill,
          label: `${name} (${h.name})`,
          src: h.icon ? assetUrl(h.icon) : classIcon(h.class),
          locked,
          badge: `${l.stars}★`,
          disabled: l.skill !== current && owned.links.includes(l.skill),
          title: `${name}, from ${h.name}${locked ? `: needs ${h.name} at ${l.stars}★${have === undefined ? ' (not in your Profile)' : ` (yours: ${have}★)`}` : ''}`,
        };
      }),
    );
  const set = (v: string | null) =>
    update((p) => {
      const o = p.heroes.find((x) => x.id === hero.id)!;
      const l = [...o.links];
      if (v) l[slot] = v;
      else l.splice(slot, 1);
      o.links = l.filter(Boolean);
      const src = v && anyLink ? [...data.heroes.values()].find((h) => h.skill_links.some((x) => x.skill === v)) : undefined;
      const need = src?.skill_links.find((x) => x.skill === v)?.stars ?? 0;
      const theirs = p.heroes.find((x) => x.id === src?.id);
      if (theirs) theirs.stars = Math.max(theirs.stars, need);
      else if (src) p.heroes.push({ id: src.id, stars: need, links: [], skin: null });
    });
  const from = current ? [...data.heroes.values()].find((h) => h.skill_links.some((l) => l.skill === current)) : undefined;
  const info = current ? linkInfo(data, current) : null;
  return (
    <>
      <PicGrid label="Skill links" options={options} value={current} onPick={set} onNone={current ? () => set(null) : undefined} noneLabel="No link" />
      {current && (
        <div className="popout-details small">
          <div className="slot-note">
            {info?.src && <img className="slot-note-pic" src={info.src} alt="" />}
            <div>
              <b>{data.skills.get(current)?.name ?? current}</b> <StarPill stars={info?.stars} title={`Needs ${info?.from} at ${info?.stars}★`} /> <span className="muted">from {from?.name ?? '?'}</span>
              <div className="muted">
                <IconText text={info?.text ?? ''} />
              </div>
            </div>
          </div>
        </div>
      )}
      {note && <div className="small muted">{note}</div>}
    </>
  );
}
