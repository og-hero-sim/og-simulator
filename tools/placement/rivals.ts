/**
 * Makes strong builds for the "beat an opponent" puzzles and their training (data/strong_builds.yaml): from random gear
 * and items round one theme (Spike, Burn, weapon hits …), Optimize swaps items of that theme until the build beats the ones before
 * it. Run by strong-builds.ts, one per CPU core: from, to, a file with the builds to beat ('' = random ones).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { GameData } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { optimize } from '../../src/engine/optimize';
import { shopItemsFor } from '../../src/engine/optimizer/arrange';
import { type Puzzle, makePuzzle, scatter } from '../../src/engine/placement/puzzle';
import { opponentOf } from '../../src/engine/placement/score';
import { Rng } from '../../src/engine/rng';

const THEMES = ['spike', 'burn', 'poison', 'weapon', 'freeze', 'vamp', 'dodge', 'focus'];
/** What fights alone win with: without a rule, every theme ends up as a Burn build. */
const DOTS = ['burn', 'poison', 'spike'];
type Def = { stats?: { damage?: unknown }; effects: unknown };
const isAbout = (d: Def, theme: string) => (theme === 'weapon' ? !!d.stats?.damage : JSON.stringify(d.effects).includes(`"${theme}"`));
/** Items a theme may buy: its own, and those of no other damage kind (Spike builds don't buy Burn, Poison or weapons). */
const allowed = (d: Def, theme: string) => isAbout(d, theme) || (!DOTS.some((s) => isAbout(d, s)) && !(DOTS.includes(theme) && isAbout(d, 'weapon')));
/** The same data, with the other items out of the shop. */
const shopOf = (data: GameData, theme: string): GameData => ({ ...data, items: new Map([...data.items].map(([id, d]) => [id, allowed(d, theme) ? d : { ...d, value_unknown: true }])) });
/** Coins a strong build may cost. */
const BUDGET = 160;

export interface StrongRow {
  theme: string;
  score: number;
  /** What it deals most of its damage with. */
  main?: string;
  puzzle: Pick<Puzzle, 'profile' | 'layout'>;
}

const [from, to, pool] = process.argv.slice(2);
const { data } = loadGameDataFromDir(join(import.meta.dirname, '..', '..', 'data'));
const before = pool ? (readFileSync(pool, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) as StrongRow[]) : null;

for (let i = Number(from); i < Number(to); i++) {
  const theme = before ? before[i % before.length]!.theme : THEMES[i % THEMES.length]!;
  const rng = new Rng(`strong-${i}`);
  let start: Pick<Puzzle, 'profile' | 'layout'>;
  if (before) start = before[i % before.length]!.puzzle;
  else {
    const p = makePuzzle(data, `strong-${i}`, { items: 1, size: 'full' });
    // Half of them can survive a killing blow, like most Arena builds.
    if (rng.next() < 0.5) p.profile.gear.shield = { id: 'celestial_shield', rarity: 'legendary', tier: 0, level: 1 };
    const base = { ...p.layout, placements: [] };
    const shop = shopItemsFor(shopOf(data, theme), buildLoadout(data, p.profile, base));
    const items = [...rng.sample(shop.filter((x) => isAbout(x, theme)), 6), ...rng.sample(shop, 2)];
    const gear = [p.profile.gear.weapon, p.profile.gear.shield, ...p.profile.gear.rings, ...p.profile.gear.gloves].filter((g) => !!g);
    const all = [...gear, ...items].map((d, k) => ({ id: `p${k + 1}`, item: d.id, x: 0, y: 0, rotation: 0 as const, supply: false }));
    const placements = scatter(data, p.profile, base, all, rng);
    if (!placements) continue;
    start = { profile: p.profile, layout: { ...base, placements } };
  }
  const others = before ? rng.sample(before.filter((_, k) => k !== i % before.length), 5).map((r) => r.puzzle) : [0, 1, 2, 3].map((k) => makePuzzle(data, `sparring-${i}-${k}`, { size: 'full' }));
  const g = optimize(shopOf(data, theme), start.profile, start.layout, others.map((o, k) => ({ name: `${k}`, enemy: [opponentOf(o.profile, o.layout)] })), {
    mode: 'arena', goal: 'win', seeds: 3, iterations: 120, shieldWeight: 0, allowItemChanges: true, valueBudget: BUDGET, temperature: 5, seedBase: 1, searchSeed: i,
  });
  let r = g.next();
  while (!r.done) r = g.next();
  const row: StrongRow = { theme, score: r.value.best.meanScore, main: r.value.best.diagnosis.strengths[0]?.source, puzzle: { profile: start.profile, layout: { ...start.layout, placements: r.value.best.placements } } };
  console.log(JSON.stringify(row));
}
