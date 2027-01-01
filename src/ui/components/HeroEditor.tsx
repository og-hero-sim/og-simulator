/** The Hero box: the build's hero (or two), its stars and its blessings. */
import type { GameData, Hero } from '../../engine/loader';
import { CLASSES, type Profile } from '../../engine/model';
import { type PicOption, PicSelect } from './PicSelect';
import { assetUrl, classIcon } from '../assets';
import type { OwnedHero, Update } from './setupTypes';
import { BlessingsEditor } from './BlessingsEditor';

/** Two arrows, up and down: swap the two heroes. */
const SwapIcon = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 13V3.2M2.4 5.8L5 3.2l2.6 2.6M11 3v9.8M8.4 10.2L11 12.8l2.6-2.6" />
  </svg>
);

/** A select of the heroes I own, grouped by class. */
export function HeroSelect({ data, owned, value, onChange, label, placeholder, exclude, onProfile, noClass }: { /** A class that can't be picked (the second hero can't be of the first one's class): greyed, not hidden. */ noClass?: string; /** Opens the Profile page, where heroes are added: the list says so while there are none (user, 2026-12-24). */ onProfile?: () => void; data: GameData; owned: Map<string, OwnedHero>; value: string | null; onChange: (id: string | null) => void; label: string; placeholder: string; exclude?: string | null }) {
  const options: PicOption[] = CLASSES.flatMap((c) =>
    [...data.heroes.values()]
      .filter((h) => h.class === c && owned.has(h.id) && h.id !== exclude)
      .map((h) => ({ value: h.id, label: h.name, src: h.icon ? assetUrl(h.icon) : classIcon(h.class), group: c, tag: noClass === c && h.id !== value ? `${owned.get(h.id)!.stars}★ · same class as the first hero` : `${owned.get(h.id)!.stars}★`, disabled: noClass === c && h.id !== value })),
  );
  // A build's hero I don't own still shows with its name and picture (user, 2026-12-13: not a bare lowercase id).
  const picked = value && !owned.has(value) ? data.heroes.get(value) : undefined;
  if (picked) options.unshift({ value: picked.id, label: picked.name, src: picked.icon ? assetUrl(picked.icon) : classIcon(picked.class), group: picked.class });
  const note = onProfile && owned.size === 0 && (
    <>
      <span>You haven't saved any heroes yet. Add them in the Profile tab.</span>
      <button type="button" className="small primary" onClick={onProfile}>
        Open Profile
      </button>
    </>
  );
  // The stars sit right beside the name in the closed picker too ("Meow Mage 4★", tester 2026-12-14).
  return <PicSelect className="hero-select" label={label} value={value ?? ''} placeholder={placeholder} options={options} onChange={(v) => onChange(v || null)} picSize={28} note={note} />;
}

/**
 * A hero's stars, beside the hero picker (Discord suggestion, 2026-12-29). They're the account's, like a pet's or a
 * skin's: the same on the Profile page and in every build. "-" for a hero not in the Profile; picking stars adds it.
 */
function HeroStars({ data, profile, heroId, update, maxed = false }: { data: GameData; profile: Profile; heroId: string | null; update: Update; /** Max Everything is on: the stars stay at the most. */ maxed?: boolean }) {
  const hero = heroId ? data.heroes.get(heroId) : undefined;
  if (!hero) return null;
  const mine = profile.heroes.find((h) => h.id === hero.id);
  const set = (stars: number) =>
    update((p) => {
      const h = p.heroes.find((x) => x.id === hero.id);
      if (h) h.stars = stars;
      else p.heroes.push({ id: hero.id, stars, links: [], skin: null });
    });
  if (maxed) return <span className="hero-stars-fixed" title="Max Everything is on, so every hero has the most stars">{mine?.stars ?? data.config!.heroes.max_stars}★</span>;
  return (
    <PicSelect
      className="hero-stars"
      label={`${hero.name}'s stars`}
      value={mine ? String(mine.stars) : ''}
      {...(mine ? {} : { placeholder: '-' })}
      picSize={0}
      options={Array.from({ length: data.config!.heroes.max_stars + 1 }, (_, s) => ({ value: String(s), label: `${s}★` }))}
      onChange={(v) => v !== '' && set(Number(v))}
    />
  );
}

/** One hero's stars line, blessings and skill links (the Build tab's Hero box shows it once per hero). */
function HeroDetails({ data, profile, hero, mine, update, account }: { data: GameData; profile: Profile; hero: Hero; mine: OwnedHero | undefined; update: Update; account: boolean; dualSlot?: 'main' | 'partner' }) {
  if (!mine) return null;
  return (
    <>
      <BlessingsEditor hero={hero} owned={mine} profile={profile} data={data} update={update} account={account} popout />
    </>
  );
}

/**
 * "Not in your Profile" for a build's hero I don't own (the Hero box's title, user 2026-12-13). Nothing for a hero I
 * own: no class or Supply line, the stars are in the picker beside the name (tester + user, 2026-12-14: players know
 * the basics, and Supply shows in the Item tab).
 */
export function HeroInfo({ data, profile, heroId }: { data: GameData; profile: Profile; heroId: string | null }) {
  const hero = heroId ? data.heroes.get(heroId) : undefined;
  if (!hero || profile.heroes.some((h) => h.id === hero.id)) return null;
  return (
    <span className="small warn-text" title={`${hero.name} isn't among your heroes (Profile tab), so their stars and blessings don't count.`}>
      Not in your Profile
    </span>
  );
}

/**
 * The build's hero (from the heroes I own) and its Dragon's Blessings. With `onPartner`, a second hero for the modes
 * that play two at once (both heroes' classes, blessings, skills and links count). No "Double up" box (user,
 * 2026-12-14: the mode makes it obvious): two-hero modes show both pickers; Testing's second one is optional.
 */
export function HeroEditor({
  data,
  profile,
  heroId,
  onHero,
  update,
  account = false,
  partnerId = null,
  onPartner,
  partnerOptional = false,
  infoInHead = false,
  onProfile,
  onSwap,
  maxed = false,
}: {
  /** Makes the second hero the first one: the first one's skill link opens at 4★, the second one's at 8★. */
  onSwap?: () => void;
  /** Max Everything is on. */
  maxed?: boolean;
  onProfile?: () => void;
  data: GameData;
  profile: Profile;
  heroId: string | null;
  onHero: (id: string | null) => void;
  update: Update;
  account?: boolean;
  partnerId?: string | null;
  onPartner?: (id: string | null) => void;
  /** Testing: the second hero can stay empty (Endless Tower and Double Up always play two, user 2026-12-12). */
  partnerOptional?: boolean;
  /** The first hero's "Not in your Profile" is in the box's title instead (HeroInfo). */
  infoInHead?: boolean;
}) {
  const owned = new Map(profile.heroes.map((h) => [h.id, h]));
  const hero = heroId ? data.heroes.get(heroId) : undefined;
  const mine = heroId ? owned.get(heroId) : undefined;
  const partner = partnerId ? data.heroes.get(partnerId) : undefined;
  const partnerMine = partnerId ? owned.get(partnerId) : undefined;
  const dual = !!onPartner;
  return (
    <>
      <div className="row">
        {dual && <span className="small muted hero-slot-label">First hero</span>}
        <HeroSelect data={data} owned={owned} value={heroId} onChange={onHero} label="Hero for this build" placeholder={dual ? '— pick the first hero —' : '— pick a hero —'} onProfile={onProfile} />
        <HeroStars data={data} profile={profile} heroId={heroId} update={update} maxed={maxed} />
        {!infoInHead && <HeroInfo data={data} profile={profile} heroId={heroId} />}
      </div>
      {profile.heroes.length === 0 && !hero && <div className="small muted">Add the heroes you own in the Profile tab first.</div>}
      {hero && <HeroDetails data={data} profile={profile} hero={hero} mine={mine} update={update} account={account} {...(dual && partner ? { dualSlot: 'main' as const } : {})} />}
      {dual && (
        <div className="stack" style={{ marginTop: 8 }}>
          <div className="row">
            <span className="small muted hero-slot-label">
              Second hero
              {partner && hero && onSwap && (
                <button type="button" className="icon-btn hero-swap" aria-label="Swap the two heroes" title="Swap the two heroes: the first one's skill link opens at 4★, the second one's at 8★" onClick={onSwap}>
                  <SwapIcon />
                </button>
              )}
            </span>
            <HeroSelect data={data} owned={owned} value={partnerId} onChange={onPartner!} label="Second hero" placeholder={partnerOptional ? '— none (optional) —' : '— pick a second hero —'} exclude={heroId} {...(hero ? { noClass: hero.class } : {})} onProfile={onProfile} />
            <HeroStars data={data} profile={profile} heroId={partnerId} update={update} maxed={maxed} />
            <HeroInfo data={data} profile={profile} heroId={partnerId} />
          </div>
          {partner && <HeroDetails data={data} profile={profile} hero={partner} mine={partnerMine} update={update} account={account} dualSlot="partner" />}
        </div>
      )}
    </>
  );
}
