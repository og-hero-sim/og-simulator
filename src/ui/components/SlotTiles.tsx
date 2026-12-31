/**
 * Compact view for the Gear, Pets and Skins boxes (tester's idea, user 2026-12-13): a row of slot pictures; an
 * empty slot shows an empty-slot picture. Clicking one opens its full inputs under the row (clicking it again
 * closes them). The box's view (list / compact) is kept in this browser.
 */
import { type PointerEvent as ReactPointerEvent, type ReactNode, useEffect, useState } from 'react';
import { dragJustEnded } from '../drag';
import { assetUrl, petCostIcon } from '../assets';
import { ViewToggle } from './ItemBrowser';

export type BoxView = 'list' | 'compact';

const storedView = (key: string): BoxView => {
  try {
    return localStorage.getItem(key) === 'compact' ? 'compact' : 'list';
  } catch {
    return 'list';
  }
};
const viewReaders = new Set<() => void>();
/** Reads every box's list / pictures choice again (imported settings). */
export const rereadBoxViews = () => viewReaders.forEach((f) => f());

export function useBoxView(box: string): [BoxView, (v: BoxView) => void, ReactNode] {
  const key = `og-sim/box-view/${box}`;
  const [view, setView] = useState<BoxView>(() => storedView(key));
  useEffect(() => {
    const read = () => setView(storedView(key));
    viewReaders.add(read);
    return () => void viewReaders.delete(read);
  }, [key]);
  const set = (v: BoxView) => {
    setView(v);
    try {
      localStorage.setItem(key, v);
    } catch {
      /* a convenience only */
    }
  };
  return [view, set, <ViewToggle view={view} onChange={set} />];
}

export interface SlotTile {
  key: string;
  /** What the slot holds, or the slot's name when empty. */
  label: string;
  src?: string;
  /** Rarity colour of the border. */
  color?: string;
  empty?: boolean;
  /** Small text in the corner (stars, +tier). */
  badge?: string;
  /** Not open yet: a lock over the slot (user, 2026-12-13). */
  locked?: boolean;
  /** Two heroes: whose slot it is, as a small portrait in the corner. */
  owner?: string;
  /** The weapon's artifact: its picture, greyed without it, and its stars (Discord suggestion, 2026-12-29). */
  artifact?: { src: string; stars: number | null };
  /** Pet activation cost: that many blue gems, like the game. */
  cost?: number;
  dim?: boolean;
  /** Shown but can't be opened (pets in a raid). */
  disabled?: boolean;
  /** Empty slot: which game glyph to show (weapon, shield, ring, glove, pet, skin, link). */
  glyph?: string;
  /** A one-click on / off switch in the tile's corner (a pet's Active, user 2026-12-14), so the slot needn't be opened. */
  toggle?: { on: boolean; onChange: (on: boolean) => void; label: string; /** A tick instead of the power sign (a skin's quest). */ tick?: boolean };
  /** Pressed: it can be dragged (gear into the bag, tester 2026-12-14); a press that doesn't move stays a click. */
  onPointerDown?: (e: ReactPointerEvent) => void;
}

/** The game's empty-slot glyphs, cut from the user's screenshots (data/images/slots, 2026-12-13). */
export const slotGlyph = (kind: string): string => assetUrl(`images/slots/${kind}.png`);

/** What a small on / off switch shows: a power sign, or a tick. */
export const SwitchSign = ({ tick = false }: { tick?: boolean }) => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    {tick ? (
      <path d="M3.2 8.6l3.2 3.2 6.4-7.2" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    ) : (
      <>
        <path d="M8 2.2v5.2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <path d="M4.6 4.6a5 5 0 1 0 6.8 0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </>
    )}
  </svg>
);

export function SlotTiles({ tiles, open, onOpen, label, className = '' }: { tiles: SlotTile[]; open: string | null; onOpen: (key: string | null) => void; label: string; className?: string }) {
  return (
    <div className={`slot-tiles ${className}`} role="list" aria-label={label}>
      {tiles.map((t) => {
        const tile = (
            <button
              key={t.key}
              role="listitem"
              className={`slot-tile${t.empty ? ' empty' : ''}${t.glyph ? ` slot-${t.glyph}` : ''}${t.dim ? ' dim' : ''}${open === t.key ? ' open' : ''}`}
              style={t.color ? { ['--rc' as string]: t.color } : undefined}
              aria-label={t.label}
              aria-expanded={open === t.key}
              title={t.disabled ? undefined : t.label}
              disabled={t.disabled}
              onPointerDown={t.onPointerDown}
              onClick={() => !dragJustEnded() && onOpen(open === t.key ? null : t.key)}
            >
              {t.src ? <img src={t.src} alt="" draggable={false} /> : t.glyph ? <img className="slot-glyph" src={slotGlyph(t.glyph)} alt="" draggable={false} /> : null}
              {t.locked && (
                <svg className="slot-lock" viewBox="0 0 16 16" aria-hidden="true">
                  <rect x="3" y="7" width="10" height="7.5" rx="1.5" fill="currentColor" />
                  <path d="M5.2 7V5.2a2.8 2.8 0 0 1 5.6 0V7" fill="none" stroke="currentColor" strokeWidth="1.8" />
                </svg>
              )}
              {t.owner && <img className="slot-owner" src={t.owner} alt="" draggable={false} />}
              {t.artifact && (
                <span className={`slot-artifact${t.artifact.stars === null ? ' off' : ''}`} aria-hidden="true">
                  <img src={t.artifact.src} alt="" draggable={false} />
                  {t.artifact.stars === null ? '-' : `${t.artifact.stars}★`}
                </span>
              )}
              {t.cost ? <span className="slot-cost" aria-hidden="true">{Array.from({ length: t.cost }, (_, k) => <img key={k} src={petCostIcon()} alt="" />)}</span> : null}
              {t.badge && <span className="slot-badge">{t.badge}</span>}
            </button>
        );
        if (!t.toggle) return tile;
        const tg = t.toggle;
        return (
          <span key={t.key} className="slot-wrap" role="none">
            {tile}
            <button
              type="button"
              className={`slot-switch${tg.on ? ' on' : ''}`}
              role="switch"
              aria-checked={tg.on}
              aria-label={tg.label}
              title={`${tg.label}: ${tg.on ? 'on, click to turn off' : 'off, click to turn on'}`}
              onClick={(e) => {
                e.stopPropagation();
                tg.onChange(!tg.on);
              }}
            >
              <SwitchSign tick={tg.tick} />
            </button>
          </span>
        );
      })}
    </div>
  );
}

/** Remembers which slot is open. */
export function useOpenSlot(): [string | null, (k: string | null) => void] {
  return useState<string | null>(null);
}
