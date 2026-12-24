/**
 * Speed benchmark (speed-up plan, step A0): times the three slow jobs so later changes (Web Workers, a smarter
 * optimizer, tuning) can show their gain on the same numbers.
 *
 *   npm run bench               # all three, normal size
 *   npm run bench -- --quick    # small counts, for a quick check
 *   npm run bench -- --json     # machine-readable output
 *
 * Inputs are fixed: the starter build against its own enemy and the first data enemy (the optimizer may swap shop
 * items, since the starter build is full and has few legal moves otherwise), and the real screenshot
 * fixtures. Seeds are fixed too, so two runs do the same work and only the timings differ.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { runBattle } from '../../src/engine/combat/battle';
import { resolveEnemies, runMonteCarlo } from '../../src/engine/combat/montecarlo';
import type { EnemyInput } from '../../src/engine/combat/setup';
import { applySetup } from '../../src/engine/layoutSetup';
import type { GameData } from '../../src/engine/loader';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import type { LayoutData, Profile } from '../../src/engine/model';
import { type Opponent, optimize } from '../../src/engine/optimize';
import { readAccount, readBuild } from '../../src/engine/saves';
import { type RgbaImage, catalogFrom, findBags, recognizeItems } from '../../src/engine/screenshot';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

export interface BenchSizes {
  monteCarloRuns: number;
  loadoutBuilds: number;
  optimizer: { seeds: number; iterations: number };
  screenshotRepeats: number;
}

export const NORMAL: BenchSizes = { monteCarloRuns: 1000, loadoutBuilds: 300, optimizer: { seeds: 20, iterations: 60 }, screenshotRepeats: 3 };
export const QUICK: BenchSizes = { monteCarloRuns: 20, loadoutBuilds: 10, optimizer: { seeds: 2, iterations: 3 }, screenshotRepeats: 1 };

export interface BenchResult {
  name: string;
  /** Total wall time, ms. */
  ms: number;
  /** How many units of work (battles, builds, screenshots). */
  count: number;
  unit: string;
  note?: string;
}

const time = <T>(f: () => T): [T, number] => {
  const t = performance.now();
  const r = f();
  return [r, performance.now() - t];
};

const MIRROR = {
  id: 'custom_enemy',
  name: 'Mirror',
  hp: '1M',
  atk: 0,
  block: 0,
  damage_reduction: 0,
  attacks: [],
  boss: false,
  starting_statuses: [],
  resistances: {},
  vulnerabilities: {},
  immunities: [],
  traits: [],
  kind: 'player' as const,
};

export function loadInputs(): { data: GameData; profile: Profile; layout: LayoutData; enemies: EnemyInput[]; opponents: Opponent[] } {
  const res = loadGameDataFromDir(join(ROOT, 'data'));
  if (!res.ok) throw new Error('Game data has errors (run `npm run check-data`)');
  const data = res.data;
  const account = readAccount(null);
  const build = readBuild(readFileSync(join(ROOT, 'src', 'ui', 'starter', 'example.yaml'), 'utf8'), { v1Profile: account.migratedFromV1, data }, 'example.yaml');
  const profile = applySetup(account.profile, build.layout.setup);
  const enemies = resolveEnemies(data, build.layout.battle, undefined);
  const monster = [...data.enemies.values()][0];
  const opponents: Opponent[] = [{ name: 'Starter enemy', enemy: enemies }];
  if (monster) opponents.push({ name: monster.name ?? monster.id, enemy: resolveEnemies(data, { mode: 'stage', enemy: monster.id }, undefined) });
  // A player opponent, as the Optimize page uses: the starter build itself (a mirror match), so scores vary by seed.
  const mirror = { ...MIRROR, build: { profile, placements: build.layout.placements, ...(build.layout.bag ? { bag: build.layout.bag } : {}), ...(build.layout.enhanced_cells ? { enhanced_cells: build.layout.enhanced_cells } : {}) } };
  opponents.push({ name: 'Mirror (starter build)', enemy: resolveEnemies(data, { mode: 'stage', enemy: mirror } as never, undefined) });
  return { data, profile, layout: build.layout, enemies, opponents };
}

function readImage(path: string): RgbaImage {
  if (path.endsWith('.png')) {
    const p = PNG.sync.read(readFileSync(path));
    return { width: p.width, height: p.height, data: new Uint8ClampedArray(p.data) };
  }
  const d = jpeg.decode(readFileSync(path), { useTArray: true });
  return { width: d.width, height: d.height, data: new Uint8ClampedArray(d.data) };
}

export function runBench(sizes: BenchSizes = NORMAL, only?: Set<string>): BenchResult[] {
  const out: BenchResult[] = [];
  const want = (k: string) => !only || only.has(k);
  const { data, profile, layout, enemies, opponents } = loadInputs();

  if (want('battle')) {
    const lo = buildLoadout(data, profile, layout);
    const [, mc] = time(() => runMonteCarlo(lo, enemies, sizes.monteCarloRuns, { seed: 1 }));
    out.push({ name: 'Monte Carlo (starter build)', ms: mc, count: sizes.monteCarloRuns, unit: 'battles' });
    const [, logged] = time(() => {
      for (let i = 0; i < Math.max(1, Math.round(sizes.monteCarloRuns / 20)); i++) runBattle(lo, enemies, { seed: i, log: true });
    });
    out.push({ name: 'Battle with log (Battle page)', ms: logged, count: Math.max(1, Math.round(sizes.monteCarloRuns / 20)), unit: 'battles' });
    const [, builds] = time(() => {
      for (let i = 0; i < sizes.loadoutBuilds; i++) buildLoadout(data, profile, layout);
    });
    out.push({ name: 'Build loadout (per optimizer candidate)', ms: builds, count: sizes.loadoutBuilds, unit: 'builds' });
  }

  if (want('optimize')) {
    const { seeds, iterations } = sizes.optimizer;
    let battles = 0;
    const [res, ms] = time(() => {
      const gen = optimize(data, profile, layout, opponents, { seeds, iterations, shieldWeight: 50, allowItemChanges: true, valueBudget: 1000, temperature: 0, seedBase: 1, searchSeed: 7 });
      let r = gen.next();
      while (!r.done) r = gen.next();
      return r.value;
    });
    battles = res.candidates.length * seeds * opponents.reduce((n, o) => n + o.enemy.length, 0);
    out.push({ name: `Optimizer (${seeds} seeds, ${iterations} tries, ${opponents.length} opponents, item changes on)`, ms, count: res.candidates.length, unit: 'candidates', note: `about ${battles} battles` });
  }

  if (want('screenshot')) {
    const [catalog, catMs] = time(() => {
      const cache = new Map<string, RgbaImage>();
      const sprite = (image: string) => {
        let s = cache.get(image);
        if (!s) cache.set(image, (s = readImage(join(ROOT, 'data', 'images', image))));
        return s;
      };
      return catalogFrom([...data.items.values(), ...data.gear.values()], sprite);
    });
    out.push({ name: 'Screenshot catalog (load sprites)', ms: catMs, count: catalog.length, unit: 'sprites' });
    const dir = join(ROOT, 'tests', 'fixtures', 'screenshots');
    const images = readdirSync(dir)
      .filter((f) => /\.(png|jpe?g)$/.test(f))
      .sort()
      .map((f) => readImage(join(dir, f)));
    let found = 0;
    const [, ms] = time(() => {
      for (let r = 0; r < sizes.screenshotRepeats; r++)
        for (const img of images)
          for (const bag of findBags(img)) found += recognizeItems(img, bag, catalog, { spriteScale: bag.spriteScale }).length;
    });
    out.push({ name: 'Screenshot read (find bags + match items)', ms, count: images.length * sizes.screenshotRepeats, unit: 'screenshots', note: `${found / sizes.screenshotRepeats} items read` });
  }
  return out;
}

export function formatBench(results: BenchResult[]): string {
  const rows = results.map((r) => {
    const per = r.ms / Math.max(1, r.count);
    const perTxt = per >= 1 ? `${per.toFixed(1)} ms` : `${(per * 1000).toFixed(0)} µs`;
    return `${r.name.padEnd(62)} ${(r.ms / 1000).toFixed(2).padStart(8)} s   ${perTxt.padStart(9)} per ${r.unit.replace(/s$/, '')}${r.note ? `   (${r.note})` : ''}`;
  });
  return rows.join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const sizes = args.includes('--quick') ? QUICK : NORMAL;
  const only = args.filter((a) => !a.startsWith('--'));
  const results = runBench(sizes, only.length ? new Set(only) : undefined);
  console.log(args.includes('--json') ? JSON.stringify(results, null, 2) : formatBench(results));
}
