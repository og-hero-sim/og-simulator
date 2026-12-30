/**
 * The battle breakdown (Battle tab results): one tab per fighter, then an Overview (each item's damage and
 * activations), Hits & crits, and one tab per modifier (each status, Seal, Block, Healing, item stat changes …).
 * Click an item for exactly what it did: which targets, how many times, how much and for how long. Every
 * fighter, tab and item has a luck rating from its chance rolls (engine/combat/breakdown.ts).
 */
import { Fragment, useMemo, useState } from 'react';
import { type BreakdownNames, type BreakdownRow, type BreakdownTab, type Luck, type Rate, buildBreakdown, luckWord } from '../../engine/combat/breakdown';
import type { BagSnapshot, BattleResult, Side } from '../../engine/combat/types';
import type { TraceTarget } from '../../engine/combat/trace';
import type { GameData } from '../../engine/loader';
import { type BagMark, BattleBag, ItemIcon } from './BattleBag';
import { Thumb } from './Chips';
import { assetUrl, statusIcon } from '../assets';
import { imageUrl } from '../staticData';

/** Fan kit battle icons for the tabs that aren't statuses (statuses use their own icon from statuses.yaml). */
const TAB_ICONS: Record<string, string> = {
  attack: 'Critical',
  seal: 'Seal',
  block: 'Block',
  block_removed: 'RemoveBlock',
  heal: 'Healing',
  cooldown: 'Cooldown',
  activate: 'DoubleAttack',
  extra_attack: 'DoubleAttack',
  skill_charge: 'Cooldown',
  cleansed: 'RemoveDebuff',
  removed: 'RemoveBuff',
  stolen: 'RemoveBuff',
  spent: 'Debuff',
  effect_damage: 'Attack',
  reduce_hit_damage: 'DamageSuppress_Global',
  'stat:haste_pct': 'HasteEnhance',
  'stat:damage_pct': 'DamageEnhance_Attack',
  'stat:crit_chance_pct': 'Critical',
  'stat:crit_damage_pct': 'Critical',
  'stat:accuracy_pct': 'Accuracy',
  'status:picked': 'Debuff',
};

function tabIcon(key: string, data: GameData): string {
  if (key.startsWith('status:') && key !== 'status:picked') {
    const icon = data.statuses.get(key.slice(7))?.icon;
    return icon ? assetUrl(icon) : '';
  }
  const name = TAB_ICONS[key];
  return name ? statusIcon(name) : '';
}
import { formatShown } from '../../engine/numbers';

const fmt = (n: number) => formatShown(n);
const num = (n: number) => (Math.abs(n - Math.round(n)) < 0.05 ? String(Math.round(n)) : n.toFixed(1));
const secs = (n: number) => `${n.toFixed(n >= 10 ? 1 : 2).replace(/\.?0+$/, '')}s`;
const pct = (a: number, b: number) => (b > 0 ? `${((100 * a) / b).toFixed(0)}%` : '–');
/** HP too big to matter (a raid boss that can't be beaten) is shown as ∞. */
const hpText = (n: number) => (n >= 1e18 ? '∞' : fmt(n));

function LuckChip({ luck, compact }: { luck: Luck | null | undefined; compact?: boolean }) {
  if (!luck) return compact ? null : <span className="luck none" title="Nothing here was left to chance">–</span>;
  const tone = luck.score >= 70 ? 'good' : luck.score <= 30 ? 'bad' : 'mid';
  const more = luck.expected > 0 ? Math.round((100 * (luck.value - luck.expected)) / luck.expected) : 0;
  return (
    <span
      className={`luck ${tone}`}
      title={`${luckWord(luck.score)}: luckier than ${luck.score}% of battles. ${luck.rolls} rolls, ${num(luck.value)} came up against ${num(luck.expected)} on average (${more >= 0 ? '+' : ''}${more}%).`}
    >
      {luck.score}
    </span>
  );
}

function RateText({ r, what }: { r: Rate | null | undefined; what?: string }) {
  if (!r) return null;
  return (
    <span title={`${num(r.hits)} of ${r.n}${what ? ` ${what}` : ''}; ${num(r.expected)} expected`}>
      {pct(r.hits, r.n)} <span className="muted">/ {pct(r.expected, r.n)}</span>
    </span>
  );
}

const amountText = (tab: BreakdownTab, n: number) =>
  !n ? '' : tab.unit === 'stacks' ? `${num(n)} stacks` : tab.unit === 'pct' ? `${num(n)}%` : tab.unit === 'times' ? `${num(n)}×` : tab.unit === 'seconds' ? secs(n) : fmt(n);

/** What the pictures need: game data, each combat item's item id and bag, and names by combat id. */
interface Pics {
  data: GameData;
  itemIdOf: (id: string) => string | undefined;
  bagOf: (id: string) => BagSnapshot | undefined;
  nameOf: (id: string) => string;
  /** The picture of a monster's own attack or tool (data/enemies.yaml). */
  foePicOf: (id: string) => string | undefined;
  /** "Fight 2: X" for the enemy's bags in a several-fight battle. */
  bagLabel: (b: BagSnapshot) => string;
}

function SourceName({ pics, r }: { pics: Pics; r: BreakdownRow }) {
  return (
    <span className="bd-name">
      {r.source.startsWith('status:') && pics.data.statuses.get(r.source.slice(7))?.icon ? (
        <span className="bd-icon" style={{ width: 20, height: 20 }}>
          <Thumb src={assetUrl(pics.data.statuses.get(r.source.slice(7))!.icon)} size={16} />
        </span>
      ) : r.source.startsWith('status:') || r.source === 'reflect' ? (
        <span className="bd-icon bd-status" />
      ) : pics.foePicOf(r.source) ? (
        <span className="bd-icon" style={{ width: 20, height: 20 }}>
          <Thumb src={imageUrl(pics.foePicOf(r.source)!)} size={20} />
        </span>
      ) : (
        <ItemIcon data={pics.data} itemId={pics.itemIdOf(r.source)} />
      )}
      {r.name}
    </span>
  );
}

/** Marks for a bag picture from targets: by time (Seal), else by amount, else by times. */
function marksFor(tab: BreakdownTab, targets: TraceTarget[]): Map<string, BagMark> {
  const items = targets.filter((t) => t.kind === 'item');
  const value = (t: TraceTarget) => (tab.unit === 'seconds' ? t.seconds : tab.unit === 'times' || tab.unit === 'none' || !t.amount ? t.count : t.amount);
  const max = Math.max(1e-9, ...items.map(value));
  const m = new Map<string, BagMark>();
  for (const t of items) {
    const label = tab.unit === 'seconds' ? secs(t.seconds) : tab.unit === 'times' || tab.unit === 'none' || !t.amount ? `${t.count}×` : amountText(tab, t.amount);
    const title = [`${t.count} time${t.count === 1 ? '' : 's'}`, tab.unit !== 'seconds' && t.amount ? amountText(tab, t.amount) : '', t.seconds ? secs(t.seconds) : ''].filter(Boolean).join(', ');
    m.set(t.id, { strength: value(t) / max, label, title });
  }
  return m;
}

/** The bags the targets are in, marked; plus the acting item's own bag (outlined) when it's another one. */
function TargetBags({ pics, tab, targets, source, cell }: { pics: Pics; tab: BreakdownTab; targets: TraceTarget[]; source?: string; cell?: number }) {
  const marks = marksFor(tab, targets);
  const bags: BagSnapshot[] = [];
  for (const id of marks.keys()) {
    const b = pics.bagOf(id);
    if (b && !bags.includes(b)) bags.push(b);
  }
  const own = source ? pics.bagOf(source) : undefined;
  if (own && !bags.includes(own)) bags.unshift(own);
  if (!bags.length) return null;
  return (
    <div className="bb-row">
      {bags.map((b) => (
        <BattleBag
          key={`${b.side}${b.fight}`}
          bag={b}
          data={pics.data}
          names={pics.nameOf}
          marks={b === own && !marks.size ? new Map() : new Map([...marks].filter(([id]) => pics.bagOf(id) === b))}
          source={source}
          cell={cell}
          tone={b.side === (source ? pics.bagOf(source)?.side : undefined) ? 'own' : 'foe'}
          label={pics.bagLabel(b)}
        />
      ))}
    </div>
  );
}

export function BattleBreakdown({ single, names, enemyTitle, data }: { single: BattleResult; names: BreakdownNames; enemyTitle: string; data: GameData }) {
  const views = useMemo(() => ({ player: buildBreakdown(single, 'player', names), enemy: buildBreakdown(single, 'enemy', names) }), [single, names]);
  const pics = useMemo<Pics>(() => {
    const bagById = new Map<string, BagSnapshot>();
    const itemIds = new Map<string, string>();
    for (const b of single.bags ?? []) for (const it of b.items) {
      bagById.set(it.id, b);
      itemIds.set(it.id, it.itemId);
    }
    const foePics = new Map<string, string>();
    for (const f of single.fights) {
      const foe = [...data.enemies.values()].find((e) => e.name === f.enemy);
      for (const x of [...(foe?.attacks ?? []), ...(foe?.tools ?? [])]) if (x.name && x.image) foePics.set(x.name, x.image);
    }
    const several = single.fights.length > 1;
    return {
      data,
      itemIdOf: (id) => itemIds.get(id),
      bagOf: (id) => bagById.get(id),
      nameOf: (id) => single.items[id]?.name ?? id,
      foePicOf: (id) => (single.items[id]?.side === 'enemy' && !itemIds.has(id) ? foePics.get(single.items[id]!.name) : undefined),
      bagLabel: (b) => (b.side === 'player' ? 'My bag' : `${several ? `Fight ${b.fight + 1}: ` : ''}${single.fights[b.fight]?.enemy ?? 'Enemy'}'s bag`),
    };
  }, [single, data]);
  const [side, setSide] = useState<Side>('player');
  const [tabKey, setTabKey] = useState('overview');
  const [open, setOpen] = useState<string | null>(null);
  const view = views[side];
  const tab = view.tabs.find((t) => t.key === tabKey) ?? view.tabs[0]!;
  const c = side === 'player' ? single.player : single.enemy;
  const goTo = (key: string, source: string | null) => {
    setTabKey(key);
    setOpen(source);
  };

  return (
    <section className="bd" aria-label="Battle breakdown">
      <div className="tabs bd-sides" role="tablist" aria-label="Whose breakdown">
        {(['player', 'enemy'] as const).map((s) => (
          <button
            key={s}
            role="tab"
            aria-selected={side === s}
            className={`${side === s ? 'active' : ''} ${s === 'enemy' ? 'enemy-side' : ''}`}
            onClick={() => {
              setSide(s);
              setOpen(null);
              if (!views[s].tabs.some((t) => t.key === tabKey)) setTabKey('overview');
            }}
          >
            {s === 'player' ? 'Me' : enemyTitle} <LuckChip luck={views[s].luck} compact />
          </button>
        ))}
      </div>

      <div className="bd-head">
        <div>
          <b>{side === 'player' ? 'My breakdown' : `${enemyTitle}'s breakdown`}</b>{' '}
          <span className="small muted">
            HP {hpText(c.hp)} / {hpText(c.maxHp)} · block {fmt(c.block)} · dealt {fmt(c.damageDealt)} · taken {fmt(c.damageTaken)}
          </span>
        </div>
        <div className="bd-luck" aria-label="Overall luck">
          <span className="small muted">Overall luck</span> <LuckChip luck={view.luck} />{' '}
          {view.luck ? (
            <span className="small">
              {luckWord(view.luck.score)} <span className="muted">({view.luck.rolls} rolls)</span>
            </span>
          ) : (
            <span className="small muted">nothing left to chance</span>
          )}
        </div>
      </div>

      <div className="bd-tabs" role="tablist" aria-label="Breakdown tabs">
        {view.tabs.map((t) => (
          <button key={t.key} role="tab" aria-selected={t.key === tab.key} className={t.key === tab.key ? 'active' : ''} onClick={() => goTo(t.key, null)}>
            {tabIcon(t.key, data) && <Thumb src={tabIcon(t.key, data)} size={14} />}
            {t.label} <LuckChip luck={t.luck} compact />
          </button>
        ))}
      </div>

      {tab.luck && tab.kind !== 'overview' && (
        <div className="small muted bd-tabluck">
          {tab.label} luck <LuckChip luck={tab.luck} /> {luckWord(tab.luck.score)}: {num(tab.luck.value)} came up against {num(tab.luck.expected)} expected over {tab.luck.rolls} rolls.
          {tab.damage > 0 && <> Total damage: {fmt(tab.damage)}.</>}
        </div>
      )}
      {!tab.luck && tab.damage > 0 && <div className="small muted bd-tabluck">Total damage: {fmt(tab.damage)}.</div>}
      {tab.kind === 'modifier' && open === null && <TargetBags pics={pics} tab={tab} targets={mergeTargets(tab.rows.flatMap((r) => r.targets))} cell={26} />}

      <div className="x-scroll">
      <table className="stats compact bd-table" aria-label={`${side === 'player' ? 'My' : enemyTitle} ${tab.label}`}>
        <TabHead tab={tab} />
        <tbody>
          {tab.rows.map((r) => (
            <Fragment key={r.source}>
              <tr className={`bd-row ${open === r.source ? 'open' : ''}`} onClick={() => setOpen(open === r.source ? null : r.source)} aria-expanded={open === r.source}>
                <TabCells tab={tab} r={r} dealt={c.damageDealt} pics={pics} />
              </tr>
              {open === r.source && (
                <tr className="bd-drill">
                  <td colSpan={9}>
                    <Drill tab={tab} r={r} goTo={goTo} pics={pics} />
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
          {tab.rows.length === 0 && (
            <tr>
              <td colSpan={9} className="muted">
                Nothing happened.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      </div>
      <div className="small muted" style={{ marginTop: 4 }}>
        Click an item to see exactly what it did. Luck 0–100: 50 is exactly as expected, higher is luckier (rates show what came up / what was expected).
      </div>
    </section>
  );
}

function TabHead({ tab }: { tab: BreakdownTab }) {
  if (tab.kind === 'overview')
    return (
      <thead>
        <tr>
          <th>Item</th>
          <th title="Times it went off (on its cooldown, or made to activate), plus its gear skill's own activations">Activations</th>
          <th title="Times one of its effects went off">Effects</th>
          <th title="Hits / attacks">Hits</th>
          <th>Crits</th>
          <th>Damage</th>
          <th title="Share of all the damage this side dealt">%</th>
          <th title="Luck over all its chance rolls">Luck</th>
        </tr>
      </thead>
    );
  if (tab.kind === 'attack')
    return (
      <thead>
        <tr>
          <th>Item</th>
          <th title="Hits that landed / hit chance">Hit rate</th>
          <th title="Crits / crit chance">Crit rate</th>
          <th title="&quot;Attack 0 ~ N more times&quot;: extra attacks rolled / average">Extra attacks</th>
          <th>Luck</th>
        </tr>
      </thead>
    );
  return (
    <thead>
      <tr>
        <th>Item</th>
        <th title="Times its effect went off">Fired</th>
        <th title="How often its chance came up / its chance">Came up</th>
        <th>Total</th>
        {tab.unit !== 'seconds' && <th title="Time it lasted (timed stacks, durations)">Time</th>}
        <th title="Damage (status tabs: its share of the status's damage, by the stacks it applied)">Damage</th>
        <th title="How many different things it affected">Targets</th>
        <th>Luck</th>
      </tr>
    </thead>
  );
}

function TabCells({ tab, r, dealt, pics }: { tab: BreakdownTab; r: BreakdownRow; dealt: number; pics: Pics }) {
  if (tab.kind === 'overview') {
    const it = r.report;
    return (
      <>
        <td>
          <SourceName pics={pics} r={r} />
        </td>
        <td>
          {it?.activations || ''}
          {it?.skillActivations ? <span className="muted">{it.activations ? ' + ' : ''}{it.skillActivations} skill</span> : null}
        </td>
        <td>{it?.triggers || ''}</td>
        <td>{it?.attacks ? `${it.hits}/${it.hits + it.misses}` : ''}</td>
        <td>{it?.crits || ''}</td>
        <td>{r.damage ? fmt(r.damage) : ''}</td>
        <td>{r.damage ? pct(r.damage, dealt) : ''}</td>
        <td>
          <LuckChip luck={r.luck} compact />
        </td>
      </>
    );
  }
  if (tab.kind === 'attack')
    return (
      <>
        <td>
          <SourceName pics={pics} r={r} />
        </td>
        <td>
          <RateText r={r.accuracy} what="hits landed" />
        </td>
        <td>
          <RateText r={r.crit} what="crits" />
        </td>
        <td>{r.extraHits ? `${num(r.extraHits.hits)} / ${num(r.extraHits.expected)}` : ''}</td>
        <td>
          <LuckChip luck={r.luck} compact />
        </td>
      </>
    );
  const dmg = r.damage || r.damageShare || 0;
  return (
    <>
      <td>
        <SourceName pics={pics} r={r} />
      </td>
      <td>{r.source.startsWith('status:') && r.fires ? <span title={procsText(r)}>{num(r.fires)} procs</span> : r.fires || ''}</td>
      <td>
        <RateText r={r.chance ?? r.procs} what="rolls" />
      </td>
      <td>
        {tab.unit === 'seconds' ? (
          r.seconds || !r.count ? (r.seconds ? secs(r.seconds) : '') : <span className="muted" title="Every time, the target was already sealed at least as long by another seal: no time added">0s (overlap)</span>
        ) : (
          amountText(tab, r.amount)
        )}
      </td>
      {tab.unit !== 'seconds' && <td>{r.seconds ? secs(r.seconds) : ''}</td>}
      <td>{dmg ? `${r.damage ? '' : '≈ '}${fmt(dmg)}` : ''}</td>
      <td>{r.targets.length || ''}</td>
      <td>
        <LuckChip luck={r.luck} compact />
      </td>
    </>
  );
}

/** How often a status acted, and how much of that was items setting it off. */
const procsText = (r: BreakdownRow) => {
  const own = r.procs?.hits ?? 0;
  return `${num(r.fires)} times: ${num(own)} by itself, ${num(r.fires - own)} set off by items and skills`;
};

/** What one item did, in detail. */
function Drill({ tab, r, goTo, pics }: { tab: BreakdownTab; r: BreakdownRow; goTo: (tab: string, source: string) => void; pics: Pics }) {
  if (tab.kind === 'overview') {
    const where = pics.bagOf(r.source) ? <TargetBags pics={pics} tab={tab} targets={[]} source={r.source} cell={18} /> : null;
    if (!r.parts?.length) return <div className="bd-drill-row">{where}<div className="small muted">No effects went off.</div></div>;
    return (
      <div className="bd-drill-row">
      {where}
      <div className="x-scroll">
      <table className="stats compact bd-sub" aria-label={`${r.name} in detail`}>
        <thead>
          <tr>
            <th>What</th>
            <th>Fired</th>
            <th>Came up</th>
            <th>Total</th>
            <th>Targets</th>
          </tr>
        </thead>
        <tbody>
          {r.parts.map((p) => (
            <tr key={p.tab}>
              <td>
                <button className="link" onClick={() => goTo(p.tab, r.source)}>
                  {p.label}
                </button>
              </td>
              <td>{p.fires || ''}</td>
              <td>
                <RateText r={p.chance} />
              </td>
              <td>{[p.amount ? num(p.amount) : '', p.seconds ? secs(p.seconds) : '', p.damage ? `${fmt(p.damage)} dmg` : ''].filter(Boolean).join(' · ')}</td>
              <td>{p.targets || ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      </div>
    );
  }
  const summary = [
    r.chance ? `its chance came up ${num(r.chance.hits)} of ${r.chance.n} times (${pct(r.chance.hits, r.chance.n)}; ${pct(r.chance.expected, r.chance.n)} expected)` : '',
    r.source.startsWith('status:') && r.fires ? `it acted ${procsText(r)}` : '',
    r.procs ? `its own chance came up ${num(r.procs.hits)} of ${r.procs.n} times (${pct(r.procs.hits, r.procs.n)}; ${pct(r.procs.expected, r.procs.n)} expected)` : '',
    r.accuracy ? `${num(r.accuracy.hits)} of ${r.accuracy.n} hits landed` : '',
    r.crit ? `${num(r.crit.hits)} crits (${num(r.crit.expected)} expected)` : '',
    tab.unit === 'seconds' && r.seconds ? `${secs(r.seconds)} in all` : '',
  ].filter(Boolean);
  return (
    <div>
      {summary.length > 0 && (
        <div className="small" style={{ marginBottom: 4 }}>
          {r.name}: {summary.join(', ')}.
        </div>
      )}
      <TargetBags pics={pics} tab={tab} targets={r.targets} source={r.source.startsWith('status:') ? undefined : r.source} cell={26} />
      {r.targets.length > 0 ? (
        <div className="x-scroll">
        <table className="stats compact bd-sub" aria-label={`What ${r.name} affected`}>
          <thead>
            <tr>
              <th>Affected</th>
              <th>Times</th>
              {tab.unit !== 'seconds' && tab.unit !== 'none' && tab.unit !== 'times' && <th>Total</th>}
              <th>Time</th>
              <th>Damage</th>
            </tr>
          </thead>
          <tbody>
            {r.targets.map((t) => (
              <tr key={t.id}>
                <td>
                  {t.kind === 'item' && <ItemIcon data={pics.data} itemId={pics.itemIdOf(t.id)} size={18} />}
                  {t.name} <span className="muted small">{t.kind === 'fighter' ? '(fighter)' : t.kind === 'status' ? `(${t.side === 'player' ? 'mine' : "enemy's"})` : ''}</span>
                </td>
                <td>{t.count}</td>
                {tab.unit !== 'seconds' && tab.unit !== 'none' && tab.unit !== 'times' && <td>{amountText(tab, t.amount)}</td>}
                <td>{t.seconds ? secs(t.seconds) : tab.unit === 'seconds' ? <span className="muted" title="Already sealed at least as long by another seal">0s (overlap)</span> : ''}</td>
                <td>{t.damage ? fmt(t.damage) : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      ) : (
        tab.kind !== 'attack' && <div className="small muted">Nothing it affected is tracked for this kind of effect.</div>
      )}
    </div>
  );
}

/** The same targets from several rows, added up. */
function mergeTargets(list: TraceTarget[]): TraceTarget[] {
  const m = new Map<string, TraceTarget>();
  for (const t of list) {
    const cur = m.get(t.id);
    if (!cur) m.set(t.id, { ...t });
    else {
      cur.count += t.count;
      cur.amount += t.amount;
      cur.seconds += t.seconds;
      cur.damage += t.damage;
    }
  }
  return [...m.values()];
}
