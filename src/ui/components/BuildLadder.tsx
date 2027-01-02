/**
 * The build ladder (the owner, 2026-12-30: "only the results should be published to the site with a compact gallery style format
 * showing all the details of each build very briefly just like the puzzles do"): every build as a small card, best first.
 * A click on one opens everything about it (LadderBuild.tsx).
 */
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { type LadderFile, type ShownBuild, ladderBuilds } from '../../engine/arena/ladder';
import { mythicNeeds } from '../../engine/arena/account';
import { type ArenaEntry, loadoutOf, sideOf } from '../../engine/arena/league';
import { earnsText, suggestedCoins } from '../../engine/arena/realism';
import type { GameData } from '../../engine/loader';
import { formatShown } from '../../engine/numbers';
import { coinIcon, statusIcon, heroPic } from '../assets';
import { LADDER_EVERY_MS, ago, calculating, fetchLadder } from '../state/ladder';
import { loadLadderSearch, metricOf, metricText, saveLadderSearch, searchLadder, searchOn } from '../state/ladderSearch';
import { puzzleBuildCode } from '../state/puzzleCodes';
import { BuildPics, winTone } from './ArenaPics';
import { BagPreview } from './BagPreview';
import { ExportCodeDialog } from './CodeDialogs';
import { LadderBuild, matchupsOf, nameOf } from './LadderBuild';
import { LadderEntryDialog } from './LadderEntry';
import { Kinds } from './LadderKinds';
import { LadderTools } from './LadderTools';

type Try = (league: string, entry: ArenaEntry) => void;

export function BuildLadder({ data, onTry }: { data: GameData; onTry: Try }) {
  const [file, setFile] = useState<LadderFile | null | undefined>();
  const [failed, setFailed] = useState(false);
  const [saved, setSearch] = useState(loadLadderSearch);
  useEffect(() => saveLadderSearch(saved), [saved]);
  /** The build that's open, by code: its place can change under it. */
  const [picked, setPicked] = useState<string | null>(null);
  // Another search starts at the top of its list.
  const cards = useRef<HTMLDivElement>(null);
  useEffect(() => void (cards.current && (cards.current.scrollTop = 0)), [saved]);
  const [entering, setEntering] = useState(false);
  const [exporting, setExporting] = useState<ShownBuild | null>(null);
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
  const builds = useMemo(() => (file ? ladderBuilds(data, file) : []), [data, file]);
  if (!file || !file.builds.length)
    return (
      <section className="panel ladder" aria-label="Build ladder">
        <p className="muted">{failed ? "Couldn't load the build ladder. It tries again every minute." : file === undefined ? 'Loading the build ladder…' : file?.waiting ? 'The first builds are still fighting.' : 'No builds yet.'}</p>
      </section>
    );
  const busy = calculating(file);
  const search = searchOn(builds, saved);
  const found = searchLadder(data, builds, search);
  const me = builds.find((b) => b.code === picked) ?? null;
  return (
    <section className="panel ladder" aria-label="Build ladder">
      {busy && (
        <div className="issue warning ladder-busy" role="status">
          <img src={statusIcon('Cooldown')} alt="" />
          <span>
            <b>Calculating…</b> {busy}
          </span>
        </div>
      )}
      <header>
        <LadderTools data={data} search={search} onSearch={setSearch} shown={found.length} builds={builds} onEnter={() => setEntering(true)} />
        <span className="small muted ladder-news" title={`Every build fights every other one up to ${file.fights} times, half from each side`}>
          {`Updated ${ago(file.updated)}${failed ? " · couldn't look for new results" : ''}`}
        </span>
      </header>
      {found.length ? (
        <div className="ladder-cards" ref={cards} role="list" aria-label="Builds">
          {found.map((b) => (
            <Card key={b.code} data={data} b={b} builds={builds} sort={search.sort} onPick={setPicked} onTry={onTry} onExport={setExporting} />
          ))}
        </div>
      ) : (
        <p className="muted">No build fits this search.</p>
      )}
      {entering && <LadderEntryDialog data={data} onClose={() => setEntering(false)} />}
      {me && <LadderBuild data={data} b={me} builds={builds} action={me.exact ? { label: 'Try it', onClick: () => onTry(me.league, me.entry) } : { label: 'Export', onClick: () => (setPicked(null), setExporting(me)) }} onPick={setPicked} onClose={() => setPicked(null)} />}
      {exporting && <Export data={data} b={exporting} onClose={() => setExporting(null)} />}
    </section>
  );
}

/** A build with stars of its own has no league to try it in: as a regular code it fights the same in the simulator. */
function Export({ data, b, onClose }: { data: GameData; b: ShownBuild; onClose: () => void }) {
  const side = sideOf(data, b.limits, b.entry);
  return <ExportCodeDialog title={`Export ${nameOf(data, b)}`} puzzle allowAccount makeCode={(parts, withAccount) => puzzleBuildCode(nameOf(data, b), side.profile, side.layout, parts, withAccount)} onClose={onClose} />;
}

const Card = memo(function Card({ data, b, builds, sort, onPick, onTry, onExport }: { data: GameData; b: ShownBuild; builds: ShownBuild[]; /** What the list is sorted by: shown when it's nowhere else on the card. */ sort: string; onPick: (code: string) => void; onTry: Try; onExport: (b: ShownBuild) => void }) {
  const { limits, place } = b;
  const loadout = useMemo(() => loadoutOf(data, sideOf(data, limits, b.entry)), [data, limits, b.entry]);
  const mythics = Object.values(mythicNeeds(b)).reduce((x, y) => x + y, 0);
  const by = ['rating', 'cost', 'achievable', 'mythics', 'plus', 'hero'].includes(sort) ? null : metricOf(sort);
  const hero = data.heroes.get(b.entry.hero)!;
  const suggested = suggestedCoins(data, limits, b.entry);
  const foes = matchupsOf(builds, b);
  const beaten = foes.filter((f) => f.w > 50).length;
  const worst = foes.slice(0, 3);
  return (
    // Anywhere on the card but its own button; the heading is the button for the keyboard.
    <article role="listitem" className="ladder-card" aria-label={nameOf(data, b)} onClick={(e) => (e.target as Element).closest('footer button') || onPick(b.code)}>
      <button className="ladder-head" aria-haspopup="dialog" title="Everything about this build: its matchups, stats and gear">
        <span className="ladder-place">{place}</span>
        <img src={heroPic(hero)} alt="" />
        <span className="ladder-name">
          <b>{hero.name}</b> <span className="muted">{b.account.hero}★</span>{' '}
          <span className="small ladder-gearup">{[mythics ? `${mythics} Mythic` : 'No Mythic', ...(b.account.levels ? [`${formatShown(b.limits.stats!.hp)} HP`, `${formatShown(b.limits.stats!.atk)} ATK`] : [])].map((t) => t.replaceAll(' ', '\u00a0')).join(', ')}</span>
          <span className="small muted">{b.by ? `${b.name}, by ${b.by}` : b.name}</span>
        </span>
        {by && (
          <span className="ladder-by" title={by.title}>
            {metricText(by, by.of(b))}
            <small>{by.name.toLowerCase()}</small>
          </span>
        )}
        <span className="best-average" title="Elo, like in chess: a build 400 above another wins 10 fights for each one it loses. The top builds are around 2500. Builds that win and lose against the same things count as about one opponent">
          {b.rating ?? '-'}
          <small>Elo</small>
        </span>
      </button>
      <Kinds data={data} b={b} />
      <div className="ladder-body">
        <BagPreview loadout={loadout} cell={21} />
        <div className="ladder-pics">
          <BuildPics data={data} limits={limits} entry={b.entry} levels />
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
          <span className="small ladder-cost" title={`It costs ${b.cost} coins: its items, less what its skins bring in. About ${suggested} is the most to aim for with this class and ${earnsText(data, limits, b.entry)}: a suggestion, not a limit. A good player gets about ${b.max} coins' worth of this build: ${b.achievable}% achievable`}>
            <img src={coinIcon()} alt="Coins" /> <b className={b.cost > suggested ? 'over' : ''}>{b.cost}</b>
            <span className="muted"> / ~{suggested}</span> {b.achievable}%
          </span>
        )}
        {b.exact ? (
          <button className="small" onClick={() => onTry(b.league, b.entry)} title="Open it in the arena puzzle, to change it and test it">
            Try it
          </button>
        ) : (
          <button className="small" onClick={() => onExport(b)} title="A build code with these stars and gear, to import on the Build page">
            Export
          </button>
        )}
      </footer>
    </article>
  );
});
