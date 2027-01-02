/**
 * A page with boxes a player moved (the Build page, the puzzles; arrange.ts): the lines between them are always there to drag. While arranging,
 * a cover with its name lies over every box: drag it beside another box, or onto its middle to trade places.
 */
import { type PointerEvent as ReactPointerEvent, useRef, useState } from 'react';
import { type Border, BOX_NAMES, type BoxId, dragBorder, dropAt, moveBox, neighbour, type Node, OPTIONAL, placeBoxes, type Rect, type Side, swapBoxes, takeOut } from '../arrange';

const at = (r: Rect) => ({ left: r.x, top: r.y, width: r.w, height: r.h });
const SIDES: Record<string, Side> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'top', ArrowDown: 'bottom' };
/** A new box's share beside another one (item details, before they had a place). */
const NEW_PART = 0.4;

interface Props {
  tree: Node;
  width: number;
  height: number;
  folded: ReadonlySet<string>;
  arranging: boolean;
  onChange: (tree: Node) => void;
  /** Its boxes that can stay out. */
  optional?: readonly BoxId[];
  onReset: () => void;
  onDone: () => void;
}

export function ArrangeLayer({ tree, width, height, folded, arranging, optional = OPTIONAL, onChange, onReset, onDone }: Props) {
  const layer = useRef<HTMLDivElement>(null);
  const { boxes, borders } = placeBoxes(tree, width, height, folded);
  const line = useRef<{ x: number; y: number; tree: Node; border: Border } | null>(null);
  const [held, setHeld] = useState<{ id: BoxId; x: number; y: number } | null>(null);
  const drop = held ? dropAt(boxes, width, height, held.id, held.x, held.y) : null;
  const spot = (e: { clientX: number; clientY: number }) => {
    const r = layer.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const pull = (b: Border, by: number, from: Node = tree) => onChange(dragBorder(from, b, by, width, height, folded));
  const grab = (e: ReactPointerEvent<HTMLElement>, id: BoxId) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setHeld({ id, ...spot(e) });
  };
  const drag = {
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => held && setHeld({ id: held.id, ...spot(e) }),
    onPointerCancel: () => setHeld(null),
    onPointerUp: (e: ReactPointerEvent<HTMLElement>) => {
      if (!held) return;
      const to = dropAt(boxes, width, height, held.id, ...(Object.values(spot(e)) as [number, number]));
      setHeld(null);
      if (!to) return;
      if (to.side === 'swap') return onChange(swapBoxes(tree, held.id, to.target!));
      // It keeps its size where the other box can spare it.
      const mine = boxes[held.id];
      const across = to.side === 'left' || to.side === 'right';
      const room = to.target ? boxes[to.target]! : { w: width, h: height };
      const part = mine ? Math.min(0.5, across ? mine.w / room.w : mine.h / room.h) : NEW_PART;
      onChange(moveBox(tree, held.id, to.target, to.side, to.target ? part : Math.min(0.35, part)));
    },
  };

  return (
    <div ref={layer} className={`arrange-layer${arranging ? ' on' : ''}${held ? ' holding' : ''}`}>
      {arranging &&
        (Object.entries(boxes) as [BoxId, Rect][]).map(([id, r]) => (
          <div key={id} className={`arrange-box${held?.id === id ? ' held' : ''}`} style={at(r)}>
            <button
              className="arrange-grab"
              aria-label={`Move ${BOX_NAMES[id]}`}
              title="Drag it beside another box, or onto its middle to trade places. Arrow keys trade places too."
              onPointerDown={(e) => grab(e, id)}
              {...drag}
              onKeyDown={(e) => {
                const side = SIDES[e.key];
                if (!side) return;
                e.preventDefault();
                e.stopPropagation();
                const other = neighbour(boxes, id, side);
                if (other) onChange(swapBoxes(tree, id, other));
              }}
            >
              <span className="arrange-name">{BOX_NAMES[id]}</span>
            </button>
            {optional.includes(id) && (
              <button className="arrange-out small" aria-label={`No box for ${BOX_NAMES[id]}`} title="No box of its own: it opens over the left side again" onClick={() => onChange(takeOut(tree, id))}>
                ✕
              </button>
            )}
          </div>
        ))}
      {borders.map((b) => (
        <div
          key={`${b.path.join('.')}:${b.at}`}
          className={`arrange-line ${b.dir}`}
          style={at(b)}
          role="separator"
          aria-orientation={b.dir === 'row' ? 'vertical' : 'horizontal'}
          aria-label="Border between two boxes"
          title="Drag to give one side more room"
          tabIndex={0}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.currentTarget.setPointerCapture?.(e.pointerId);
            line.current = { x: e.clientX, y: e.clientY, tree, border: b };
          }}
          onPointerMove={(e) => {
            const l = line.current;
            if (l) pull(l.border, l.border.dir === 'row' ? e.clientX - l.x : e.clientY - l.y, l.tree);
          }}
          onPointerUp={() => (line.current = null)}
          onPointerCancel={() => (line.current = null)}
          onKeyDown={(e) => {
            const by = { ArrowLeft: -16, ArrowUp: -16, ArrowRight: 16, ArrowDown: 16 }[e.key];
            if (!by || (b.dir === 'row') !== (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;
            e.preventDefault();
            e.stopPropagation();
            pull(b, by);
          }}
        />
      ))}
      {drop && <div className={`arrange-drop${drop.side === 'swap' ? ' swap' : ''}`} style={at(drop.show)} />}
      {held && (
        <div className="arrange-held" style={{ left: held.x, top: held.y }}>
          {BOX_NAMES[held.id]}
        </div>
      )}
      {arranging && (
        <div className="arrange-bar" role="toolbar" aria-label="Arrange the boxes">
          <span>Drag a box to move it, a line to resize.</span>
          {optional.filter((id) => !boxes[id]).map((id) => (
            <button key={id} className="small arrange-new" title="It opens over the left side now. Drag it onto the page to give it a box of its own." aria-label={`Give ${BOX_NAMES[id]} a box`} onPointerDown={(e) => grab(e, id)} {...drag} onKeyDown={(e) => e.key === 'Enter' && onChange(moveBox(tree, id, 'gear', 'bottom', NEW_PART))}>
              + {BOX_NAMES[id]}
            </button>
          ))}
          <button className="small" onClick={onReset}>
            Reset
          </button>
          <button className="small primary" onClick={onDone}>
            Done
          </button>
        </div>
      )}
    </div>
  );
}

/** The button that turns arranging on and off. */
export function ArrangeButton({ arranging, onToggle }: { arranging: boolean; onToggle: () => void }) {
  return (
    <span className="view-toggle arrange-toggle">
      <button className={arranging ? 'active' : ''} aria-pressed={arranging} aria-label="Arrange the boxes" title="Arrange the boxes: move and resize them" onClick={onToggle}>
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M2 2.5h5v11H2zM9.5 2.5H14v4H9.5zM9.5 9H14v4.5H9.5z" />
        </svg>
      </button>
    </span>
  );
}
