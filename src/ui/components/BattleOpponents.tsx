/** The Battle page's opponent in each mode: a build, the raid boss, a chapter's monsters or the target dummy. */
import { type ReactNode, useState } from 'react';
import { chapterInfo, isBossWave } from '../../engine/chapters';
import type { GameData } from '../../engine/loader';
import type { EnemyBuild } from '../../engine/model';
import { playerEnemy } from './BattlePanel';
import { Panel } from './Panel';
import { NumInput } from './NumInput';
import { ImportCodeDialog } from './CodeDialogs';
import type { Props } from './BattleTab';
import type { Battle, Inline } from '../state/battleKinds';
import { MonsterSummary } from './MonsterSummary';

/** An opponent to fill in from nothing: no hero, gear, pets or items; my HP / ATK / Block to start from. */
const emptyBuild = (mine: EnemyBuild): EnemyBuild => ({
  profile: { ...mine.profile, active_hero: null, gear: { weapon: null, shield: null, rings: [], gloves: [] }, pets: [], equipped_skins: [], skin_quests_done: [], skin_quests_forced: [] },
  placements: [],
});

/** Arena: the opponent is a build (one of mine, a copy of mine, or a file). */
export function ArenaOpponent({ b, inline, builds, layoutAsBuild, myBuild, onChange, onImportOpponent, tools, children }: Props & { b: Battle; inline: Inline | null; tools?: ReactNode; children: ReactNode }) {
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const from = inline?.build?.source_layout && inline.name === inline.build.source_layout ? inline.build.source_layout : '';
  return (
    <Panel id="battle.opponent" title="Opponent" tools={tools}>
      <div className="row small">
        <select
          aria-label="Opponent build"
          value={inline?.build ? (from ? `b:${from}` : 'current') : ''}
          style={{ flex: 1, minWidth: 0 }}
          onChange={async (e) => {
            const v = e.target.value;
            setError(null);
            if (v === 'copy') return onChange({ ...b, enemy: playerEnemy('Copy of my build', myBuild()) });
            if (v === 'new') return onChange({ ...b, enemy: playerEnemy('New opponent', emptyBuild(myBuild())) });
            if (!v.startsWith('b:')) return;
            const name = v.slice(2);
            try {
              onChange({ ...b, enemy: playerEnemy(name, await layoutAsBuild(name)) });
            } catch (err) {
              setError(`Couldn't load "${name}": ${(err as Error).message}`);
            }
          }}
        >
          <option value="">— pick a build —</option>
          {inline?.build && !from && <option value="current">{inline.name}</option>}
          <option value="copy">A copy of my build</option>
          <option value="new">A new, empty opponent</option>
          {builds.length > 0 && (
            <optgroup label="My saved builds">
              {builds.map((n) => (
                <option key={n} value={`b:${n}`}>
                  {n}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        {onImportOpponent && (
          <button className="small" onClick={() => setImporting(true)} title="A build code someone shared">
            Import a build…
          </button>
        )}
        {importing && onImportOpponent && (
          <ImportCodeDialog
            title="Import a build code as the opponent"
            allowAccount={false}
            note="With a full profile in the code, the opponent plays with it; otherwise with your account."
            onClose={() => setImporting(false)}
            onImport={(code) => (onImportOpponent(code), setImporting(false))}
          />
        )}
      </div>
      {error && <div className="issue error small">{error}</div>}
      {!inline?.build && <div className="small muted" style={{ marginTop: 8 }}>The Arena is player against player: pick one of your builds, a copy of yours, or import a build code someone shared.</div>}
      {children}
    </Panel>
  );
}

/** Raid: the fixed boss. */
export function RaidBoss({ data, id }: { data: GameData; id: string }) {
  const boss = data.enemies.get(id);
  if (!boss) return <Panel id="battle.opponent" title="Raid boss"><div className="issue error small">The raid boss ({id}) isn't in the data.</div></Panel>;
  return (
    <Panel id="battle.opponent" title="Raid boss">
      <MonsterSummary enemy={boss} data={data} picture={boss.image} />
      {!boss.verified && (
        <div className="issue warning small" style={{ marginTop: 8 }}>
          How hard it hits comes from recorded raids, in % of your max HP per hit:{' '}
          {boss.attacks.map((a) => `${a.name} ${a.pct_max_hp}% (Powerful Attack ${a.powerful_attack?.pct_max_hp}%)`).join(', ')}.
        </div>
      )}
      <div className="small muted" style={{ marginTop: 6 }}>
        A raid lasts 15 s. When time is up you're defeated, whatever protects you (Invincible too). The result is the damage you dealt.
      </div>
    </Panel>
  );
}

/** Chapter: which chapter, its enemies (not known yet), sandbox or full playthrough, which enemy. */
export function ChapterBox({ data, b, onChange }: { data: GameData; b: Battle; onChange: (b: Battle) => void }) {
  const ch = b.chapter ?? { number: 1, play: 'sandbox' as const, fight: 1 };
  const info = chapterInfo(data, ch.number);
  const count = data.config!.chapters.count;
  const set = (patch: Partial<typeof ch>) => {
    const next = { ...ch, ...patch };
    const ni = chapterInfo(data, next.number);
    next.number = ni.number;
    next.fight = Math.min(next.fight, ni.enemies);
    // A boss chapter is a Boss Rush, another one a Stage (Gauntlet stays if picked).
    const mode = b.mode === 'gauntlet' ? 'gauntlet' : ni.bossChapter ? 'boss_rush' : 'stage';
    onChange({ ...b, chapter: next, mode });
  };
  return (
    <div className="chapter-box">
      <div className="row small">
        <span className="muted">Chapter</span>
        <button className="small" aria-label="Previous chapter" disabled={info.number <= 1} onClick={() => set({ number: info.number - 1 })}>
          −
        </button>
        <NumInput min={1} max={count} aria-label="Chapter" value={info.number} style={{ width: 64 }} onChange={(e) => set({ number: Number(e.target.value) || 1 })} />
        <button className="small" aria-label="Next chapter" disabled={info.number >= count} onClick={() => set({ number: info.number + 1 })}>
          +
        </button>
        <span className="muted">
          of {count} · {info.enemies} rounds
          {info.bossChapter ? ' (Boss Rush)' : info.lines.length > 1 ? ` in ${info.lines.length} lines` : ''}
          {info.sameAs ? ` · same enemies as chapter ${info.sameAs}, other base stats` : ''}
        </span>
      </div>
      <div className="chapter-format" aria-label="Chapter enemies">
        {info.lines.map((line, li) => (
          <div key={li} className="chapter-line" aria-label={`Line ${li + 1}`}>
            <span className="muted chapter-line-label">{info.bossChapter ? 'Bosses' : `Line ${li + 1}`}</span>
            {line.map((w) => {
              const boss = isBossWave(info, w);
              return (
                <button
                  key={w}
                  type="button"
                  className={`chip${info.known ? '' : ' unknown'}${boss ? ' boss' : ''}${ch.fight === w ? ' on' : ''}`}
                  title={`Round ${w}${boss ? ' (boss)' : ''}${info.known ? '' : ': not known yet'}`}
                  aria-pressed={ch.fight === w}
                  onClick={() => set({ fight: w })}
                >
                  {w}
                  {boss && !info.bossChapter && ' 👑'}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      {!info.known && (
        <div className="issue error small">
          Chapter {info.number}'s enemies aren't known yet{info.sameAs ? ` (nor chapter ${info.sameAs}'s)` : ''}. Pick a stand-in below to fight in the meantime.
        </div>
      )}
      <div className="row small" role="radiogroup" aria-label="Play">
        <label>
          <input type="radio" name="chapter-play" checked={ch.play !== 'playthrough'} onChange={() => set({ play: 'sandbox' })} /> Sandbox: fight one of its enemies
        </label>
        <label>
          <input type="radio" name="chapter-play" checked={ch.play === 'playthrough'} onChange={() => set({ play: 'playthrough' })} /> Full playthrough
        </label>
      </div>
      {ch.play === 'playthrough' ? (
        <div className="small muted">A full playthrough isn't built yet: it comes with a later update.</div>
      ) : (
        <label className="row small">
          <span className="muted">Enemy</span>
          <select aria-label="Chapter enemy" value={ch.fight} onChange={(e) => set({ fight: Number(e.target.value) })}>
            {Array.from({ length: info.enemies }, (_, i) => (
              <option key={i} value={i + 1}>
                Round {i + 1} of {info.enemies}
                {isBossWave(info, i + 1) ? ' (boss)' : ''}
                {info.known ? '' : ' (unknown)'}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}

/** Testing → Target dummy: never attacks and can't be beaten; the result is the damage dealt per second. */
export function TargetDummy({ data }: { data: GameData }) {
  const dummy = data.enemies.get('target_dummy');
  return (
    <Panel id="battle.opponent" title="Target dummy">
      {dummy ? <MonsterSummary enemy={dummy} data={data} /> : <div className="issue error small">The target dummy isn't in the data.</div>}
      <div className="small muted" style={{ marginTop: 6 }}>
        It never attacks and can't be beaten, so the fight always runs the whole time limit (set it below). The result is your damage and damage per second.
      </div>
    </Panel>
  );
}
