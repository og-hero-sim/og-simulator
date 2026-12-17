/**
 * Pictures for the battle breakdown: an item's small icon, and a fighter's bag as it was in the battle with an
 * overlay on the items an effect reached (sealed, hasted, activated …), so you see where it happened.
 */
import type { GameData } from '../../engine/loader';
import type { BagSnapshot } from '../../engine/combat/types';
import { Sprite, spriteOf } from './BagGrid';
import { imageUrl } from '../staticData';

type Def = Parameters<typeof spriteOf>[0];
const defOf = (data: GameData, itemId: string): Def | undefined => (data.items.get(itemId) ?? data.gear.get(itemId)) as Def | undefined;

/** An item's picture in a small square (nothing for statuses and things without one, but the space is kept). */
export function ItemIcon({ data, itemId, size = 20 }: { data: GameData; itemId: string | undefined; size?: number }) {
  const def = itemId ? defOf(data, itemId) : undefined;
  const img = def && 'image' in def && def.image ? (def as { image: string }).image : undefined;
  return <span className="bd-icon" style={{ width: size, height: size }}>{img ? <img src={imageUrl(img)} alt="" draggable={false} /> : null}</span>;
}

export interface BagMark {
  /** 0–1: how strongly to colour it (share of the most-affected item). */
  strength: number;
  /** Short text on the item ("1.8s", "3×"). */
  label: string;
  /** Tooltip. */
  title: string;
}

/**
 * A bag with each item's sprite; marked items get a coloured overlay and a label, the acting item an outline,
 * the rest are dimmed. `tone`: red for things done to the enemy, gold for my own items.
 */
export function BattleBag({
  bag,
  data,
  names,
  marks,
  source,
  cell = 30,
  tone = 'foe',
  label,
}: {
  bag: BagSnapshot;
  data: GameData;
  names: (id: string) => string;
  marks: Map<string, BagMark>;
  source?: string;
  cell?: number;
  tone?: 'foe' | 'own';
  label?: string;
}) {
  const px = (n: number) => n * cell;
  const cells = [];
  for (let y = 0; y < bag.height; y++)
    for (let x = 0; x < bag.width; x++)
      cells.push(<div key={`c${x},${y}`} className={`pv-cell${bag.rows[y]?.[x] === '1' ? '' : ' off'}`} style={{ left: px(x), top: px(y), width: cell, height: cell }} />);
  const inBag = (c: { x: number; y: number }) => c.x >= 0 && c.y >= 0 && c.x < bag.width && c.y < bag.height;
  const parts = [];
  for (const it of bag.items) {
    const shown = it.cells.filter(inBag);
    if (!shown.length) continue;
    const mark = marks.get(it.id);
    const isSource = it.id === source;
    const dim = marks.size > 0 && !mark && !isSource;
    const def = defOf(data, it.itemId);
    const sprite = def ? spriteOf(def, it.rotation) : null;
    for (const c of shown)
      parts.push(
        <div
          key={`b${it.id}${c.x},${c.y}`}
          className="bb-item"
          style={{ left: px(c.x), top: px(c.y), width: cell, height: cell }}
        />,
      );
    // Items nothing happened to fade back, so the marked ones stand out.
    if (dim) for (const c of shown) parts.push(<div key={`d${it.id}${c.x},${c.y}`} className="bb-dim" style={{ left: px(c.x), top: px(c.y), width: cell, height: cell }} />);
    if (sprite && shown.length === it.cells.length) parts.push(<Sprite key={`s${it.id}`} s={sprite} cells={it.cells} px={px} size={cell} z={2} />);
    const xs = shown.map((c) => c.x);
    const ys = shown.map((c) => c.y);
    const box = { left: px(Math.min(...xs)), top: px(Math.min(...ys)), width: px(Math.max(...xs) - Math.min(...xs) + 1), height: px(Math.max(...ys) - Math.min(...ys) + 1) };
    const title = `${names(it.id)}${mark ? `: ${mark.title}` : isSource ? ' (this item)' : ''}`;
    if (mark) {
      for (const c of shown)
        parts.push(
          <div
            key={`m${it.id}${c.x},${c.y}`}
            className={`bb-mark ${tone}`}
            style={{ left: px(c.x), top: px(c.y), width: cell, height: cell, opacity: 0.15 + 0.4 * Math.max(0, Math.min(1, mark.strength)) }}
          />,
        );
      parts.push(
        <div key={`l${it.id}`} className={`bb-label ${tone}`} style={box} title={title}>
          <span>{mark.label}</span>
        </div>,
      );
    } else parts.push(<div key={`t${it.id}`} className="bb-hit" style={box} title={title} />);
    if (isSource) parts.push(<div key={`o${it.id}`} className="bb-source" style={box} title={title} />);
  }
  return (
    <figure className="bb">
      <div className="bag-preview bb-bag" style={{ width: px(bag.width), height: px(bag.height) }} role="img" aria-label={label ?? 'Bag'}>
        {cells}
        {parts}
      </div>
      {label && <figcaption className="small muted">{label}</figcaption>}
    </figure>
  );
}
