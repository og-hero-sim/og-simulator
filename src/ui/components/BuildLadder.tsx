/**
 * The build ladder (the owner, 2026-12-30: "only the results should be published to the site with a compact gallery style format
 * showing all the details of each build very briefly just like the puzzles do"): every build as a small card, best first.
 * Clicking one shows on every other card how often it wins against that build.
 */
import { type CSSProperties, memo, useEffect, useMemo, useState } from 'react';
import { type LadderFile, type ShownBuild, ladderBuilds } from '../../engine/arena/ladder';
import { type ArenaEntry, type Limits, leagueList, limitsOf, loadoutOf, sideOf } from '../../engine/arena/league';
import type { GameData } from '../../engine/loader';
import { coinIcon } from '../assets';
import { LADDER_EVERY_MS, ago, fetchLadder } from '../state/ladder';
import { BuildPics, winTone } from './ArenaPics';
import { heroPic } from './ArenaSlots';
import { rarityColor } from './BagGrid';
import { BagPreview } from './BagPreview';

type Try = (league: string, entry: ArenaEntry) => void;

export function BuildLadder({ data, onTry }: { data: GameData; onTry: Try }) {
  const [file, setFile] = useState<LadderFile | null | undefined>();
  const [failed, setFailed] = useState(false);
  const [league, setLeague] = useState<string | null>(null);
  useEffect(() => {
    let gone = false;
    const look = () => {
      if (document.hidden) return;
      fetchLadder().then(
        (f) => {
          if (gone) return;
          setFailed(false);
          // The same results again: nothing to draw.
          setFile((old) => (old && f && old.updated === f.updated ? old : f));
        },
        () => !gone && setFailed(true),
      );
    };
    look();
    const every = setInterval(look, LADDER_EVERY_MS);
    document.addEventListener('visibilitychange', look);
    return () => {
      gone = true;
      clearInterval(every);
      document.removeEventListener('visibilitychange', look);
    };
  }, []);
  const leagues = leagueList(data).filter((l) => file?.leagues.some((x) => x.league === l.id));
  const shown = leagues.find((l) => l.id === league) ?? leagues[0];
  const at = file?.leagues.find((l) => l.league === shown?.id);
  if (!file || !shown || !at)
    return (
      <section className="panel ladder" aria-label="Build ladder">
        <p className="muted">{failed ? "Couldn't load the build ladder. It tries again every minute." : file === undefined ? 'Loading the build ladder…' : 'No builds yet.'}</p>
      </section>
    );
  const news = [failed ? "couldn't look for new results" : '', at.waiting ? `${at.waiting} new build${at.waiting === 1 ? '' : 's'} still fighting` : '', at.left ? `${at.left} matchup${at.left === 1 ? '' : 's'} left` : ''].filter(Boolean);
  return (
    <section className="panel ladder" aria-label="Build ladder">
      <header>
        <div className="tabs arena-leagues" role="tablist" aria-label="League">
          {leagues.map((l) => (
            <button key={l.id} role="tab" aria-selected={l === shown} className={l === shown ? 'active' : ''} style={{ ['--rc' as string]: rarityColor(l.color) } as CSSProperties} onClick={() => setLeague(l.id)}>
              {l.name}
            </button>
          ))}
        </div>
        <span className="small muted ladder-news" title={`Every build fights every other one up to ${file.fights} times, half from each side`}>
          {[`Updated ${ago(file.updated)}`, ...news].join(' · ')}
        </span>
      </header>
      <Gallery key={shown.id} data={data} league={shown.id} at={at} onTry={onTry} />
    </section>
  );
}

function Gallery({ data, league, at, onTry }: { data: GameData; league: string; at: LadderFile['leagues'][number]; onTry: Try }) {
  const limits = useMemo(() => limitsOf(data, league)!, [data, league]);
  const builds = useMemo(() => ladderBuilds(data, at), [data, at]);
  /** The build whose matchups the other cards show, by code: its place can change under it. */
  const [picked, setPicked] = useState<string | null>(null);
  const me = builds.findIndex((b) => b.code === picked);
  if (!builds.length) return <p className="muted">The first builds are still fighting.</p>;
  return (
    <div className="ladder-cards" role="list" aria-label={`${limits.name} builds`}>
      {builds.map((b, i) => (
        <Card key={b.code} data={data} limits={limits} b={b} place={i + 1} builds={builds} won={me >= 0 && me !== i ? builds[me]!.wins[i]! : null} against={me >= 0 ? nameOf(data, builds[me]!) : ''} picked={i === me} onPick={setPicked} onTry={onTry} />
      ))}
    </div>
  );
}

const nameOf = (data: GameData, b: ShownBuild) => `${data.heroes.get(b.entry.hero)!.name}: ${b.name}`;

const Card = memo(function Card({ data, limits, b, place, builds, won, against, picked, onPick, onTry }: { data: GameData; limits: Limits; b: ShownBuild; place: number; builds: ShownBuild[]; /** % the picked build wins against this one. */ won: number | null; against: string; picked: boolean; onPick: (code: string | null) => void; onTry: Try }) {
  const loadout = useMemo(() => loadoutOf(data, sideOf(data, limits, b.entry)), [data, limits, b.entry]);
  const hero = data.heroes.get(b.entry.hero)!;
  const foes = builds.flatMap((o, i) => (o === b ? [] : [{ o, w: b.wins[i]! }]));
  const beaten = foes.filter((f) => f.w > 50).length;
  const worst = [...foes].sort((x, y) => x.w - y.w).slice(0, 3);
  return (
    <article role="listitem" className={`ladder-card${picked ? ' picked' : ''}`} aria-label={nameOf(data, b)}>
      <button className="ladder-head" aria-pressed={picked} title={picked ? 'Show the ratings only' : 'Show how often it wins against every other build'} onClick={() => onPick(picked ? null : b.code)}>
        <span className="ladder-place">{place}</span>
        <img src={heroPic(hero)} alt="" />
        <span className="ladder-name">
          <b>{hero.name}</b> <span className="muted">{limits.hero(hero.id)}★</span>
          <span className="small muted">{b.by ? `${b.name}, by ${b.by}` : b.name}</span>
        </span>
        {won !== null && (
          <span className={`ladder-won ${winTone(won / 100)}`} title={`${against} wins ${Math.round(won)}% against it`}>
            {Math.round(won)}%
          </span>
        )}
        <span className="best-average" title="Rating, up to 1000: how much it wins against its league. Beating a strong build counts more than beating a weak one, and builds that lose to the same thing share their weight">
          {b.rating ?? '-'}
          <small>rating</small>
        </span>
      </button>
      <div className="ladder-body">
        <BagPreview loadout={loadout} cell={21} />
        <div className="ladder-pics">
          <BuildPics data={data} limits={limits} entry={b.entry} />
        </div>
      </div>
      <footer>
        <span className="ladder-worst" title={`Wins more than half its fights against ${beaten} of ${foes.length} builds. Its worst matchups:`}>
          <span className="small muted">Beats {beaten}/{foes.length}, worst</span>
          {worst.map(({ o, w }) => (
            <span key={o.code} className={winTone(w / 100)} title={`Wins ${Math.round(w)}% against ${nameOf(data, o)}`}>
              <img src={heroPic(data.heroes.get(o.entry.hero)!)} alt={nameOf(data, o)} />
              {Math.round(w)}%
            </span>
          ))}
        </span>
        {b.cost !== undefined && (
          <span className="small ladder-cost" title={`These items cost ${b.cost} coins, and a bag like this can cost up to ${b.max}: ${b.achievable}% achievable`}>
            <img src={coinIcon()} alt="Coins" /> {b.cost} <span className="muted">{b.achievable}%</span>
          </span>
        )}
        <button className="small" onClick={() => onTry(limits.id, b.entry)} title="Open it in the arena puzzle, to change it and test it">
          Try it
        </button>
      </footer>
    </article>
  );
});
