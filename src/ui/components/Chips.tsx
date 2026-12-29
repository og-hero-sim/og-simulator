/**
 * Small picture-first pieces for the Battle page: chips (a picture, a name, a little number), stat tiles
 * (an icon, a big number, a line under it) and status chips with the fan kit's status icons.
 */
import type { ReactNode } from 'react';
import type { GameData } from '../../engine/loader';
import { assetUrl } from '../assets';
import { SwitchSign } from './SlotTiles';

/** A picture in a fixed square (pixel art kept crisp); an empty square when there's none, so rows line up. */
export function Thumb({ src, size = 22, round = false }: { src?: string; size?: number; round?: boolean }) {
  return <span className={`thumb${round ? ' round' : ''}`} style={{ width: size, height: size }}>{src ? <img src={src} alt="" draggable={false} /> : null}</span>;
}

/** A status's icon (statuses.yaml icon:), or a dot in its polarity's colour. */
export function StatusIcon({ data, id, size = 16 }: { data: GameData; id: string; size?: number }) {
  const def = data.statuses.get(id);
  const src = def?.icon ? assetUrl(def.icon) : '';
  if (src) return <Thumb src={src} size={size} />;
  return <span className={`thumb status-dot ${def?.polarity ?? ''}`} style={{ width: size, height: size }} />;
}

/** "🔥 279 Burn": a status with its stacks. */
export function StatusChip({ data, id, stacks }: { data: GameData; id: string; stacks?: number }) {
  const def = data.statuses.get(id);
  return (
    <span className={`chip status-chip ${def?.polarity ?? ''}`} title={def?.description || def?.name || id}>
      <StatusIcon data={data} id={id} />
      {stacks !== undefined && <b>{Math.round(stacks * 10) / 10}</b>}
      <span>{def?.name ?? id}</span>
    </span>
  );
}

/** A chip that is an on / off switch. */
export interface ChipToggle {
  on: boolean;
  label: string;
  /** What it changes, for the tooltip. */
  note?: string;
  onChange: (on: boolean) => void;
}

/** A chip: picture, name, then small extra text; `color` draws its rarity edge, `dim` greys it (not active). */
export function Chip({ src, pic, name, extra, color, dim, title, round, toggle }: { src?: string; /** In place of `src`. */ pic?: ReactNode; name: ReactNode; extra?: ReactNode; color?: string; dim?: boolean; title?: string; round?: boolean; toggle?: ChipToggle }) {
  const style = color ? { borderColor: color, boxShadow: `inset 3px 0 0 ${color}` } : undefined;
  const inside = (
    <>
      {pic}
      {src !== undefined && <Thumb src={src} round={round} />}
      <span className="chip-name">{name}</span>
      {extra !== undefined && extra !== '' && <span className="chip-extra">{extra}</span>}
    </>
  );
  if (toggle)
    return (
      <button type="button" role="switch" aria-checked={toggle.on} aria-label={toggle.label} className={`chip chip-switch${toggle.on ? '' : ' off'}`} style={toggle.on ? style : undefined} title={[title, `Click to turn it ${toggle.on ? 'off' : 'on'}${toggle.note ? ` (${toggle.note})` : ''}`].filter(Boolean).join('\n')} onClick={() => toggle.onChange(!toggle.on)}>
        {inside}
        <span className="chip-power">
          <SwitchSign />
        </span>
      </button>
    );
  return (
    <span className={`chip${dim ? ' dim' : ''}`} style={style} title={title}>
      {inside}
    </span>
  );
}

/** Stars as "4★" in gold. */
export const Stars = ({ n }: { n: number }) => <span className="stars">{n}★</span>;

/** A labelled group of chips; `none` when empty. */
export function ChipGroup({ label, children, empty = 'none' }: { label: string; children: ReactNode[]; empty?: string }) {
  return (
    <div className="chip-group">
      <div className="chip-label">{label}</div>
      <div className="chips">{children.length ? children : <span className="muted small">{empty}</span>}</div>
    </div>
  );
}

/** A big number with an icon and a line under it (HP 50.6M, Win rate 26% …). */
export function StatTile({ icon, label, value, sub, tone }: { icon?: string; label: string; value: ReactNode; sub?: ReactNode; tone?: 'good' | 'bad' }) {
  return (
    <div className={`stat-tile${tone ? ` ${tone}` : ''}`}>
      <div className="stat-tile-head">
        {icon && <Thumb src={icon} size={16} />}
        <span>{label}</span>
      </div>
      <div className="stat-tile-value">{value}</div>
      {sub !== undefined && <div className="stat-tile-sub">{sub}</div>}
    </div>
  );
}
