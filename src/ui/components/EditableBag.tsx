/** The Battle page's bags, whose items can be moved to try an arrangement. */
import { useMemo, useState } from 'react';
import { withoutPets } from '../../engine/combat/spawns';
import type { GameData } from '../../engine/loader';
import { buildLoadout } from '../../engine/loadout';
import type { Profile } from '../../engine/model';
import { validateLoadout } from '../../engine/validate';
import { useDragLook, dragJustEnded } from '../drag';
import { dropInBag, keyOnSelected, landing, lookOf } from '../state/bagEdit';
import type { KeyAction, UiLayout } from '../state/layoutOps';
import { BagGrid } from './BagGrid';

/** "You moved items here": keep them in the build, or undo. */
export function TryOutBar({ changed, what, onKeep, onUndo }: { changed: boolean; what: string; onKeep: () => void; onUndo: () => void }) {
  if (!changed) return <div className="small muted try-out">Drag items to try another arrangement here; you choose whether to keep it.</div>;
  return (
    <div className="row small try-out changed" role="status">
      <span className="warn">Moved here, not in {what} yet.</span>
      <button className="primary small" onClick={onKeep}>
        Keep it
      </button>
      <button className="small" onClick={onUndo}>
        Undo
      </button>
    </div>
  );
}

/** A bag whose items can be moved, turned and removed here (new ones dropped in from the item browser while it's open). */
export function EditableBag({ data, profile, layout, scope, onChange, acceptsNew = false, noPets = false, fit = false }: { noPets?: boolean; /** Shrink to show the whole bag (BagGrid). */ fit?: boolean; data: GameData; profile: Profile; layout: UiLayout; scope: string; onChange: (l: UiLayout) => void; acceptsNew?: boolean }) {
  const lo = useMemo(() => (noPets ? withoutPets(buildLoadout(data, profile, layout)) : buildLoadout(data, profile, layout)), [data, profile, layout, noPets]);
  const issues = useMemo(() => validateLoadout(lo), [lo]);
  const [sel, setSel] = useState<string | null>(null);
  const [hov, setHov] = useState<string | null>(null);
  useDragLook(scope, (d) => lookOf(lo, d));
  const key = (a: KeyAction) => {
    if (!sel) return;
    const r = keyOnSelected(layout, lo, sel, a);
    if (!r) return;
    if (r.layout) onChange(r.layout);
    setSel(r.selected);
  };
  return (
    <div
      className="editable-bag"
      onClick={(e) => {
        if (!dragJustEnded() && !(e.target as HTMLElement).closest('.item-cell')) setSel(null);
      }}
    >
      <BagGrid
        loadout={lo}
        issues={issues}
        selected={sel}
        hovered={hov}
        maskEdit={false}
        scope={scope}
        fit={fit}
        onSelect={setSel}
        onRotate={() => key('rotate')}
        onHover={setHov}
        onToggleMask={() => {}}
        dropTarget={(d, x, y) => landing(lo, d, x, y)}
        acceptsNew={acceptsNew}
        onDrop={(d, x, y) => {
          const at = landing(lo, d, x, y);
          if (!at) return;
          const r = dropInBag(layout, d, at);
          onChange(r.layout);
          setSel(r.selected);
        }}
        onKey={key}
      />
      {sel && <div className="small muted">Arrows move it, space or another click turns it, Delete removes it.</div>}
    </div>
  );
}
