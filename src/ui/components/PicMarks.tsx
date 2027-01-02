/** The marks on a picture, drawn like the game does (Discord suggestion; the owner's yes, 2027-01-02): stars, gear's +x, and anything else. */

export interface Marks {
  /** Its stars, at the top middle; null is "-", not owned. */
  stars?: number | null;
  /** Gear's +x, at the bottom middle. */
  plus?: number;
  /** Another short text, in the corner on a dark pill. */
  badge?: string;
}

export const PicMarks = ({ stars, plus, badge }: Marks) => (
  <>
    {stars !== undefined && (
      <span className="pic-stars">
        <b>★</b>
        {stars ?? '-'}
      </span>
    )}
    {plus !== undefined && <span className="pic-plus">+{plus}</span>}
    {badge && <span className="slot-badge">{badge}</span>}
  </>
);
