/**
 * Import a bag from a screenshot (user, 2026-12-12): paste it, drop it or pick the file. The bag is
 * found and read in the browser (no upload, no AI service). With two bags on screen (a battle, the
 * Current / New Backpack choice) the player clicks the one to take. Items it isn't sure of are
 * marked, and the player fixes them in the bag afterwards (Ctrl+Z undoes the import).
 */
import { type DragEvent, type PointerEvent as ReactPointerEvent, useCallback, useEffect, useRef, useState } from 'react';
import type { GameData } from '../../engine/loader';
import { type FoundBag, type Recognized, type RgbaImage, type SeenPet, SIM_COLOURS, findBags, findGrid, petsOnScreen, readPets, recognizeItemsAsync } from '../../engine/screenshot';
import { catalogFor, decodePicture, petPicturesFor, pictureIn } from '../screenshotImport';
import { assetUrl } from '../assets';
import { enginePool } from '../workers/pool';
import { imageUrl } from '../staticData';
import { Dialog } from './Dialog';

interface Props {
  data: GameData;
  /** A picture pasted before the window opened. */
  initial?: Blob | null;
  /** Whose bag it goes into, for the title. */
  target: string;
  /** `pets`: the ones over the bag; empty when the picture shows none. */
  onImport: (items: Recognized[], cols: number, pets: SeenPet[]) => void;
  onCancel: () => void;
}

type Box = { x: number; y: number; w: number; h: number };

/** Names for the bags on screen: the game puts the enemy's (or the current one) above mine (or the new one). */
const bagLabel = (i: number, n: number) => (n === 2 ? (i === 0 ? 'Top bag' : 'Bottom bag') : `Bag ${i + 1}`);

export function ScreenshotImport({ data, initial, target, onImport, onCancel }: Props) {
  const [pic, setPic] = useState<{ img: RgbaImage; url: string } | null>(null);
  const [bags, setBags] = useState<FoundBag[] | null>(null);
  const [chosen, setChosen] = useState(0);
  const [items, setItems] = useState<Recognized[] | null>(null);
  const [pets, setPets] = useState<SeenPet[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  /** How far the reading is (0–1), for the progress bar; null when not reading. */
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drawing, setDrawing] = useState<Box | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const open = useCallback(async (blob: Blob) => {
    setError(null);
    setItems(null);
    setBags(null);
    setBusy('Looking for the bag…');
    try {
      const p = await decodePicture(blob);
      setPic(p);
      await new Promise((r) => setTimeout(r, 0));
      const found = findBags(p.img);
      setBags(found);
      // Two bags: the bottom one is mine in a battle (and the new one on the backpack choice).
      setChosen(found.length > 1 ? found.length - 1 : 0);
      if (!found.length) setError('No bag found. Drag a box round the bag in the picture.');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }, []);

  useEffect(() => {
    if (initial) void open(initial);
  }, [initial, open]);
  useEffect(
    () => () => {
      if (pic) URL.revokeObjectURL(pic.url);
    },
    [pic],
  );

  // Paste anywhere while the window is open.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const blob = pictureIn(e.clipboardData?.items, e.clipboardData?.files);
      if (blob) {
        e.preventDefault();
        void open(blob);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [open]);

  // Read the chosen bag.
  const bag = bags?.[chosen];
  useEffect(() => {
    if (!pic || !bag) return;
    let stale = false;
    setItems(null);
    setPets([]);
    setBusy('Reading the items…');
    setProgress(0);
    void catalogFor(data)
      .then((catalog) => {
        // Spread over the CPU's cores (workers); on the page if they fail. Same reading either way.
        const onProgress = (p: number) => !stale && setProgress(p);
        const opts = { spriteScale: bag.spriteScale };
        return enginePool()
          .recognize(pic.img, bag, catalog, opts, onProgress)
          .catch(() => recognizeItemsAsync(pic.img, bag, catalog, opts, onProgress));
      })
      .then(async (found) => {
        // The pets over the game's bag; a picture of this simulator's bag has none.
        const pictures = bag.spriteScale === 'game' ? await petPicturesFor(data) : [];
        if (stale) return;
        setPets(petsOnScreen(pictures.length ? readPets(pic.img, bag, pictures) : [], found.map((r) => r.itemId), data.pets));
        setItems(found);
      })
      .catch((e) => !stale && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => {
        if (stale) return;
        setBusy(null);
        setProgress(null);
      });
    return () => {
      stale = true;
    };
  }, [pic, bag, data]);

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    const blob = pictureIn(e.dataTransfer.items, e.dataTransfer.files);
    if (blob) void open(blob);
  };

  // A box drawn round the bag when it wasn't found (or the wrong thing was).
  const useBox = (box: Box) => {
    if (!pic) return;
    const g =
      [findGrid(pic.img, {}, box), findGrid(pic.img, { palette: SIM_COLOURS }, box)]
        .map((g, i) => (g ? { ...g, spriteScale: i ? ('fit' as const) : ('game' as const) } : null))
        .filter((g): g is FoundBag => !!g && g.cols >= 4)
        .sort((a, b) => b.confidence - a.confidence)[0] ??
      // Nothing to go on: the box is the bag, 8 cells wide.
      ({ x: box.x, y: box.y, pitch: box.w / 8, cols: 8, rows: Math.max(1, Math.min(6, Math.round(box.h / (box.w / 8)))), confidence: 0, seen: [], spriteScale: 'game' } as FoundBag);
    setError(null);
    setBags([g]);
    setChosen(0);
  };

  const unsure = items?.filter((r) => !r.confident) ?? [];
  const name = (id: string) => data.items.get(id)?.name ?? data.gear.get(id)?.name ?? id;
  const icon = (id: string) => {
    const src = data.items.get(id)?.image ?? data.gear.get(id)?.image ?? data.gear.get(id)?.icon;
    return src ? imageUrl(src) : undefined;
  };

  return (
    <Dialog
      title={`Import ${target} from a screenshot`}
      onCancel={onCancel}
      actions={[{ label: items ? `Put ${items.length} item(s) in the bag` : 'Put in the bag', kind: 'primary', disabled: !items?.length || !bag, onClick: () => bag && items && onImport(items, bag.cols, pets) }]}
    >
      <div className="shot-import" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
        {!pic && (
          <div className="shot-drop">
            <b>Paste a screenshot</b> (Ctrl+V), drop it here, or{' '}
            <button className="small" onClick={() => fileInput.current?.click()}>
              pick a file
            </button>
          </div>
        )}
        <input ref={fileInput} type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && void open(e.target.files[0])} />
        {pic && (
          <div className="shot-panes">
            <Overview pic={pic} bags={bags ?? []} chosen={chosen} onChoose={setChosen} drawing={drawing} setDrawing={setDrawing} onBox={useBox} />
            {bag && <BagView pic={pic} bag={bag} items={items} name={name} icon={icon} />}
          </div>
        )}
        {pic && (
          <div className="row small shot-status">
            {bags && bags.length > 1 && (
              <span className="shot-choice">
                {bags.map((_, i) => (
                  <button key={i} className={`small${i === chosen ? ' primary' : ''}`} onClick={() => setChosen(i)}>
                    {bagLabel(i, bags.length)}
                  </button>
                ))}
              </span>
            )}
            <button className="small" onClick={() => fileInput.current?.click()} title="Or paste / drop another one">
              Other picture
            </button>
          </div>
        )}
        {busy && <div className="small muted">{busy}</div>}
        {progress !== null && (
          <div className="shot-progress" role="progressbar" aria-label="Reading the items" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
            <div style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
        )}
        {error && <div className="small warn">{error}</div>}
        {items && pets.length > 0 && (
          <div className="row small shot-pets" aria-label="Pets found">
            {pets.map((p) => (
              <span key={p.id} className="shot-pet" title={p.stars ? `${data.pets.get(p.id)?.name}: at least ${p.stars}★, by its cost or its items in the bag` : data.pets.get(p.id)?.name}>
                <img src={assetUrl(data.pets.get(p.id)?.icon)} alt="" />
                {data.pets.get(p.id)?.name}
                {p.stars > 0 && <b> {p.stars}★+</b>}
              </span>
            ))}
          </div>
        )}
        {items && (
          <div className="small">
            {items.length} item(s) found
            {unsure.length > 0 && (
              <>
                , <span className="warn">{unsure.length} to check</span> (orange): {countNames(unsure.map((r) => name(r.itemId)))}
              </>
            )}
            . Wrong bag outline? Drag a box round the bag on the left.
          </div>
        )}
      </div>
    </Dialog>
  );
}

/** "Spiked Armor ×4, Rose" */
const countNames = (names: string[]) =>
  [...names.reduce((m, n) => m.set(n, (m.get(n) ?? 0) + 1), new Map<string, number>())].map(([n, k]) => (k > 1 ? `${n} ×${k}` : n)).join(', ');

/** The whole screenshot, small, with the bags found outlined (click one to take it, drag to draw a box). */
function Overview({ pic, bags, chosen, onChoose, drawing, setDrawing, onBox }: { pic: { img: RgbaImage; url: string }; bags: FoundBag[]; chosen: number; onChoose: (i: number) => void; drawing: Box | null; setDrawing: (b: Box | null) => void; onBox: (b: Box) => void }) {
  const H = 300;
  const s = Math.min(H / pic.img.height, 200 / pic.img.width);
  const start = useRef<{ x: number; y: number } | null>(null);
  const at = (e: ReactPointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return { x: (e.clientX - r.left) / s, y: (e.clientY - r.top) / s };
  };
  return (
    <div
      className="shot-overview"
      style={{ width: pic.img.width * s, height: pic.img.height * s, backgroundImage: `url(${pic.url})` }}
      onPointerDown={(e) => {
        if ((e.target as HTMLElement).dataset.bag) return;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        start.current = at(e);
        setDrawing({ ...start.current, w: 0, h: 0 });
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        const p = at(e);
        setDrawing({ x: Math.min(p.x, start.current.x), y: Math.min(p.y, start.current.y), w: Math.abs(p.x - start.current.x), h: Math.abs(p.y - start.current.y) });
      }}
      onPointerUp={() => {
        const b = drawing;
        start.current = null;
        setDrawing(null);
        if (b && b.w * s > 12 && b.h * s > 12) onBox(b);
      }}
    >
      {bags.map((g, i) => (
        <div
          key={i}
          data-bag={i}
          className={`shot-bag${i === chosen ? ' chosen' : ''}`}
          style={{ left: g.x * s, top: g.y * s, width: g.cols * g.pitch * s, height: g.rows * g.pitch * s }}
          onClick={() => onChoose(i)}
          title={bagLabel(i, bags.length)}
        />
      ))}
      {drawing && <div className="shot-drawing" style={{ left: drawing.x * s, top: drawing.y * s, width: drawing.w * s, height: drawing.h * s }} />}
    </div>
  );
}

/** The chosen bag, bigger, with each item read outlined (orange: to check). Hovering an item shows what it was read as at once. */
export function BagView({ pic, bag, items, name, icon }: { pic: { img: RgbaImage; url: string }; bag: FoundBag; items: Recognized[] | null; name: (id: string) => string; icon: (id: string) => string | undefined }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 260;
  const s = W / (bag.cols * bag.pitch);
  const cell = bag.pitch * s;
  const H = bag.rows * cell;
  const shown = hover !== null ? items?.[hover] : undefined;
  let tip: { left: number; top?: number; bottom?: number } | null = null;
  if (shown) {
    const xs = shown.cells.map((c) => c.x);
    const ys = shown.cells.map((c) => c.y);
    const mid = ((Math.min(...xs) + Math.max(...xs) + 1) / 2) * cell;
    const top = Math.min(...ys) * cell;
    const bottom = (Math.max(...ys) + 1) * cell;
    // Above the item, unless it's in the top row: then below.
    tip = top > 0 ? { left: mid, bottom: H - top + 4 } : { left: mid, top: bottom + 4 };
  }
  return (
    <div
      className="shot-bagview"
      onPointerLeave={() => setHover(null)}
      style={{
        width: W,
        height: H,
        backgroundImage: `url(${pic.url})`,
        backgroundSize: `${pic.img.width * s}px ${pic.img.height * s}px`,
        backgroundPosition: `${-bag.x * s}px ${-bag.y * s}px`,
      }}
    >
      {items?.map((r, i) =>
        r.cells.map((c) => (
          <div
            key={`${i}:${c.x},${c.y}`}
            className={`shot-cell${r.confident ? '' : ' unsure'}${hover === i ? ' hover' : ''}`}
            style={{ left: c.x * cell, top: c.y * cell, width: cell, height: cell }}
            aria-label={name(r.itemId)}
            onPointerEnter={() => setHover(i)}
          />
        )),
      )}
      {shown && tip && (
        <div className={`shot-tip${shown.confident ? '' : ' unsure'}`} style={tip} role="tooltip">
          <div className="shot-tip-main">
            {icon(shown.itemId) && <img src={icon(shown.itemId)} alt="" />}
            <b>{name(shown.itemId)}</b>
            <span className="shot-tip-score">{Math.round(shown.score * 100)}%</span>
          </div>
          {!shown.confident && <div className="shot-tip-note">Not sure: check it</div>}
          {shown.runnerUp && (
            <div className="shot-tip-alt">
              or {icon(shown.runnerUp.itemId) && <img src={icon(shown.runnerUp.itemId)} alt="" />}
              {name(shown.runnerUp.itemId)} {Math.round(shown.runnerUp.score * 100)}%
            </div>
          )}
        </div>
      )}
    </div>
  );
}
