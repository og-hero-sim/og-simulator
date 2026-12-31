/**
 * Makes data/placement_table.yaml: `npm run train-placement`. No AI: it fights thousands of random layouts of bags,
 * most of them real builds' (fights.ts, on every CPU core), adds the player entries officials approved (entries.txt), and learns what each
 * dot connection is worth (src/engine/placement/learn.ts).
 *
 * A tenth of the puzzles is only used to check the result: a new table replaces the old one only when it puts those
 * puzzles' layouts in a better order. Takes about half an hour on 4 cores.
 *
 *   npm run train-placement -- [puzzles=1800] [--reuse] [--force]
 *   --reuse   learn again from the last run's fights (tools/placement/out) instead of fighting
 *   --force   write the table even if it isn't better
 */
import { spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import type { PlacementWorth } from '../../src/engine/model';
import { type ScoredLayout, learn } from '../../src/engine/placement/learn';
import { DEALS } from './deals';
import { orderScore } from './order';

const here = import.meta.dirname;
const root = join(here, '..', '..');
const out = join(here, 'out');
const TABLE = join(root, 'data', 'placement_table.yaml');
const args = process.argv.slice(2);
const flag = (f: string) => args.includes(f);
const puzzles = Number(args.find((a) => /^\d+$/.test(a)) ?? 1800);
const LAYOUTS = 12;
const GOALS = { damage: { fights: 2 }, win: { fights: 3 } };
type Goal = keyof typeof GOALS;
/** New puzzles every day it runs: the table now has already seen its own ones, so it would always look better on those. */
const TAG = `t${new Date().toISOString().slice(0, 10)}`;

const run = (goal: Goal | 'entries', from: number, to: number, fights: number) =>
  new Promise<void>((done, fail) => {
    const p = spawn(process.execPath, ['--import', 'tsx', join(here, 'fights.ts'), goal, TAG, String(from), String(to), String(LAYOUTS), String(fights)], { cwd: root, stdio: ['ignore', 'pipe', 'inherit'] });
    p.stdout.pipe(createWriteStream(join(out, `${goal}-${from}.jsonl`)));
    p.on('close', (code) => (code === 0 ? done() : fail(new Error(`${goal} ${from}-${to} stopped with ${code}`))));
  });

if (!flag('--reuse')) {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const cores = Math.max(1, cpus().length);
  const step = Math.ceil(puzzles / cores);
  for (const goal of Object.keys(GOALS) as Goal[]) {
    console.log(`${goal}: ${puzzles} puzzles, ${LAYOUTS} layouts each…`);
    await Promise.all(Array.from({ length: cores }, (_, i) => i * step).filter((from) => from < puzzles).map((from) => run(goal, from, Math.min(puzzles, from + step), GOALS[goal].fights)));
  }
  if (existsSync(join(here, 'entries.txt'))) await run('entries', 0, 1, 10);
}

const read = (goal: string): ScoredLayout[] =>
  readdirSync(out)
    .filter((f) => f.startsWith(`${goal}-`))
    .flatMap((f) => readFileSync(join(out, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as ScoredLayout));
/** Neighbours, so every kind of bag is in it (fights.ts). */
const heldOut = (r: ScoredLayout) => typeof r.p === 'number' && Math.floor(r.p / DEALS.length) % 10 === 0;

const old = loadGameDataFromDir(join(root, 'data')).data.placement;
const entries = read('entries');
let better = !old;
const table = {} as Record<Goal, PlacementWorth>;
let layouts = 0;
const seen = new Set<string | number>();
for (const goal of Object.keys(GOALS) as Goal[]) {
  const rows = read(goal);
  layouts += rows.length;
  for (const r of rows) seen.add(r.p);
  const extra = entries.filter((e) => (e as ScoredLayout & { goal?: Goal }).goal === goal);
  const test = rows.filter(heldOut);
  const now = orderScore(learn([...rows.filter((r) => !heldOut(r)), ...extra]), test);
  const before = old ? orderScore(old[goal], test) : null;
  console.log(`${goal}: ${rows.length} layouts + ${extra.length} from approved entries. Order on unseen puzzles: ${now.toFixed(3)}${before === null ? '' : ` (the table now: ${before.toFixed(3)})`}`);
  const wins = before === null || now > before + 0.002;
  better ||= wins;
  // The table that goes out learns from every puzzle.
  table[goal] = wins || flag('--force') || !old ? learn([...rows, ...extra]) : old[goal];
}
if (!better && !flag('--force')) {
  console.log('Not better than the table now, so it stays.');
  process.exit(0);
}
const part = (goal: Goal) => {
  const byGiver = new Map<string, string[]>();
  for (const [pair, worth] of Object.entries(table[goal].pairs)) {
    const [giver, target] = pair.split('>') as [string, string];
    byGiver.set(giver, [...(byGiver.get(giver) ?? []), `${target} ${worth}`]);
  }
  return [
    `${goal}:`,
    '  gives:',
    ...Object.entries(table[goal].gives).map(([k, v]) => `    ${k}: ${v}`),
    '  pairs:',
    ...[...byGiver].map(([giver, list]) => `    ${giver}: ${list.join(', ')}`),
  ];
};
writeFileSync(
  TABLE,
  [
    '# Made by `npm run train-placement` (tools/placement/train.ts): what each dot connection is worth, learned from',
    '# fights between random layouts. Don\'t edit by hand. 0.01 is about 1% more damage (damage) or 1 score point (win).',
    '# gives: worth of an item having anything it affects under its dots. pairs: how much more or less for that one target.',
    `trained: { date: '${new Date().toISOString().slice(0, 10)}', puzzles: ${seen.size}, layouts: ${layouts} }`,
    ...part('damage'),
    ...part('win'),
    '',
  ].join('\n'),
);
console.log(`Wrote ${TABLE}`);
