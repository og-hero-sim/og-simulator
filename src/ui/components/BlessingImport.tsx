/**
 * Import a hero's blessings from a screenshot of the game's Dragon's Blessing screen (suggested on Discord, owner's
 * samples 2026-12-24): paste it, drop it or pick the file. It's read in the browser (no upload, no AI service). Each
 * row shows the piece of the screenshot beside what was read, and the ones that need a look are marked.
 */
import { type CSSProperties, type DragEvent, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { GameData, Hero } from '../../engine/loader';
import type { Profile } from '../../engine/model';
import { type BlessingText, type MatchedBlessing, type MatchedShot, type RgbaImage, matchBlessingShot, readBlessingShot } from '../../engine/screenshot';
import { decodePicture, pictureIn } from '../screenshotImport';
import { rarityColor } from './BagGrid';
import { Dialog } from './Dialog';
import type { Update } from './SetupEditors';
import { ShotIcon } from './ShotIcon';

/** The button that opens the import (beside the hero's blessings). */
export function BlessingImportButton({ onClick }: { onClick: () => void }) {
  return (
    <button className="small blessing-import" onClick={onClick} title="Read the blessings from a screenshot of the game's Dragon's Blessing screen">
      <ShotIcon dir="in" /> From screenshot
    </button>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function BlessingImport({ hero, profile, data, update, onClose }: { hero: Hero; profile: Profile; data: GameData; update: Update; onClose: () => void }) {
  const [pic, setPic] = useState<{ img: RgbaImage; url: string } | null>(null);
  const [shot, setShot] = useState<MatchedShot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const open = useCallback(
    async (blob: Blob) => {
      setError(null);
      setShot(null);
      setBusy(true);
      try {
        const p = await decodePicture(blob);
        setPic(p);
        await new Promise((r) => setTimeout(r, 0));
        const read = matchBlessingShot(readBlessingShot(p.img), data, hero.id);
        setShot(read);
        if (!read.rows.length) setError("No blessings found in this picture. Open the hero's Dragon's Blessing screen in the game and take the screenshot there.");
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(false);
      }
    },
    [data, hero.id],
  );
  useEffect(
    () => () => {
      if (pic) URL.revokeObjectURL(pic.url);
    },
    [pic],
  );

  // This window is over others (the hero's box): Escape and Ctrl+V are only for it.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const blob = pictureIn(e.clipboardData?.items, e.clipboardData?.files);
      if (!blob) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      void open(blob);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('paste', onPaste, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('paste', onPaste, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [open, onClose]);

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    const blob = pictureIn(e.dataTransfer.items, e.dataTransfer.files);
    if (blob) void open(blob);
  };

  // A screenshot of another hero goes to that hero.
  const target = shot?.hero ?? hero;
  const owned = profile.heroes.some((h) => h.id === target.id);
  const found = shot?.rows.flatMap((r) => (r.blessing ? [r.blessing] : [])) ?? [];
  const save = () => {
    update((p) => {
      const h = p.heroes.find((x) => x.id === target.id);
      if (h) h.blessings = { level: h.blessings?.level ?? data.config!.blessings.default_level, equipped: found.map(({ id, rarity, value }) => ({ id, rarity, value })) };
    });
    onClose();
  };

  return createPortal(
    <Dialog
      title={`Import ${hero.name}'s blessings from a screenshot`}
      className="blessing-shot"
      onCancel={onClose}
      actions={[{ label: found.length ? `Set ${target.name}'s ${found.length} blessing${found.length > 1 ? 's' : ''}` : 'Set blessings', kind: 'primary', disabled: !found.length || !owned, onClick: save }]}
    >
      <div onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
        {!pic && (
          <div className="shot-drop">
            <b>Paste a screenshot</b> of the game's Dragon's Blessing screen (Ctrl+V), drop it here, or{' '}
            <button className="small" onClick={() => fileInput.current?.click()}>
              pick a file
            </button>
          </div>
        )}
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          hidden
          aria-label="Screenshot file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void open(file);
          }}
        />
        {shot && target.id !== hero.id && (
          <div className="small warn" role="status">
            This is {target.name}'s screen, so {owned ? `it sets ${target.name}'s blessings.` : `tick that you own ${target.name} first.`}
          </div>
        )}
        {pic && shot && shot.rows.length > 0 && (
          <ul className="blessing-shot-rows">
            {shot.rows.map((r) => (
              <li key={r.row.y}>
                <Strip pic={pic} row={r.row} />
                <Reading blessing={r.blessing} text={r.row.text} data={data} />
              </li>
            ))}
          </ul>
        )}
        {busy && <div className="small muted">Reading the blessings…</div>}
        {error && <div className="small warn">{error}</div>}
        {pic && !busy && (
          <div className="row small shot-status">
            <button className="small" onClick={() => fileInput.current?.click()} title="Or paste / drop another one">
              Other picture
            </button>
          </div>
        )}
      </div>
    </Dialog>,
    document.body,
  );
}

function Reading({ blessing, text, data }: { blessing: MatchedBlessing | null; text: string; data: GameData }) {
  const def = blessing && data.blessings.get(blessing.id);
  if (!def) return <div className="blessing-shot-read warn">Couldn't read this one, so it's left out{text ? `: "${text}"` : '.'}</div>;
  return (
    <div className="blessing-shot-read" style={{ ['--rc' as string]: rarityColor(blessing.rarity) } as CSSProperties}>
      <span className="blessing-shot-name">
        {def.kind === 'unique' ? '★ ' : ''}
        {def.name}
      </span>
      <b>
        {blessing.value}
        {def.unit === 'pct' ? '%' : def.unit === 'seconds' ? 's' : ''}
      </b>
      <span className="blessing-shot-rarity">{cap(blessing.rarity)}</span>
      {!blessing.sure && <span className="warn">Not sure: check it</span>}
    </div>
  );
}

/** The row's piece of the screenshot: the rarity tab and the box. */
function Strip({ pic, row }: { pic: { img: RgbaImage; url: string }; row: BlessingText }) {
  const s = row.h / 100;
  const x = row.x - 6 * s;
  const y = Math.max(0, row.y - 48 * s);
  const w = row.w + 12 * s;
  const h = row.y + row.h + 6 * s - y;
  // In % of the strip's own size, so it can be any width.
  const at = (from: number, size: number, all: number) => (all > size ? `${(from / (all - size)) * 100}%` : '0%');
  return (
    <div
      className="blessing-shot-strip"
      role="img"
      aria-label={row.text}
      style={{
        aspectRatio: `${w} / ${h}`,
        backgroundImage: `url(${pic.url})`,
        backgroundSize: `${(pic.img.width / w) * 100}% ${(pic.img.height / h) * 100}%`,
        backgroundPosition: `${at(x, w, pic.img.width)} ${at(y, h, pic.img.height)}`,
      }}
    />
  );
}
