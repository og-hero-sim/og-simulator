/** The form for a custom enemy: its stats, attacks, statuses and build. */
import { useState } from 'react';
import { IMMUNITIES, ABBREV_RE } from '../../engine/model';
import { enemyKind } from '../../engine/combat/setup';
import type { Inline } from '../state/battleKinds';
import { Dialog } from './Dialog';
import { NumInput } from './NumInput';

interface BuildTools {
  layouts: string[];
  heroName: (id: string | null) => string;
  gearName: (id: string) => string;
  /** Give the enemy a build, starting from my current one. */
  start: () => void;
  /** Give the enemy a build from a saved layout. */
  load: (name: string) => void;
  /** Edit it in the Build / Profile tabs. */
  edit: () => void;
}

export function EnemyEditor({
  enemy,
  statuses,
  combatStats,
  onChange,
  bossFixed = false,
  buildTools,
  kindInfo,
}: {
  enemy: Inline;
  statuses: string[];
  combatStats: string[];
  onChange: (p: Partial<Inline>) => void;
  bossFixed?: boolean;
  buildTools?: BuildTools;
  /** Whether the build has player items, whether the mode is always PvP (Arena), and the kind it gets when not set. */
  kindInfo?: { playerItems: boolean; modePvp: boolean; mode: string; auto: 'monster' | 'player' };
}) {
  const num = (v: string | number) => (typeof v === 'number' ? String(v) : v);
  const abbrev = (label: string, value: string | number, key: 'hp' | 'atk' | 'block') => (
    <>
      <label>{label}</label>
      <input
        aria-label={`Enemy ${label}`}
        defaultValue={num(value)}
        onChange={(e) => ABBREV_RE.test(e.target.value.trim()) && onChange({ [key]: e.target.value.trim().toUpperCase() } as Partial<Inline>)}
        placeholder="e.g. 50M"
      />
    </>
  );
  const attacks = enemy.attacks;
  const build = enemy.build;
  const g = build?.profile.gear;
  // A player is never a boss, and monster-only settings never apply to one (user, 2026-10-18).
  const isPlayer = !!kindInfo?.modePvp || (kindInfo?.auto ?? enemyKind(enemy)) === 'player';
  const [ask, setAsk] = useState<'copy' | 'simple' | null>(null);
  return (
    <div className="hero-card" style={{ marginTop: 8 }}>
      {ask === 'copy' && buildTools && (
        <Dialog title={`Copy your build to ${enemy.name}?`} onCancel={() => setAsk(null)} actions={[{ label: 'Copy my build', kind: 'primary', onClick: () => (buildTools.start(), setAsk(null)) }]}>
          <p>{enemy.name}'s build (bag, hero, gear, pets, blessings) is replaced by a copy of yours.</p>
        </Dialog>
      )}
      {ask === 'simple' && (
        <Dialog title="Switch to simple stats?" onCancel={() => setAsk(null)} actions={[{ label: 'Remove the build', kind: 'danger', onClick: () => (onChange({ build: undefined }), setAsk(null)) }]}>
          <p>{enemy.name}'s build (bag, hero, gear, pets, blessings) is removed; it fights with the HP, ATK and attacks typed in here.</p>
        </Dialog>
      )}
      {buildTools && (
        <div className="row small" role="radiogroup" aria-label="Enemy type" style={{ marginBottom: 6 }}>
          <label>
            <input type="radio" name="enemy-kind" checked={!build} onChange={() => build && setAsk('simple')} /> Simple stats
          </label>
          <label>
            <input type="radio" name="enemy-kind" checked={!!build} onChange={() => !build && buildTools.start()} /> Full build (bag, hero, gear, pets, blessings, auras)
          </label>
        </div>
      )}
      {build && buildTools && (
        <div className="small" style={{ marginBottom: 8 }}>
          <div>
            Hero: <b>{buildTools.heroName(build.profile.active_hero)}</b> · HP {String(build.profile.basic_stats.hp)} · ATK {String(build.profile.basic_stats.atk)} · Block{' '}
            {String(build.profile.basic_stats.initial_block)} · {build.placements.length} items in the bag · {build.profile.pets.filter((p) => p.active).length} pets
          </div>
          <div className="muted">
            Gear: {[g?.weapon, g?.shield, ...(g?.rings ?? []), ...(g?.gloves ?? [])].filter((x): x is NonNullable<typeof x> => !!x).map((x) => `${buildTools.gearName(x.id)} (${x.rarity})`).join(', ') || 'none'}
          </div>
          <div className="row" style={{ marginTop: 4 }}>
            <button className="primary" onClick={buildTools.edit}>
              Edit enemy build
            </button>
            <button onClick={() => setAsk('copy')} title="Replace the enemy's build with a copy of mine">
              Copy my build
            </button>
            <select aria-label="Load one of my builds as the enemy" value="" onChange={(e) => e.target.value && buildTools.load(e.target.value)}>
              <option value="">Load one of my builds…</option>
              {buildTools.layouts.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </div>
          <div className="muted">HP, ATK, Block and attacks come from the build.{!isPlayer && ' The resistances, immunities and starting statuses below still apply.'}</div>
        </div>
      )}
      <div className="form-grid" style={{ gridTemplateColumns: '110px 1fr' }}>
        <label>Name</label>
        <input aria-label="Enemy name" value={enemy.name} onChange={(e) => onChange({ name: e.target.value })} />
        <label>Enemy is</label>
        <select
          aria-label="Enemy is"
          title="Player = PvP: both sides' base HP and Block ×20, both berserk, Final DMG in PvP applies"
          value={kindInfo?.modePvp ? 'player' : (kindInfo?.auto ?? enemyKind(enemy))}
          onChange={(e) => onChange({ kind: e.target.value as 'monster' | 'player' })}
        >
          <option value="monster">a monster</option>
          <option value="player">a player (PvP: HP and Block ×20 for both)</option>
        </select>
        {kindInfo?.modePvp && enemy.kind === 'monster' && (
          <div className="issue warning small" style={{ gridColumn: '1 / -1' }}>
            {kindInfo.mode} is always PvP: this enemy fights as a player (HP and Block ×20 for both) even though it's set to a monster.{' '}
            <button onClick={() => onChange({ kind: undefined })}>Clear</button>
          </div>
        )}
        {!kindInfo?.modePvp && kindInfo?.playerItems && enemy.kind === 'monster' && (
          <div className="issue warning small" style={{ gridColumn: '1 / -1' }}>
            This enemy has player items but is set to a monster, so there's no PvP ×20 HP and Block.{' '}
            <button onClick={() => onChange({ kind: undefined })}>Make it a player</button>
          </div>
        )}
        {!build && abbrev('HP', enemy.hp, 'hp')}
        {!build && abbrev('ATK', enemy.atk, 'atk')}
        {!build && abbrev('Block', enemy.block, 'block')}
        {!isPlayer && (
          <>
            <label>DMG reduction %</label>
            <NumInput aria-label="Enemy damage reduction" value={enemy.damage_reduction} onChange={(e) => onChange({ damage_reduction: Number(e.target.value) || 0 })} />
          </>
        )}
        {!bossFixed && !isPlayer && (
          <>
            <label>Boss</label>
            <input type="checkbox" checked={enemy.boss} onChange={(e) => onChange({ boss: e.target.checked })} style={{ justifySelf: 'start' }} />
          </>
        )}
        <label>Berserk</label>
        <input
          type="checkbox"
          aria-label="Enemy berserks"
          title="Goes berserk from 10 s (off = Short Time Limit)"
          checked={enemy.berserk !== false && !enemy.traits.includes('short_time_limit')}
          onChange={(e) => onChange({ berserk: e.target.checked, traits: enemy.traits.filter((t) => t !== 'short_time_limit') })}
          style={{ justifySelf: 'start' }}
        />
      </div>
      {!build && <h3>Attacks</h3>}
      {!build && attacks.map((a, i) => {
        const setA = (patch: Partial<(typeof attacks)[number]>) => onChange({ attacks: attacks.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
        const onHit = a.on_hit ?? [];
        const setHit = (k: number, patch: Partial<(typeof onHit)[number]>) => setA({ on_hit: onHit.map((x, j) => (j === k ? { ...x, ...patch } : x)) });
        return (
          <div key={i} className="attack-card small">
            <div className="attack-line">
              <label>
                DMG <input aria-label="Attack damage" defaultValue={num(a.damage)} style={{ width: 70 }} onChange={(e) => ABBREV_RE.test(e.target.value.trim()) && setA({ damage: e.target.value.trim().toUpperCase() })} />
              </label>
              <label>
                every <NumInput step="0.1" aria-label="Attack cooldown" value={a.cooldown} style={{ width: 56 }} onChange={(e) => setA({ cooldown: Math.max(0.1, Number(e.target.value) || 0.1) })} /> s
              </label>
              <label>
                acc <NumInput aria-label="Attack accuracy" value={a.accuracy} style={{ width: 56 }} onChange={(e) => setA({ accuracy: Number(e.target.value) || 0 })} /> %
              </label>
              <label>
                × <NumInput min={1} aria-label="Attack hits" value={a.hits} style={{ width: 44 }} onChange={(e) => setA({ hits: Math.max(1, Number(e.target.value) || 1) })} /> hits
              </label>
              <label>
                crit <NumInput aria-label="Attack crit" value={a.crit_chance} style={{ width: 50 }} onChange={(e) => setA({ crit_chance: Number(e.target.value) || 0 })} /> %
              </label>
              <button className="small" aria-label="Remove attack" onClick={() => onChange({ attacks: attacks.filter((_, j) => j !== i) })}>
                ✕
              </button>
            </div>
            <div className="attack-line">
              <span className="muted">On hit:</span>
              {onHit.map((st, k) => (
                <span key={k} className="on-hit">
                  <select aria-label="On-hit who" value={st.self ? 'self' : 'foe'} onChange={(e) => setHit(k, { self: e.target.value === 'self' ? true : undefined })}>
                    <option value="foe">inflict on me</option>
                    <option value="self">it gains</option>
                  </select>
                  <NumInput min={1} aria-label="On-hit stacks" value={st.stacks} style={{ width: 52 }} onChange={(e) => setHit(k, { stacks: Math.max(1, Number(e.target.value) || 1) })} />
                  <select aria-label="On-hit status" value={st.status} onChange={(e) => setHit(k, { status: e.target.value })}>
                    {statuses.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                  for
                  <NumInput
                    min={0}
                    step="0.5"
                    aria-label="On-hit duration"
                    placeholder="—"
                    title="Seconds it lasts (empty: as long as the status lasts by itself)"
                    value={st.duration_s ?? ''}
                    style={{ width: 52 }}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setHit(k, { duration_s: e.target.value === '' || !(v > 0) ? undefined : v });
                    }}
                  />
                  s
                  <button className="small" aria-label="Remove on-hit status" onClick={() => setA({ on_hit: onHit.filter((_, j) => j !== k) })}>
                    ✕
                  </button>
                </span>
              ))}
              <button className="small" onClick={() => setA({ on_hit: [...onHit, { status: statuses.includes('burn') ? 'burn' : (statuses[0] ?? 'burn'), stacks: 1 }] })}>
                + status
              </button>
            </div>
          </div>
        );
      })}
      {!build && <button onClick={() => onChange({ attacks: [...attacks, { damage: '100K', cooldown: 2, accuracy: 85, hits: 1, crit_chance: 0, on_hit: [] }] })}>Add attack</button>}
      {!isPlayer && (
        <>
      <h3>Starting statuses</h3>
      {enemy.starting_statuses.map((s, i) => (
        <div key={i} className="row small" style={{ marginBottom: 4 }}>
          <select value={s.status} aria-label="Status" onChange={(e) => onChange({ starting_statuses: enemy.starting_statuses.map((x, j) => (j === i ? { ...x, status: e.target.value } : x)) })}>
            {statuses.map((st) => (
              <option key={st}>{st}</option>
            ))}
          </select>
          <NumInput min={1} aria-label="Stacks" value={s.stacks} style={{ width: 60 }} onChange={(e) => onChange({ starting_statuses: enemy.starting_statuses.map((x, j) => (j === i ? { ...x, stacks: Math.max(1, Number(e.target.value) || 1) } : x)) })} />
          <button aria-label="Remove status" onClick={() => onChange({ starting_statuses: enemy.starting_statuses.filter((_, j) => j !== i) })}>
            ✕
          </button>
        </div>
      ))}
      <button onClick={() => onChange({ starting_statuses: [...enemy.starting_statuses, { status: statuses[0] ?? 'dodge', stacks: 10 }] })}>Add status</button>
      <h3>Resistances, reductions and vulnerabilities (%)</h3>
      {(['resistances', 'vulnerabilities'] as const).flatMap((field) =>
        Object.entries(enemy[field]).map(([k, v]) => (
          <div key={`${field}${k}`} className="row small" style={{ marginBottom: 4 }}>
            <span style={{ minWidth: 180 }}>{k}</span>
            <NumInput
              aria-label={k}
              value={v}
              style={{ width: 70 }}
              onChange={(e) => onChange({ [field]: { ...enemy[field], [k]: Number(e.target.value) || 0 } } as Partial<Inline>)}
            />
            <button
              aria-label={`Remove ${k}`}
              onClick={() => {
                const next = { ...enemy[field] };
                delete next[k];
                onChange({ [field]: next } as Partial<Inline>);
              }}
            >
              ✕
            </button>
          </div>
        )),
      )}
      <select
        aria-label="Add combat stat"
        value=""
        onChange={(e) => {
          const k = e.target.value;
          if (!k) return;
          const field = /vulnerability/.test(k) ? 'vulnerabilities' : 'resistances';
          onChange({ [field]: { ...enemy[field], [k]: 20 } } as Partial<Inline>);
        }}
      >
        <option value="">Add…</option>
        {combatStats
          .filter((s) => s !== 'dmg_reduction' && !(s in enemy.resistances) && !(s in enemy.vulnerabilities))
          .map((s) => (
            <option key={s}>{s}</option>
          ))}
      </select>
      <h3>Immunities</h3>
      <div className="row small">
        {IMMUNITIES.map((im) => (
          <label key={im}>
            <input
              type="checkbox"
              checked={enemy.immunities.includes(im)}
              onChange={(e) => onChange({ immunities: e.target.checked ? [...enemy.immunities, im] : enemy.immunities.filter((x) => x !== im) })}
            />{' '}
            {im}
          </label>
        ))}
      </div>
        </>
      )}
    </div>
  );
}
