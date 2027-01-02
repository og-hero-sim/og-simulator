/**
 * Arena puzzles (owner and players, 2026-12-29): a league gives everyone the same account, and you draft any build that
 * beats the day's target without losing to the league's other builds. Half the score is the win rate against the target,
 * half the average win rate against the others. The code goes to Discord, where the bot scores it again.
 */
import { useEffect, useMemo, useState } from 'react';
import type { ArenaDraws } from '../../engine/arena/draw';
import { decodeArena, decodeLeagueBuild } from '../../engine/arena/code';
import { type ArenaEntry, RANDOM, arenaRules, leagueList } from '../../engine/arena/league';
import { arenaDailySeed, arenaPuzzle, arenaSeedParts } from '../../engine/arena/puzzle';
import type { GameData } from '../../engine/loader';
import { drawsFor } from '../state/ladder';
import { today } from '../state/puzzles';
import type { PuzzleBoxes } from '../app/useArrangement';
import { Panel } from './Panel';
import { type Say, LeagueTabs, practiceSeed, ArenaPlay } from './ArenaPlay';

/** The seed a link leads to, before anything is known about its puzzle; null: today's of the first league. */
function seedIn(link: string | null): string | null {
  if (!link) return null;
  const [head, at] = link.trim().toLowerCase().split('.');
  if (head === 'ogl1') return at && arenaSeedParts(arenaDailySeed(at, today())) ? arenaDailySeed(at, today()) : null;
  const seed = head === 'oga1' ? at : head;
  return seed && arenaSeedParts(seed) ? seed : null;
}

/** The arena puzzle a link opens: a seed, or somebody's build (a code); else today's of the first league. */
function arenaOpened(data: GameData, link: string | null, draws?: ArenaDraws): { seed: string; shown?: ArenaEntry; note?: string } {
  const first = leagueList(data)[0]?.id ?? 'master';
  const now = arenaDailySeed(first, today());
  if (!link) return { seed: now };
  if (/^ogl1\./i.test(link)) {
    const b = decodeLeagueBuild(data, link);
    return b ? { seed: arenaDailySeed(b.league, today()), shown: b.entry } : { seed: now, note: "That build doesn't fit the game data any more, so here is today's puzzle." };
  }
  if (!/^oga1\./i.test(link)) return arenaSeedParts(link) ? { seed: link } : { seed: now };
  const read = decodeArena(data, link, draws);
  return read.ok ? { seed: read.puzzle.seed, shown: read.entry } : { seed: now, note: "That build is from another version of the game data, so here is today's puzzle." };
}

/** The day whose draw a puzzle needs before it can be shown: guessing would give a score Discord doesn't agree with. */
function drawDay(data: GameData, seed: string): string | null {
  const at = arenaSeedParts(seed);
  return at?.day && at.league !== RANDOM && at.day >= arenaRules(data).draw.from && at.day <= today() ? at.day : null;
}

/** The draws out of the ladder's file, once they're there for this day. What a day got stays while the page is open. */
function useDraws(day: string | null): { draws: ArenaDraws | undefined; failed: boolean; again: () => void } {
  const [got, setGot] = useState<{ day: string; draws: ArenaDraws } | null>(null);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!day || got?.day === day) return;
    let gone = false;
    setFailed(false);
    drawsFor(day).then((draws) => !gone && setGot({ day, draws }), () => !gone && setFailed(true));
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, tries]);
  return { draws: got && got.day === day ? got.draws : undefined, failed, again: () => setTries((n) => n + 1) };
}

/** `tryOut`: a build from the Best builds page, to change and test in its league. */
export function ArenaPage({ boxes, data, say, link = null, tryOut = null }: { boxes: PuzzleBoxes; data: GameData; say: Say; link?: string | null; tryOut?: { league: string; entry: ArenaEntry } | null }) {
  /** `opening`: what the page was opened with isn't in yet. */
  const [{ seed, opening, shown }, setAt] = useState<{ seed: string; opening: boolean; shown?: ArenaEntry }>(() =>
    tryOut ? { seed: arenaDailySeed(tryOut.league, today()), opening: false, shown: tryOut.entry } : { seed: seedIn(link) ?? arenaOpened(data, null).seed, opening: true });
  const day = drawDay(data, seed);
  const { draws, failed, again } = useDraws(day);
  const waiting = !!day && !draws;
  const opened = useMemo(() => (opening && !waiting ? arenaOpened(data, link, draws) : null), [data, link, draws, opening, waiting]);
  useEffect(() => {
    if (!opened) return;
    if (opened.note) say(opened.note, true);
    setAt({ seed: opened.seed, opening: false, shown: opened.shown });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);
  const puzzle = useMemo(() => (waiting ? null : arenaPuzzle(data, seed, draws)), [data, seed, draws, waiting]);
  const go = (to: string) => setAt({ seed: to, opening: false });
  const league = arenaSeedParts(seed)?.league ?? '';
  // What the page was opened with is put in before anything is drawn over it.
  if (opened && (opened.shown || opened.seed !== seed)) return null;
  if (!puzzle)
    return (
      <Panel title="Arena puzzle">
        <LeagueTabs data={data} league={league} onPick={(l) => go(arenaDailySeed(l, today()))} />
        {!waiting ? (
          <p className="small muted">There's no puzzle here yet.</p>
        ) : !failed ? (
          <p className="small muted">Loading the day's opponents…</p>
        ) : (
          <>
            <p className="small muted">Couldn't load the day's opponents.</p>
            <div className="row">
              <button onClick={again}>Try again</button>
              <button onClick={() => go(practiceSeed(league))}>Practice</button>
            </div>
          </>
        )}
      </Panel>
    );
  return <ArenaPlay key={seed} boxes={boxes} data={data} puzzle={puzzle} shown={shown} onSeed={go} say={say} />;
}
