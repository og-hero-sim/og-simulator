/** What kind of build it is, as small pills (the owner, 2027-01-02: "Add the tags too"). */
import type { ShownBuild } from '../../engine/arena/ladder';
import type { GameData } from '../../engine/loader';
import { kindOf } from '../state/ladderKinds';

export function Kinds({ data, b }: { data: GameData; b: ShownBuild }) {
  const kinds = (b.kinds ?? []).flatMap((id) => kindOf(data, id) ?? []);
  return kinds.length ? (
    <div className="ladder-kinds" role="list" aria-label="Kind of build">
      {kinds.map((k) => (
        <span key={k.name} role="listitem" className="ladder-kind" title={k.title}>
          <img src={k.icon} alt="" />
          {k.name}
        </span>
      ))}
    </div>
  ) : null;
}
