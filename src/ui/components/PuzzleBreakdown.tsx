/**
 * What each part of a puzzle's bag did, averaged over its fights (owner, 2026-12-29: "a breakdown while testing so I know
 * what parts of the build work"): damage first, then who applied, healed, blocked or boosted something, and last the
 * items that do nothing where they are.
 */
import type { AverageWork } from '../../engine/combat/montecarlo';
import { heroSkillSources, petSkillSources, skinSkillSources } from '../../engine/combat/skillSources';
import { buildSynergyReport } from '../../engine/effects/synergy';
import type { GameData } from '../../engine/loader';
import type { Loadout, PlacedEntry } from '../../engine/loadout';
import { formatShown } from '../../engine/numbers';
import { activity } from '../../engine/optimizer/arrange';
import { assetUrl, statusIcon } from '../assets';
import { ItemIcon } from './BattleBag';
import { Thumb } from './Chips';

interface Did {
  icon: string;
  text: string;
  title: string;
}
interface WorkRow {
  id: string;
  name: string;
  itemId?: string;
  icon?: string;
  damage: number;
  /** Of all my damage, 0 to 1. */
  share: number;
  did: Did[];
  /** Nothing at all, as it's placed now. */
  idle: boolean;
  /** How many of the same item it stands for. */
  count: number;
}

const addUp = (all: (AverageWork | undefined)[]): AverageWork | undefined => {
  const [first, ...rest] = all.filter((w): w is AverageWork => !!w);
  if (!first || !rest.length) return first;
  const sum = { ...first, statuses: { ...first.statuses } };
  for (const w of rest) {
    for (const k of ['damage', 'uses', 'healing', 'block', 'moved'] as const) sum[k] += w[k];
    for (const [id, n] of Object.entries(w.statuses)) sum.statuses[id] = (sum.statuses[id] ?? 0) + n;
  }
  return sum;
};

const few = (n: number) => (n >= 10 ? String(Math.round(n)) : n.toFixed(1).replace(/\.0$/, ''));

/** One row per item in the bag and per status that dealt damage. `together`: one row for all copies of an item, added up. */
export function workRows(data: GameData, loadout: Loadout, work: Readonly<Record<string, AverageWork>>, together = false): WorkRow[] {
  const synergy = buildSynergyReport(loadout);
  const total = Object.values(work).reduce((a, w) => a + w.damage, 0) || 1;
  const groups = new Map<string, PlacedEntry[]>();
  for (const e of loadout.entries.values()) {
    const key = together ? e.def.id : e.instanceId;
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  const rows: WorkRow[] = [...groups.values()].map((all) => {
    const e = all[0]!;
    const w = addUp(all.map((x) => work[x.instanceId]));
    const did: Did[] = [];
    for (const [id, n] of Object.entries(w?.statuses ?? {}).sort((a, b) => b[1] - a[1])) {
      const st = data.statuses.get(id);
      if (st && n >= 0.05) did.push({ icon: st.icon ? assetUrl(st.icon) : '', text: few(n), title: `${st.name}: ${few(n)} stacks per fight` });
    }
    if (w && w.healing >= 1) did.push({ icon: statusIcon('Healing'), text: formatShown(w.healing), title: `Heals ${formatShown(w.healing)} per fight` });
    if (w && w.block >= 1) did.push({ icon: statusIcon('Block'), text: formatShown(w.block), title: `${formatShown(w.block)} Block per fight` });
    if (w && w.moved >= 0.05) did.push({ icon: statusIcon('RemoveBuff'), text: few(w.moved), title: `Removes ${few(w.moved)} stacks per fight` });
    const helped = new Set(all.flatMap((x) => (synergy.get(x.instanceId)?.gives ?? []).flatMap((g) => g.targets)));
    if (helped.size) did.push({ icon: statusIcon('DamageEnhance_Global'), text: `${helped.size} item${helped.size > 1 ? 's' : ''}`, title: `Its dots work on ${helped.size} item${helped.size > 1 ? 's' : ''}` });
    const damage = w?.damage ?? 0;
    // Passive effects never "go off", so an item that only has those counts by what its dots reach.
    const idle = !damage && !did.length && !w?.uses && all.every((x) => activity(loadout, x.instanceId, synergy) === 0);
    return { id: e.instanceId, name: e.def.name, itemId: e.def.id, damage, share: damage / total, did, idle, count: all.length };
  });
  // What fights without lying in the bag: the skills of the hero, the skins and the pets.
  const skills = new Map([...heroSkillSources(loadout), ...skinSkillSources(loadout), ...petSkillSources(loadout)].map((x) => [x.id, x.name]));
  for (const [key, w] of Object.entries(work)) {
    const st = key.startsWith('status:') ? data.statuses.get(key.slice(7)) : undefined;
    if (w.damage < 1 || loadout.entries.has(key)) continue;
    // Not in the bag: a status, a skill, or an item a pet brought.
    rows.push({ id: key, name: st?.name ?? skills.get(key) ?? key.replace(/^status:/, '').replace(/^./, (c) => c.toUpperCase()), icon: st?.icon ? assetUrl(st.icon) : undefined, damage: w.damage, share: w.damage / total, did: [], idle: false, count: 1 });
  }
  return rows.sort((a, b) => Number(a.idle) - Number(b.idle) || b.damage - a.damage || b.did.length - a.did.length || a.name.localeCompare(b.name));
}

/** A number short enough for a tile: 45.1M is 45M, 1.68M is 1.7M. The tile's title has it in full. */
export const tileText = (t: string) => t.replace(/ items?$/, '').replace(/^(\d+\.\d+)(?=[A-Z])/, (n) => few(Number(n)));

/** A line of the list, with the gap under it. */
const LINE = 27;
/** A line of tiles, with the gap under it. */
const TILE = 54;

/** A line of seven tiles on a short screen: when even those don't all fit, they get smaller. */
const SHORT_TILE = 45;

/** `room`: the height there is. Lines when they all fit in it, else a tile each with the picture and its number, so nothing scrolls. */
export function PuzzleBreakdown({ data, loadout, work, room, onPoint }: { room: number; data: GameData; loadout: Loadout; work: Readonly<Record<string, AverageWork>>; onPoint: (id: string | null) => void }) {
  const single = workRows(data, loadout, work);
  const tiles = single.length * LINE > room;
  // Six tiles in a line: copies of an item share one when there isn't room for one each.
  const rows = tiles && Math.ceil(single.length / 6) * TILE > room ? workRows(data, loadout, work, true) : single;
  const most = Math.max(...rows.map((r) => r.share), 1e-9);
  const icon = (r: WorkRow) => (r.itemId ? <ItemIcon data={data} itemId={r.itemId} size={24} /> : r.icon ? <Thumb src={r.icon} size={22} /> : <span className="bd-icon bd-status" />);
  const pct = (r: WorkRow) => (r.share >= 0.005 ? `${Math.round(100 * r.share)}%` : '<1%');
  const bar = (r: WorkRow) => (
    <span className="puzzle-bar best" aria-hidden="true">
      <span style={{ width: `${(100 * r.share) / most}%` }} />
    </span>
  );
  const point = (r: WorkRow) => () => onPoint(loadout.entries.has(r.id) ? r.id : null);
  if (tiles)
    return (
      <ul className={`puzzle-work tiles${Math.ceil(rows.length / 6) * TILE > room ? ' seven' : ''}${Math.ceil(rows.length / 7) * SHORT_TILE > room ? ' small' : ''}`} aria-label="What each item did" onMouseLeave={() => onPoint(null)}>
        {rows.map((r) => (
          <li key={r.id} className={r.idle ? 'idle' : ''} title={[r.count > 1 ? `${r.count}× ${r.name}, together` : r.name, r.damage ? `${formatShown(r.damage)} damage per fight` : '', ...r.did.map((d) => d.title), r.idle ? 'Does nothing here' : ''].filter(Boolean).join('\n')} onMouseEnter={point(r)}>
            {icon(r)}
            {r.count > 1 && <span className="puzzle-work-count">{r.count}</span>}
            {r.damage > 0 ? <b>{pct(r)}</b> : <span className="puzzle-work-did">{r.did[0] ? <span>{r.did[0].icon && <img src={r.did[0].icon} alt="" />}{tileText(r.did[0].text)}</span> : '-'}</span>}
            {bar(r)}
          </li>
        ))}
      </ul>
    );
  return (
    <ul className="puzzle-work" aria-label="What each item did" onMouseLeave={() => onPoint(null)}>
      {rows.map((r) => (
        <li key={r.id} className={r.idle ? 'idle' : ''} title={r.damage ? `${formatShown(r.damage)} damage per fight` : undefined} onMouseEnter={point(r)}>
          {icon(r)}
          <span className="puzzle-work-name" title={r.name}>{r.name}</span>
          <span className="puzzle-work-did">
            {r.did.slice(0, 3).map((d) => (
              <span key={d.title} title={d.title}>
                {d.icon && <img src={d.icon} alt="" />}
                {d.text}
              </span>
            ))}
            {r.idle && 'Does nothing here'}
          </span>
          {r.damage > 0 && <b>{pct(r)}</b>}
          {r.damage > 0 && bar(r)}
        </li>
      ))}
    </ul>
  );
}
