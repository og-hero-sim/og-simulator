/**
 * Build codes in the app (user, 2026-11-24): Export shows the build as a short code to copy (choose what goes in:
 * by default the build, gear, pets and skins; the battle settings and the full profile are extras); Import takes a
 * pasted code. They replace build files.
 */
import { useMemo, useState } from 'react';
import { type CodeParts, DEFAULT_PARTS, decodeBuildCode } from '../../engine/saves/buildCode';
import { Dialog } from './Dialog';
import { copyImage, downloadBlob } from '../bagImage';
import { pictureIn } from '../screenshotImport';
import { ShotIcon } from './ShotIcon';

const PART_LABELS: [keyof CodeParts, string, string][] = [
  ['build', 'Build', 'hero, bag, items and storage'],
  ['gear', 'Gear', 'pieces, rarities and tiers'],
  ['pets', 'Pets', 'which pets and which are active'],
  ['skins', 'Skins', 'skin skills and their quests'],
  ['battle', 'Battle settings', 'mode, opponent, seed and runs'],
];

/** Copy text: the clipboard where the browser allows it, else the selected text box. */
export async function copyText(text: string, box: HTMLTextAreaElement | null = null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    box?.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    }
  }
}

export function ExportCodeDialog({ title, makeCode, allowAccount, puzzle = false, onClose, bagImage }: { /** A puzzle's build: the profile is the puzzle's, and goes in unless it's unticked (skill links and blessings are in it). */ puzzle?: boolean; title: string; makeCode: (parts: CodeParts, withAccount: boolean) => string; allowAccount: boolean; onClose: () => void; /** The bag as a picture (user, 2026-12-12): download it or copy it. */ bagImage?: { make: () => Promise<Blob>; filename: string } }) {
  const [picture, setPicture] = useState<string | null>(null);
  const pictureDo = async (how: 'download' | 'copy') => {
    if (!bagImage) return;
    try {
      const blob = await bagImage.make();
      if (how === 'download') {
        downloadBlob(bagImage.filename, blob);
        setPicture('Downloaded ✓');
      } else setPicture((await copyImage(blob)) ? 'Copied ✓ Paste it anywhere.' : "This browser won't copy pictures: use Download PNG.");
    } catch (e) {
      setPicture(`Couldn't make the picture: ${(e as Error).message}`);
    }
  };
  const [parts, setParts] = useState<CodeParts>(DEFAULT_PARTS);
  const [withAccount, setWithAccount] = useState(puzzle);
  const [copied, setCopied] = useState<boolean | null>(null);
  const [box, setBox] = useState<HTMLTextAreaElement | null>(null);
  const result = useMemo(() => {
    try {
      return { code: makeCode(parts, withAccount), error: null };
    } catch (e) {
      return { code: '', error: (e as Error).message };
    }
  }, [parts, withAccount, makeCode]);
  const nothing = !Object.values(parts).some(Boolean) && !withAccount;
  return (
    <Dialog
      title={title}
      onCancel={onClose}
      actions={[{ label: copied ? 'Copied ✓' : 'Copy code', kind: 'primary', disabled: !result.code || nothing, onClick: () => void copyText(result.code, box).then(setCopied) }]}
    >
      <p className="small muted">{puzzle ? "Opens with Import on the Build page, or as your Arena opponent on the Battle page. To fight exactly like here, also use its profile when you import it: that replaces yours, so export your account first." : 'Share the code anywhere (Discord, a note); Import on the Build tab opens it again.'}</p>
      <fieldset className="code-parts">
        <legend className="small">What goes in</legend>
        {PART_LABELS.filter(([k]) => !puzzle || k !== 'battle').map(([k, label, what]) => (
          <label key={k} className="small">
            <input type="checkbox" checked={parts[k]} onChange={(e) => (setParts((p) => ({ ...p, [k]: e.target.checked })), setCopied(null))} /> <b>{label}</b> <span className="muted">({what})</span>
          </label>
        ))}
        {allowAccount && (
          <label className="small">
            <input type="checkbox" checked={withAccount} onChange={(e) => (setWithAccount(e.target.checked), setCopied(null))} /> <b>{puzzle ? "The puzzle's profile" : 'Full profile'}</b>{' '}
            <span className="muted">({puzzle ? 'its stars, skill links, blessings, auras and HP / ATK / Block' : 'HP / ATK / Block, heroes and stars, blessings, pets and skins owned, auras'})</span>
          </label>
        )}
      </fieldset>
      {result.error ? (
        <p className="field-error">Couldn't make a code: {result.error}</p>
      ) : (
        <>
          <textarea ref={setBox} className="code-box" aria-label="Build code" readOnly value={nothing ? '' : result.code} rows={4} onFocus={(e) => e.currentTarget.select()} />
          <div className="small muted">{nothing ? 'Tick at least one part.' : `${result.code.length} characters`}</div>
          {copied === false && <div className="field-warn">Copying isn't allowed here: the code is selected, press Ctrl+C.</div>}
        </>
      )}
      {bagImage && (
        <fieldset className="code-parts bag-picture">
          <legend className="small">Picture of the bag</legend>
          <div className="row">
            <button className="small" onClick={() => void pictureDo('download')}>
              Download PNG
            </button>
            <button className="small" onClick={() => void pictureDo('copy')}>
              Copy image
            </button>
            {picture && <span className="small muted" role="status">{picture}</span>}
          </div>
          <div className="small muted">Import → screenshot reads it back into a bag.</div>
        </fieldset>
      )}
    </Dialog>
  );
}

/** What a pasted code holds, in words. */
function describe(code: string): { ok: true; text: string; account: boolean } | { ok: false; error: string } | null {
  if (!code.trim()) return null;
  try {
    const d = decodeBuildCode(code);
    const parts = PART_LABELS.filter(([k]) => d.parts[k]).map(([, label]) => label.toLowerCase());
    if (d.account) parts.push('full profile');
    const name = typeof d.build.name === 'string' ? `"${d.build.name}"` : 'A build';
    const hero = typeof d.build.hero === 'string' ? ` (${d.build.hero.replace(/_/g, ' ')})` : '';
    const items = Array.isArray(d.build.placements) ? `, ${d.build.placements.length} items` : '';
    return { ok: true, text: `${name}${hero}${items}: ${parts.join(', ')}.`, account: !!d.account };
  } catch (e) {
    return { ok: false, error: `Can't read it: ${(e as Error).message}.` };
  }
}

export function ImportCodeDialog({
  title,
  onImport,
  allowAccount,
  note,
  onClose,
  onScreenshot,
}: {
  title: string;
  /** Read the bag from a screenshot instead (a picture pasted here goes along). */
  onScreenshot?: (picture: Blob | null) => void;
  /** Open the code; useAccount: also make its profile mine. */
  onImport: (code: string, useAccount: boolean) => void;
  allowAccount: boolean;
  /** What happens to what's open now (unsaved changes …). */
  note?: string;
  onClose: () => void;
}) {
  const [code, setCode] = useState('');
  const [useAccount, setUseAccount] = useState(false);
  const info = describe(code);
  return (
    <Dialog title={title} onCancel={onClose} actions={[{ label: 'Import', kind: 'primary', disabled: !info?.ok, onClick: () => onImport(code, useAccount && !!info?.ok && info.account) }]}>
      <textarea
        className="code-box"
        aria-label="Paste a build code"
        placeholder={onScreenshot ? 'Paste a build code (or a screenshot) here' : 'Paste a build code here'}
        autoFocus
        rows={4}
        value={code}
        onChange={(e) => setCode(e.target.value)}
        onPaste={(e) => {
          const picture = onScreenshot && pictureIn(e.clipboardData.items, e.clipboardData.files);
          if (!picture) return;
          e.preventDefault();
          onScreenshot(picture);
        }}
      />
      {onScreenshot && (
        <button className="small shot-from-import" onClick={() => onScreenshot(null)} title="Read the bag from a game screenshot into this build's bag">
          <ShotIcon dir="in" /> From a screenshot
        </button>
      )}
      {info && (info.ok ? <div className="small">{info.text}</div> : <div className="field-error">{info.error}</div>)}
      {info?.ok && info.account && allowAccount && (
        <label className="small" style={{ display: 'block', marginTop: 6 }}>
          <input type="checkbox" checked={useAccount} onChange={(e) => setUseAccount(e.target.checked)} /> Also use its full profile as mine{' '}
          <span className="muted">(replaces your HP / ATK / Block, heroes, blessings, pets and skins owned; your saved builds stay)</span>
        </label>
      )}
      {note && <p className="small muted">{note}</p>}
    </Dialog>
  );
}
