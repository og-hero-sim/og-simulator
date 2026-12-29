/**
 * Fights puzzles' layouts and writes down what they scored: one line of JSON per layout. Run by train.ts, one per CPU
 * core. With the goal "entries" it does the puzzles of the approved player entries (entries.txt) instead.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runBattle } from '../../src/engine/combat/battle';
import { resolveEnemies } from '../../src/engine/combat/montecarlo';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { matchScore, scoredBattle } from '../../src/engine/optimize';
import { decodePuzzle } from '../../src/engine/placement/code';
import type { ScoredLayout } from '../../src/engine/placement/learn';
import { type Puzzle, makePuzzle, scatter } from '../../src/engine/placement/puzzle';
import { optimizePuzzle, puzzleDamage } from '../../src/engine/placement/score';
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
    const score = (pl: Placements) => Math.log(Math.max(1, puzzleDamage(data, puzzle, pl, { fights: Number(fights) })));
    const g = optimizePuzzle(data, puzzle);
    let r = g.next();
    while (!r.done) r = g.next();
    const others = [...randomLayouts(puzzle), r.value.best.placements].map((pl) => ({ pl, y: score(pl) }));
    for (const o of others) write(row(seed, puzzle, o.pl, o.y));
    // Officials say it's good, so it's never below the best other layout, whatever the simulator makes of it.
    const best = Math.max(...others.map((o) => o.y));
    for (const e of entries) write(row(seed, puzzle, e, Math.max(best, score(e)), ENTRY_WEIGHT));
  }
} else {
  for (let p = Number(from); p < Number(to); p++) {
    const puzzle = makePuzzle(data, `${tag}-${p}`);
    // To beat an opponent: the same build as it was dealt, by Arena rules.
    const mirror = { id: 'custom_enemy', name: 'Mirror', hp: '1M', atk: 0, block: 0, damage_reduction: 0, attacks: [], boss: false, starting_statuses: [], resistances: {}, vulnerabilities: {}, immunities: [], traits: [], kind: 'player' as const, build: { profile: puzzle.profile, placements: puzzle.layout.placements } };
    const enemy = goal === 'win' ? resolveEnemies(data, { mode: 'arena', enemy: mirror as never }) : [];
    for (const placements of randomLayouts(puzzle)) {
      let y: number;
      if (goal === 'damage') {
        const damage = puzzleDamage(data, puzzle, placements, { fights: Number(fights), seedBase: 1 });
        if (damage <= 0) continue;
        y = Math.log(damage);
      } else {
        const lo = buildLoadout(data, puzzle.profile, { ...puzzle.layout, placements });
        y = 0;
        for (let k = 0; k < Number(fights); k++) y += matchScore(scoredBattle(runBattle(lo, enemy, { mode: 'arena', seed: 1 + k, trace: false })), 0).score / 100 / Number(fights);
      }
      write(row(p, puzzle, placements, y));
    }
  }
}
