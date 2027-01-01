/** The two heroes of Endless Tower and Double Up on the Battle page. */
import type { GameData } from '../../engine/loader';
import type { Profile } from '../../engine/model';
import { Pic } from './Pic';
import { classIcon } from '../assets';
import { HeroSelect } from './HeroEditor';

/** Two heroes come with Double Up builds (being built separately). */
/** Endless Tower and Double Up play two heroes: the build's hero and its second hero (a double-up build). */
export function TwoHeroes({ data, profile, heroId, partnerId, onPartner, onProfile }: { onProfile?: () => void; data: GameData; profile: Profile; heroId: string | null; partnerId: string | null; onPartner?: (id: string | null) => void }) {
  const owned = new Map(profile.heroes.map((h) => [h.id, h]));
  const hero = heroId ? data.heroes.get(heroId) : undefined;
  const partner = partnerId ? data.heroes.get(partnerId) : undefined;
  return (
    <div className="two-heroes" data-tour="battle.heroes">
      <h3>Heroes</h3>
      <div className="row small">
        <span className="muted" style={{ width: 90 }}>First hero</span>
        {hero ? (
          <span>
            <Pic icon={hero.icon} src={hero.icon ? undefined : classIcon(hero.class)} size={20} /> <b>{hero.name}</b> <span className="muted">{hero.class}</span>
          </span>
        ) : (
          <span className="muted">none: pick one in the Build page's Hero box</span>
        )}
      </div>
      <div className="row small">
        <span className="muted" style={{ width: 90 }}>Second hero</span>
        {onPartner ? (
          <HeroSelect data={data} owned={owned} value={partnerId} onChange={onPartner} label="Second hero" placeholder="— pick a second hero —" exclude={heroId} {...(hero ? { noClass: hero.class } : {})} onProfile={onProfile} />
        ) : partner ? (
          <b>{partner.name}</b>
        ) : (
          <span className="muted">none</span>
        )}
      </div>
      {!partner && <div className="issue warning small">This mode plays two heroes at once: pick a second hero. Their items, blessings, abilities and skill links all count for this build.</div>}
    </div>
  );
}
