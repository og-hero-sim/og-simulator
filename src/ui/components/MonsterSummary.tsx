/** A monster's stats, attacks and traits, as pictures. */
import { type ReactNode, useState } from 'react';
import type { GameData } from '../../engine/loader';
import { parseAbbrev } from '../../engine/numbers';
import { imageUrl } from '../staticData';
import { Chip, ChipGroup, StatTile, StatusChip, Thumb } from './Chips';
import { assetUrl, statusIcon } from '../assets';

type MonsterLike = {
  name: string;
  hp: string | number;
  atk: string | number;
  block: string | number;
  attacks: {
    name?: string;
    damage: string | number;
    pct_max_hp?: number;
    /** Missing: only something else sets it off. */
    cooldown?: number;
    /** Seconds until an attack lands (an assumption). */
    cast_s?: number;
    hits: number;
    on_hit?: { status: string; stacks: number; self?: boolean }[];
    powerful_attack?: { hits: number; damage: string | number; pct_max_hp?: number };
    image?: string;
  }[];
  /** The other items in its bag. */
  tools?: { name: string; effects: { text?: string }[]; image?: string }[];
  traits: string[];
  boss: boolean;
};

/** An attack's chip: a button when it can be selected (`open` given). */
function AttackChip({ open, onToggle, title, children }: { open?: boolean; onToggle: () => void; title?: string; children: ReactNode }) {
  if (open === undefined) return <span className="chip attack-chip" title={title}>{children}</span>;
  return (
    <button type="button" className={`chip attack-chip${open ? ' on' : ''}`} title={open ? undefined : title} aria-expanded={open} onClick={onToggle}>
      {children}
    </button>
  );
}

/** `picture`: the monster's own picture, when nothing beside it shows it already. */
export function MonsterSummary({ enemy, data, picture }: { enemy: MonsterLike; data?: GameData; picture?: string }) {
  // A weapon with a picture (the raid boss's) can be selected: its details open under the attacks (never over the bag).
  const [open, setOpen] = useState<number | null>(null);
  const picked = open === null ? undefined : enemy.attacks[open];
  const dmg = (a: { damage: string | number; pct_max_hp?: number }) =>
    [a.pct_max_hp ? `${a.pct_max_hp}% of your max HP` : '', a.damage && String(a.damage) !== '0' ? String(a.damage) : ''].filter(Boolean).join(' + ') || '0';
  const attackTitle = (a: MonsterLike['attacks'][number]) =>
    [
      a.cooldown !== undefined && `${dmg(a)} per hit, every ${a.cooldown}s`,
      a.powerful_attack && `Powerful Attack: ${a.powerful_attack.hits} hits of ${dmg(a.powerful_attack)}`,
    ]
      .filter(Boolean)
      .join('\n');
  // The same tool twice is one chip with a count.
  const tools = new Map<string, { image?: string; texts: string[]; count: number }>();
  for (const t of enemy.tools ?? []) {
    const known = tools.get(t.name) ?? { image: t.image, texts: [], count: 0 };
    known.count++;
    known.texts.push(...t.effects.flatMap((e) => e.text ?? []));
    tools.set(t.name, known);
  }
  return (
    <div className="side-summary-cards" style={{ marginTop: 8 }}>
      <div className="side-heroes">
        <div className="hero-mini">
          <Thumb src={picture ? imageUrl(picture) : statusIcon('Attack')} size={40} />
          <div>
            <div>
              <b>{enemy.name}</b> {enemy.boss && <span className="badge bad">boss</span>}
            </div>
            <div className="small muted">Monster</div>
          </div>
        </div>
        <div className="stat-tiles small-tiles">
          <StatTile icon={statusIcon('HP')} label="HP" value={parseAbbrev(enemy.hp) >= 1e18 ? '∞' : String(enemy.hp)} sub={parseAbbrev(enemy.hp) >= 1e18 ? "can't be beaten" : undefined} />
          <StatTile icon={statusIcon('Attack')} label="ATK" value={String(enemy.atk)} />
          <StatTile icon={statusIcon('Block')} label="Block" value={String(enemy.block)} />
        </div>
      </div>
      <ChipGroup label="Attacks">
        {enemy.attacks.map((a, i) => (
          <AttackChip key={i} open={a.image ? open === i : undefined} onToggle={() => setOpen(open === i ? null : i)} title={a.image && attackTitle(a)}>
            <Thumb src={a.image ? imageUrl(a.image) : statusIcon('Attack')} size={a.image ? 22 : 16} />
            <b>{a.image ? a.name : dmg(a)}</b>
            <span className="chip-extra">
              {[a.cooldown !== undefined && `${a.image ? '' : 'every '}${a.cooldown}s${a.hits > 1 ? ` ×${a.hits}` : ''}`, a.powerful_attack && `Powerful ×${a.powerful_attack.hits}`].filter(Boolean).join(', ')}
            </span>
            {data &&
              (a.on_hit ?? []).map((h, k) => (
                <span key={k} className="chip-extra" title={`On hit: ${h.self ? 'gains' : 'inflicts'} ${h.stacks} ${h.status}`}>
                  {h.self ? '+' : '→'} <StatusChip data={data} id={h.status} stacks={h.stacks} />
                </span>
              ))}
            {!data && a.on_hit?.length ? <span className="chip-extra">on hit {a.on_hit.map((h) => `${h.self ? 'gains' : 'inflicts'} ${h.stacks} ${h.status}`).join(', ')}</span> : null}
          </AttackChip>
        ))}
      </ChipGroup>
      {picked && (
        <dl className="attack-facts" aria-label={`${picked.name} details`}>
          {picked.cast_s !== undefined && (
            <>
              <dt>Cast time</dt>
              <dd>
                <b>{picked.cast_s}s</b> <span className="badge" title="The game doesn't show it. Worked out from fight recordings.">assumption</span>
              </dd>
            </>
          )}
          {picked.cooldown !== undefined && (
            <>
              <dt>Cooldown</dt>
              <dd>{picked.cooldown}s</dd>
            </>
          )}
          <dt>DMG</dt>
          <dd>{dmg(picked)}</dd>
          {picked.powerful_attack && (
            <>
              <dt>Powerful Attack</dt>
              <dd>
                {picked.powerful_attack.hits} hits of {dmg(picked.powerful_attack)}
              </dd>
            </>
          )}
        </dl>
      )}
      {tools.size > 0 && (
        <ChipGroup label="Tools">
          {[...tools].map(([name, t]) => (
            <Chip key={name} src={t.image ? imageUrl(t.image) : undefined} name={name} extra={t.count > 1 ? `×${t.count}` : undefined} title={t.texts.join('\n')} />
          ))}
        </ChipGroup>
      )}
      {enemy.traits.length > 0 && (
        <ChipGroup label="Traits">
          {enemy.traits.map((t) => {
            const d = data?.enemy_traits.get(t);
            return <Chip key={t} src={d?.icon ? assetUrl(d.icon) : undefined} name={d?.name ?? t.replace(/_/g, ' ')} title={d?.descriptions.join('\n')} />;
          })}
        </ChipGroup>
      )}
    </div>
  );
}
