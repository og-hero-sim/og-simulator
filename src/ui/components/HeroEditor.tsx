/** The Hero box: the build's hero (or two), its stars and its blessings. */
import type { GameData, Hero } from '../../engine/loader';
import type { Profile } from '../../engine/model';
import { HeroSlot } from './HeroSlot';
import type { OwnedHero, Update } from './setupTypes';
import { BlessingsEditor } from './BlessingsEditor';

/** Two arrows, up and down: swap the two heroes. */
const SwapIcon = () => (
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5 13V3.2M2.4 5.8L5 3.2l2.6 2.6M11 3v9.8M8.4 10.2L11 12.8l2.6-2.6" />
  </svg>
);

/** One hero's blessings (the Build tab's Hero box shows them once per hero). */
function HeroDetails({ data, profile, hero, mine, update, account }: { data: GameData; profile: Profile; hero: Hero; mine: OwnedHero | undefined; update: Update; account: boolean }) {
  if (!mine) return null;
  return <BlessingsEditor hero={hero} owned={mine} profile={profile} data={data} update={update} account={account} popout />;
}

/**
 * "Not in your Profile" for a build's hero I don't own (the Hero box's title, user 2026-12-13). Nothing for a hero I
 * own: no class or Supply line, the stars are on its picture (tester + user, 2026-12-14: players know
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
  const slot = { data, profile, update, maxed, onProfile };
  return (
    <>
      <HeroSlot {...slot} value={heroId} onPick={onHero} label="Hero for this build" placeholder={dual ? 'Pick the first hero' : 'Pick a hero'} caption={dual && 'First hero'} note={!infoInHead && <HeroInfo data={data} profile={profile} heroId={heroId} />} />
      {profile.heroes.length === 0 && !hero && <div className="small muted">Add the heroes you own in the Profile tab first.</div>}
      {hero && <HeroDetails data={data} profile={profile} hero={hero} mine={mine} update={update} account={account} />}
      {dual && (
        <div className="second-hero">
          <HeroSlot
            {...slot}
            value={partnerId}
            onPick={onPartner!}
            label="Second hero"
            placeholder={partnerOptional ? 'None (optional)' : 'Pick a second hero'}
            {...(hero ? { noClass: hero.class } : {})}
            caption={
              <>
                Second hero
                {partner && hero && onSwap && (
                  <button type="button" className="icon-btn hero-swap" aria-label="Swap the two heroes" title="Swap the two heroes: the first one's skill link opens at 4★, the second one's at 8★" onClick={onSwap}>
                    <SwapIcon />
                  </button>
                )}
              </>
            }
            note={<HeroInfo data={data} profile={profile} heroId={partnerId} />}
          />
          {partner && <HeroDetails data={data} profile={profile} hero={partner} mine={partnerMine} update={update} account={account} />}
        </div>
      )}
    </>
  );
}
