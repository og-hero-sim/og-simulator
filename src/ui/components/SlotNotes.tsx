/** What the picked links and skins do, under their slots on phones. */
import { IconText } from '../keywordIcons';
import { PHONE, useMedia } from '../useMedia';

/** Phones: under the slots, each picked one's name and what it does, since there's no hovering to read it (Discord suggestion, 2026-12-27). */
interface SlotNote {
  name: string;
  from: string;
  text?: string;
  /** The skill's (or skin's) picture beside it. */
  src?: string;
  /** In the pill beside the name: the stars a link's hero needs, or the skin's stars. */
  stars?: number;
  starsTitle?: string;
}

/** A name with the star level it needs in a small pill (Discord suggestion, 2026-12-28). */
export const StarPill = ({ stars, title }: { stars?: number; title?: string }) => (stars === undefined ? null : <span className="star-pill" title={title}>{stars}★</span>);

export function SlotNotes({ notes }: { notes: SlotNote[] }) {
  if (!useMedia(PHONE) || !notes.length) return null;
  return (
    <div className="slot-notes">
      {notes.map((n) => (
        <div key={n.name} className="slot-note">
          {n.src && <img className="slot-note-pic" src={n.src} alt="" />}
          <div>
            <b>{n.name}</b> <StarPill stars={n.stars} title={n.starsTitle} /> <span className="muted">{n.from}</span>
            {n.text && (
              <div className="muted slot-note-text">
                <IconText text={n.text} />
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
