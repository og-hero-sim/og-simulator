/**
 * Entering a build for the build ladder (the owner, 2026-12-30: "make sure we can input the stat types we want when entering a build, add
 * a slider from the min to max values for the given gear in the build"): paste its code, pick its HP and ATK, copy the command.
 */
import { useMemo, useState } from 'react';
import { MIDDLE, decodeOwnBuild, encodeOwnBuild, limitsOfAccount, statRange, statsOf } from '../../engine/arena/account';
import { loadoutOf, sideOf } from '../../engine/arena/league';
import { askFirst, chanceText, realismOf, tooDear } from '../../engine/arena/realism';
import type { GameData } from '../../engine/loader';
import { formatShown } from '../../engine/numbers';
import { coinIcon } from '../assets';
import { readBuildCode } from '../state/puzzleCodes';
import { BuildPics } from './ArenaPics';
import { BagPreview } from './BagPreview';
import { copyText } from './CodeDialogs';
import { Dialog } from './Dialog';

const SLIDERS = [
  { id: 'hp', name: 'HP', of: 'shield and gloves' },
  { id: 'atk', name: 'ATK', of: 'weapon and rings' },
] as const;

export function LadderEntryDialog({ data, onClose }: { data: GameData; onClose: () => void }) {
  const [text, setText] = useState('');
  const [levels, setLevels] = useState<typeof MIDDLE | null>(null);
  const [copied, setCopied] = useState<boolean | null>(null);
  /** The realistic score is very low and the button was pressed once: the next press means it. */
  const [asked, setAsked] = useState(false);
  const read = useMemo(() => (text.trim() ? readBuildCode(data, text.trim()) : null), [data, text]);
  const b = useMemo(() => (read?.ok ? decodeOwnBuild(data, read.code) : null), [data, read]);
  const at = levels ?? b?.account.levels ?? MIDDLE;
  const shown = useMemo(() => {
    if (!b) return null;
    return { loadout: loadoutOf(data, sideOf(data, b.limits, b.entry)), real: realismOf(data, b.limits, b.entry), dear: tooDear(data, b.limits, b.entry), range: statRange(data, b.entry.gear, b.account.gear) };
  }, [data, b]);
  const account = b && { ...b.account, levels: at };
  const stats = account && statsOf(data, account, b.entry.gear);
  const code = account && encodeOwnBuild(data, account, b.entry);
  const change = (next: () => void) => (setCopied(null), setAsked(false), next());
  const low = !!shown && !shown.dear && askFirst(data, shown.real);
  const press = () => (low && !asked ? setAsked(true) : void copyText(`/ladder add codes:${code}${low ? ' sure:yes' : ''}`).then(setCopied));
  return (
    <Dialog
      title="Enter a build"
      className="ladder-entry"
      cancelLabel="Close"
      onCancel={onClose}
      actions={[{ label: copied ? 'Copied' : low && asked ? 'Yes, copy it anyway' : 'Copy command', kind: 'primary', disabled: !code || !!shown?.dear, onClick: press }]}
    >
      <textarea className="code-box" aria-label="Paste a build code" placeholder="Paste a code from the puzzles, or a build code with its profile" autoFocus rows={2} value={text} onChange={(e) => change(() => (setText(e.target.value), setLevels(null)))} />
      {read && !read.ok && <div className="field-error">That code doesn't work: {read.why}.</div>}
      {b && shown && stats && (
        <>
          {read?.ok && read.left.length > 0 && <div className="small muted">Left out, because the hero can't have it: {read.left.join(', ')}</div>}
          <div className="ladder-body">
            <BagPreview loadout={shown.loadout} cell={21} />
            <div className="ladder-pics">
              <BuildPics data={data} limits={limitsOfAccount(data, b.league, b.account, b.entry)} entry={b.entry} levels />
            </div>
          </div>
          <div className="entry-stats" role="group" aria-label="Stats">
            {SLIDERS.map((s) => (
              <label key={s.id} title={`From every gear piece at level 1 to the highest levels seen, for the gear in this build. The levels of the ${s.of} raise it`}>
                <span>{s.name}</span>
                <small className="muted">{formatShown(shown.range[s.id][0])}</small>
                <input type="range" min={0} max={100} step={1} aria-label={s.name} aria-valuetext={formatShown(stats[s.id])} value={at[s.id]} onChange={(e) => change(() => setLevels({ ...at, [s.id]: Number(e.target.value) }))} />
                <small className="muted">{formatShown(shown.range[s.id][1])}</small>
                <b>{formatShown(stats[s.id])}</b>
              </label>
            ))}
            <div title="Gear levels don't change it, only which gear it is">
              <span>Initial Block</span>
              <b>{formatShown(stats.initial_block)}</b>
            </div>
            <div title={`It costs ${shown.real.cost} coins: its items, less what its skins bring in. About ${shown.real.suggested} is the most to aim for with this class and ${shown.real.mimic}: a suggestion, not a limit. A good player gets about ${shown.real.max} coins' worth`}>
              <span>Coins</span>
              <span className="ladder-cost">
                <img src={coinIcon()} alt="" /> <b className={shown.real.cost > shown.real.suggested ? 'over' : ''}>{shown.real.cost}</b>
                <span className="muted"> / ~{shown.real.suggested}</span> {Math.round(100 * shown.real.realism)}% achievable
              </span>
            </div>
            <div title={`The realistic score: ${chanceText(data, shown.real)}`}>
              <span>Realistic</span>
              <span>
                <b className={shown.dear || low ? 'bad' : ''}>{Math.round(100 * shown.real.chance)}%</b> <span className="muted">{chanceText(data, shown.real)}</span>
              </span>
            </div>
          </div>
          {shown.dear && <div className="field-error">This can't join the ladder: {shown.dear}.</div>}
          {low && <div className="issue warning">{asked ? 'Are you sure? Hardly any run gets this build.' : 'Hardly any run gets this build. Check its items first.'}</div>}
        </>
      )}
      <p className="small muted">{copied === false ? "Couldn't copy it. Your browser doesn't allow it." : 'Admins paste the command in the Discord mod channel.'}</p>
    </Dialog>
  );
}
