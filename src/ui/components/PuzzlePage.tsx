/**
 * Placement puzzles (players' idea, 2026-12-29): a hero, a bag and a storage full of items; put them all in the bag to deal the most
 * damage to the target dummy, or to beat an opponent. Optimize plays the same bag, and its result counts as 100.
 * Today's puzzle is the same for everyone; its code goes to Discord, where the bot scores it again for the leaderboard.
 */
import { useEffect, useMemo, useState } from 'react';
import type { GameData } from '../../engine/loader';
import { dailySeed, decodePuzzle } from '../../engine/placement/code';
import { makePuzzle } from '../../engine/placement/puzzle';
import type { ArenaEntry } from '../../engine/arena/league';
import { today } from '../state/puzzles';
import { canAnimate } from '../leaving';
import { type PuzzleBoxes, usePuzzleBoxes } from '../app/useArrangement';
import { useMedia } from '../useMedia';
import { useSettings } from '../settings';
import { ArrangeButton } from './ArrangeLayer';
import { ArenaPage } from './ArenaPage';
import { BestBuilds } from './BestBuilds';
import { BuildLadder } from './BuildLadder';
import { type Arranged, PuzzlePlay } from './PuzzlePlay';
import { remember, remembered } from '../remember';

/** The puzzle a link opens: a seed, today's ("daily"), or somebody's arrangement (a code). */
function opened(data: GameData, link: string | null): { seed: string; shown?: Arranged; note?: string } {
  const now = dailySeed(today());
  if (!link || link === 'daily') return { seed: now };
  if (!/^ogp1\./i.test(link)) return { seed: link };
  const read = decodePuzzle(data, link);
  return read.ok ? { seed: read.puzzle.seed, shown: read } : { seed: now, note: 'That arrangement is from another version of the game data, so here is today\'s puzzle.' };
}

/** Which puzzles the page shows; a link picks it ("arena", "best", "ladder", a seed or a code). */
type Kind = 'placement' | 'arena' | 'best' | 'ladder';
const KIND_KEY = 'og-sim/puzzle-kind';
const KINDS: { id: Kind; name: string; title: string }[] = [
  { id: 'arena', name: 'Arena puzzle', title: 'Draft a build that beats the target and the rest of its league' },
  { id: 'placement', name: 'Random puzzle', title: 'Put the items you get in the bag as well as you can' },
  { id: 'best', name: 'Best builds', title: 'The best build of every arena league' },
  { id: 'ladder', name: 'Build ladder', title: 'Top arena builds, ranked by fighting each other round the clock' },
];
function firstKind(link: string | null): Kind {
  if (link) return link === 'best' || link === 'ladder' ? link : /^(arena|og[al]1\.)/i.test(link) ? 'arena' : 'placement';
  const k = remembered(KIND_KEY);
  return KINDS.find((x) => x.id === k)?.id ?? 'arena';
}

export function PuzzlePage({ data, say, link = null }: { data: GameData; say: (text: string, error?: boolean | 'brief') => void; link?: string | null }) {
  const [kind, setKind] = useState<Kind>(() => firstKind(link));
  /** A build opened from Best builds or the ladder, and how many were (each opens fresh). */
  const [tryOut, setTryOut] = useState<{ league: string; entry: ArenaEntry; n: number } | null>(null);
  const settings = useSettings();
  const wide = useMedia('(min-width: 1481px)');
  const isPuzzle = kind === 'placement' || kind === 'arena';
  const boxes = usePuzzleBoxes({ settings, shown: wide && isPuzzle, shop: kind === 'arena' });
  const show = (k: Kind) => {
    boxes.setArranging(false);
    setKind(k);
    remember(KIND_KEY, k);
  };
  const tryIt = (league: string, entry: ArenaEntry) => (setTryOut({ league, entry, n: (tryOut?.n ?? 0) + 1 }), show('arena'));
  const forThis = firstKind(link) === kind ? link : null;
  // The page itself first, the puzzle right after it: building the puzzle took a slow computer half a second, and the
  // click on Puzzle seemed to do nothing (Discord report, 2026-12-30).
  const [ready, setReady] = useState(() => !canAnimate());
  useEffect(() => {
    if (ready) return;
    let next = requestAnimationFrame(() => (next = requestAnimationFrame(() => setReady(true))));
    return () => cancelAnimationFrame(next);
  }, [ready]);
  return (
    <div className="main puzzle fit-page">
      <div className="puzzle-top">
        <div className="tabs puzzle-kinds" role="tablist" aria-label="Puzzles">
          {KINDS.map((k) => (
            <button key={k.id} role="tab" aria-selected={k.id === kind} className={k.id === kind ? 'active' : ''} title={k.title} onClick={() => (setTryOut(null), show(k.id))}>
              {k.name}
            </button>
          ))}
        </div>
        {wide && isPuzzle && <ArrangeButton arranging={boxes.arranging} onToggle={() => (boxes.arranging ? boxes.setArranging(false) : boxes.startArranging())} />}
      </div>
      {ready && kind === 'placement' && <PlacementPuzzle boxes={boxes} data={data} say={say} link={forThis} />}
      {ready && kind === 'arena' && <ArenaPage key={tryOut?.n ?? 0} boxes={boxes} data={data} say={say} link={tryOut ? null : forThis} tryOut={tryOut} />}
      {ready && kind === 'best' && <BestBuilds data={data} onTry={tryIt} />}
      {ready && kind === 'ladder' && <BuildLadder data={data} onTry={tryIt} />}
    </div>
  );
}

function PlacementPuzzle({ boxes, data, say, link = null }: { boxes: PuzzleBoxes; data: GameData; say: (text: string, error?: boolean | 'brief') => void; link?: string | null }) {
  const [first] = useState(() => opened(data, link));
  const [seed, setSeed] = useState(first.seed);
  useEffect(() => {
    if (first.note) say(first.note, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const puzzle = useMemo(() => makePuzzle(data, seed), [data, seed]);
  return <PuzzlePlay key={seed} boxes={boxes} data={data} puzzle={puzzle} shown={seed === first.seed ? first.shown : undefined} onSeed={setSeed} say={say} />;
}
