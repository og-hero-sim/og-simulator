/**
 * Makes data/strong_builds.yaml: `npm run strong-builds`. Two rounds of rivals.ts on every CPU core: builds that beat
 * random bags, then the same builds improved against each other. A few of each kind stay. Takes about half an hour.
 * Run `npm run train-placement` after it: the table learns from these builds and against them.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, openSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import type { StrongRow } from './rivals';

const here = import.meta.dirname;
const out = join(here, 'out');
mkdirSync(out, { recursive: true });
const BUILDS = 48;
/** Kept per kind, each for another hero. */
const KEEP = 4;

async function round(name: string, count: number, pool: string): Promise<StrongRow[]> {
  const cores = Math.max(1, cpus().length);
  const step = Math.ceil(count / cores);
  await Promise.all(
    Array.from({ length: cores }, (_, i) => i * step)
      .filter((from) => from < count)
      .map(
        (from) =>
          new Promise<void>((done, fail) => {
            const file = openSync(join(out, `${name}-${from}.jsonl`), 'w');
            spawn(process.execPath, ['--import', 'tsx', join(here, 'rivals.ts'), String(from), String(Math.min(count, from + step)), pool], { stdio: ['ignore', file, 'inherit'] }).on('close', (c) => (c === 0 ? done() : fail(new Error(`${name} stopped with ${c}`))));
          }),
      ),
  );
  return read(name);
}
const read = (name: string) =>
  readdirSync(out)
    .filter((f) => f.startsWith(`${name}-`))
    .sort()
    .flatMap((f) => readFileSync(join(out, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as StrongRow));

/** The best of each theme. */
const best = (rows: StrongRow[]) => [...new Set(rows.map((r) => r.theme))].flatMap((t) => rows.filter((r) => r.theme === t).sort((a, b) => b.score - a.score).slice(0, KEEP));

const reuse = process.argv.includes('--reuse');
const first = best(reuse ? read('strong0') : await round('strong0', BUILDS, ''));
const pool = join(out, 'pool.jsonl');
writeFileSync(pool, first.map((r) => JSON.stringify(r)).join('\n'));
const second = reuse ? read('strong1') : await round('strong1', first.length, pool);

/** What a build wins with: Spike, Burn or Poison if that's most of its damage, whatever it was built round. */
const DOTS = ['spike', 'burn', 'poison'];
const kindOf = (r: StrongRow) => (r.main && DOTS.includes(r.main) ? r.main : DOTS.includes(r.theme) ? 'weapon' : r.theme);
const nameOf = (r: StrongRow) => (kindOf(r) === 'weapon' ? (r.main ?? 'Weapon') : kindOf(r));
// A mix of every kind, or nearly all would be Burn. How strong an opponent is doesn't matter much: puzzles even it out.
const rows: StrongRow[] = [];
for (const r of [second, read('strong0')].flatMap((rs) => [...rs].sort((a, b) => b.score - a.score))) {
  const same = rows.filter((x) => kindOf(x) === kindOf(r));
  if (same.length < KEEP && !same.some((x) => x.puzzle.layout.hero === r.puzzle.layout.hero)) rows.push(r);
}
rows.sort((a, b) => nameOf(a).localeCompare(nameOf(b)) || a.puzzle.layout.hero!.localeCompare(b.puzzle.layout.hero!));

const lines = rows.flatMap((r) => {
  const { profile, layout } = r.puzzle;
  const g = profile.gear;
  const list = (xs: { id: string }[]) => `[${xs.map((x) => x.id).join(', ')}]`;
  const name = nameOf(r);
  return [
    `  - name: ${JSON.stringify(name[0]!.toUpperCase() + name.slice(1))}`,
    `    hero: ${layout.hero}`,
    `    gear: { weapon: ${g.weapon!.id}, shield: ${g.shield!.id}, rings: ${list(g.rings)}, gloves: ${list(g.gloves)} }`,
    `    bag: [${layout.placements.map((p) => `${p.item} ${p.x} ${p.y} ${p.rotation}`).join(', ')}]`,
  ];
});
const file = join(here, '..', '..', 'data', 'strong_builds.yaml');
// Players' ideas (by_hand) stay as they are, at the end.
const old = readFileSync(file, 'utf8').split(/^(?=  - name:)/m);
const byHand = old.slice(1).filter((b) => b.includes('by_hand: true')).map((b) => b.trimEnd());
writeFileSync(
  file,
  [old[0]!.trimEnd(), ...lines, ...byHand, ''].join('\n'),
);
console.log(`Wrote ${rows.length} builds and kept ${byHand.length}.`);
