/** A page's boxes where the player put them (the Build page, the puzzles): measuring the page, each box's place, and arranging mode. */
import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type BoxId, type Node, placeBoxes, usualPlaces, usualPuzzlePlaces } from '../arrange';
import { useFolded } from '../components/Panel';
import type { BoxView } from '../components/SlotTiles';
import { type Settings, setSettings } from '../settings';

/** The Build page's boxes that fold. */
const FOLDABLE = ['build', 'hero', 'pets', 'skins', 'links', 'gear', 'bag', 'items'].map((x) => `battle.${x}`);

interface Arranging {
  /** The saved arrangement; null while the page doesn't use one. */
  arranged: Node | null;
  folded: ReadonlySet<string>;
  /** The first time: saves the boxes as they are on this screen. */
  begin: (page: HTMLElement | null) => void;
}

/** A page's boxes where the player put them (arrange.ts): each gets its place in px, so the page always fits. */
function useBoxPlaces({ arranged, folded, begin }: Arranging) {
  const [arranging, setArranging] = useState(false);
  const el = useRef<HTMLDivElement | null>(null);
  const on = useRef(false);
  on.current = !!arranged;
  const stop = useRef<(() => void) | null>(null);
  const [pageRoom, setPageRoom] = useState<{ w: number; h: number } | null>(null);
  const measure = useCallback(() => {
    stop.current?.();
    stop.current = null;
    const box = on.current ? el.current : null;
    if (!box) return;
    const read = () => setPageRoom((p) => (p && p.w === box.clientWidth && p.h === box.clientHeight ? p : { w: box.clientWidth, h: box.clientHeight }));
    read();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read);
    ro?.observe(box);
    stop.current = () => ro?.disconnect();
  }, []);
  // Measured when the page appears (after a reload, only once its data is loaded) and when arranging starts. Nothing is drawn twice for a page that isn't arranged.
  const page = useCallback((box: HTMLDivElement | null) => ((el.current = box), measure()), [measure]);
  useLayoutEffect(measure, [measure, !!arranged]);
  const places = useMemo(() => (arranged && pageRoom ? placeBoxes(arranged, pageRoom.w, pageRoom.h, folded).boxes : null), [arranged, pageRoom, folded]);
  // Escape and going to another page end the arranging.
  useEffect(() => {
    if (!arranging) return;
    if (!arranged) return setArranging(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setArranging(false);
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [arranging, !!arranged]);
  /** Where a box goes, when they're arranged. */
  const placeOf = (id: BoxId): CSSProperties | undefined => {
    const b = places?.[id];
    return b ? { left: b.x, top: b.y, width: b.w, height: b.h } : undefined;
  };
  const startArranging = () => {
    begin(el.current);
    setArranging(true);
  };
  return { arranging, setArranging, arranged, page, pageRoom, folded, places, placeOf, startArranging };
}

const rectOf = (page: HTMLElement | null, sel: string | undefined) => {
  const b = sel ? page?.querySelector<HTMLElement>(sel)?.getBoundingClientRect() : undefined;
  return b?.width && b.height ? { w: b.width, h: b.height, left: b.left } : null;
};

/** `shown`: a wide Build page is open. */
export function useArrangement({ settings, shown, gearView }: { settings: Settings; shown: boolean; gearView: BoxView }) {
  const foldedIds = useFolded(FOLDABLE);
  const folded = useMemo(() => new Set(foldedIds.split(',').map((x) => x.replace('battle.', ''))), [foldedIds]);
  const boxes = useBoxPlaces({
    arranged: shown ? settings.arrangement : null,
    folded,
    begin: (page) => {
      if (settings.arrangement) return;
      const sel: Partial<Record<BoxId, string>> = { build: '.build-strip', hero: '.setup-hero', pets: '.setup-pets', skins: '.setup-skins', links: '.setup-links', gear: '.setup-gear', bag: '.build-bag', items: '.build-items' };
      const rect = (id: BoxId) => rectOf(page, sel[id]);
      const [skins, links] = [rect('skins'), rect('links')];
      setSettings({ arrangement: usualPlaces({ gearList: gearView === 'list', sideBySide: !!skins && !!links && links.left > skins.left + 20, size: rect }) });
    },
  });
  /** Too narrow for its usual title and pictures. */
  const slimBox = (id: BoxId) => ((boxes.places?.[id]?.w ?? Infinity) < 180 ? ' slim-box' : '');
  return { ...boxes, slimBox };
}
export type Arrangement = ReturnType<typeof useArrangement>;

const NONE: ReadonlySet<string> = new Set();
/** A puzzle's boxes (Discord suggestion, 2027-01-02: "add dynamic layout change from build into puzzle too"). `shown`: a puzzle in a wide window. */
export function usePuzzleBoxes({ settings, shown, shop }: { settings: Settings; shown: boolean; shop: boolean }) {
  const key = shop ? 'arenaArrangement' : 'puzzleArrangement';
  const save = (tree: Node | null) => setSettings({ [key]: tree });
  const sel: Partial<Record<BoxId, string>> = { score: '.puzzle-side > .panel', play: '.puzzle-bag', items: '.arena-shop' };
  const boxes = useBoxPlaces({ arranged: shown ? settings[key] : null, folded: NONE, begin: (page) => void (settings[key] || save(usualPuzzlePlaces(shop, (id) => rectOf(page, sel[id])))) });
  return { ...boxes, save };
}
export type PuzzleBoxes = ReturnType<typeof usePuzzleBoxes>;
