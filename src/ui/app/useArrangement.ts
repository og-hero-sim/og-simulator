/** The Build page's boxes where the player put them: measuring the page, each box's place, and arranging mode. */
import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type BoxId, placeBoxes, usualPlaces } from '../arrange';
import { useFolded } from '../components/Panel';
import type { BoxView } from '../components/SlotTiles';
import { type Settings, setSettings } from '../settings';

/** The Build page's boxes that fold. */
const FOLDABLE = ['build', 'hero', 'pets', 'skins', 'links', 'gear', 'bag', 'items'].map((x) => `battle.${x}`);

/** `shown`: a wide Build page is open, the only place the boxes can be arranged. */
export function useArrangement({ settings, shown, gearView }: { settings: Settings; shown: boolean; gearView: BoxView }) {
  // The Build page's boxes where the player put them (arrange.ts): each gets its place in px, so the page always fits.
  const [arranging, setArranging] = useState(false);
  const arranged = shown ? settings.arrangement : null;
  const buildPage = useRef<HTMLDivElement>(null);
  const watched = useRef<{ el: HTMLDivElement; stop: () => void } | null>(null);
  const [pageRoom, setPageRoom] = useState<{ w: number; h: number } | null>(null);
  const foldedIds = useFolded(FOLDABLE);
  const foldedBoxes = useMemo(() => new Set(foldedIds.split(',').map((x) => x.replace('battle.', ''))), [foldedIds]);
  // Looked at after every render: after a reload the page only appears once the data is loaded, and must be measured then.
  useLayoutEffect(() => {
    const el = arranged ? buildPage.current : null;
    if ((watched.current?.el ?? null) === el) return;
    watched.current?.stop();
    watched.current = null;
    if (!el) return;
    const read = () => setPageRoom((p) => (p && p.w === el.clientWidth && p.h === el.clientHeight ? p : { w: el.clientWidth, h: el.clientHeight }));
    read();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read);
    ro?.observe(el);
    watched.current = { el, stop: () => ro?.disconnect() };
  });
  useEffect(
    () => () => {
      watched.current?.stop();
      watched.current = null;
    },
    [],
  );
  const places = useMemo(() => (arranged && pageRoom ? placeBoxes(arranged, pageRoom.w, pageRoom.h, foldedBoxes).boxes : null), [arranged, pageRoom, foldedBoxes]);
  // Escape and going to another page end the arranging.
  useEffect(() => {
    if (!arranging) return;
    if (!arranged) return setArranging(false);
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setArranging(false);
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [arranging, !!arranged]);
  /** Too narrow for its usual title and pictures. */
  const slimBox = (id: BoxId) => ((places?.[id]?.w ?? Infinity) < 180 ? ' slim-box' : '');
  /** Where a box goes, when they're arranged. */
  const placeOf = (id: BoxId): CSSProperties | undefined => {
    const b = places?.[id];
    return b ? { left: b.x, top: b.y, width: b.w, height: b.h } : undefined;
  };
  /** The first time, the boxes start where they are on this screen. */
  const startArranging = () => {
    if (!settings.arrangement) {
      const page = buildPage.current;
      const sel: Record<BoxId, string> = { build: '.build-strip', hero: '.setup-hero', pets: '.setup-pets', skins: '.setup-skins', links: '.setup-links', gear: '.setup-gear', bag: '.build-bag', items: '.build-items', details: '.none' };
      const rect = (id: BoxId) => page?.querySelector<HTMLElement>(sel[id])?.getBoundingClientRect();
      const [skins, links] = [rect('skins'), rect('links')];
      setSettings({
        arrangement: usualPlaces({
          gearList: gearView === 'list',
          sideBySide: !!skins && !!links && links.left > skins.left + 20,
          size: (id) => {
            const b = rect(id);
            return b ? { w: b.width, h: b.height } : null;
          },
        }),
      });
    }
    setArranging(true);
  };
  return { arranging, setArranging, arranged, buildPage, pageRoom, foldedBoxes, places, slimBox, placeOf, startArranging };
}
export type Arrangement = ReturnType<typeof useArrangement>;
