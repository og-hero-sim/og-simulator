/**
 * Fights puzzles' layouts and writes down what they scored: one line of JSON per layout. Run by train.ts, one per CPU
 * core. With the goal "entries" it does the puzzles of the approved player entries (entries.txt) instead.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { decodePuzzle } from '../../src/engine/placement/code';
import type { ScoredLayout } from '../../src/engine/placement/learn';
import { type Puzzle, makePuzzle, scatter } from '../../src/engine/placement/puzzle';
import { optimizePuzzle, puzzleResult } from '../../src/engine/placement/score';
import { connections } from '../../src/engine/placement/table';
import { Rng } from '../../src/engine/rng';

/** An approved entry counts as much as this many random layouts. */
const ENTRY_WEIGHT = 4;

const [goal, tag, from, to, layouts, fights] = process.argv.slice(2);
const { data } = loadGameDataFromDir(join(import.meta.dirname, '..', '..', 'data'));
type Placements = Puzzle['layout']['placements'];

function row(p: string | number, puzzle: Puzzle, placements: Placements, y: number, weight?: number): ScoredLayout {
  const c: Record<string, number> = {};
  for (const x of connections(buildLoadout(data, puzzle.profile, { ...puzzle.layout, placements }))) c[`${x.from}>${x.to}`] = (c[`${x.from}>${x.to}`] ?? 0) + 1;
  return { p, y, c, weight };
}
/** Damage is compared in %, so its logarithm is learned; match scores as shares. */
const asLabel = (p: Puzzle, result: number) => (p.goal === 'win' ? result / 100 : Math.log(Math.max(1, result)));
const write = (r: ScoredLayout) => console.log(JSON.stringify(r));

/** The bag as dealt, and random other layouts of it. */
function* randomLayouts(puzzle: Puzzle): Generator<Placements> {
  const rng = new Rng(`${puzzle.seed}|layouts`);
  yield puzzle.layout.placements;
  for (let l = 1; l < Number(layouts); l++) {
    const placements = scatter(data, puzzle.profile, puzzle.layout, puzzle.layout.placements, rng);
    if (placements) yield placements;
  }
}

if (goal === 'entries') {
  const bySeed = new Map<string, { puzzle: Puzzle; entries: Placements[] }>();
  for (const code of readFileSync(join(import.meta.dirname, 'entries.txt'), 'utf8').split('\n').filter((l) => l.trim() && !l.startsWith('#'))) {
    const read = decodePuzzle(data, code);
    if (!read.ok) {
      console.error(`Left out (${read.why}): ${code}`);
      continue;
    }
    const at = bySeed.get(read.puzzle.seed) ?? { puzzle: read.puzzle, entries: [] };
    at.entries.push(read.placements);
    bySeed.set(read.puzzle.seed, at);
  }
  for (const [seed, { puzzle, entries }] of bySeed) {
    const score = (pl: Placements) => asLabel(puzzle, puzzleResult(data, puzzle, pl, { fights: Number(fights) }));
    const g = optimizePuzzle(data, puzzle);
    let r = g.next();
    while (!r.done) r = g.next();
    const others = [...randomLayouts(puzzle), r.value.best.placements].map((pl) => ({ pl, y: score(pl) }));
    for (const o of others) write({ ...row(seed, puzzle, o.pl, o.y), goal: puzzle.goal } as ScoredLayout);
    // Officials say it's good, so it's never below the best other layout, whatever the simulator makes of it.
    const best = Math.max(...others.map((o) => o.y));
    for (const e of entries) write({ ...row(seed, puzzle, e, Math.max(best, score(e)), ENTRY_WEIGHT), goal: puzzle.goal } as ScoredLayout);
  }
} else {
  for (let p = Number(from); p < Number(to); p++) {
    // Half strong builds' items, half random; to win, always against a strong build.
    const puzzle = makePuzzle(data, `${tag}-${p}`, { goal: goal as Puzzle['goal'], strong: p % 2 === 1 });
    for (const placements of randomLayouts(puzzle)) {
      const result = puzzleResult(data, puzzle, placements, { fights: Number(fights), seedBase: 1 });
      if (goal === 'damage' && result <= 0) continue;
      write(row(p, puzzle, placements, asLabel(puzzle, result)));
    }
  }
}
