/**
 * npm run ui-check: builds the site, opens it in a real browser at the sizes players use, tries the mouse on it,
 * measures the layout and saves a picture of every page.
 *
 *   npm run ui-check                      every screen size
 *   npm run ui-check -- --screen short    one size (wide, short, laptop, phone, small-phone)
 *   npm run ui-check -- --flow puzzle     only some parts (the names are in the list below, with commas), while working on it
 *   npm run ui-check -- --out before      save the pictures in ui-shots/before (default: ui-shots/now)
 *   npm run ui-check -- --repo ../other   check another checkout with this checkout's rules
 *   npm run ui-check -- --accept          rewrite known.json (only the owner decides that a problem may stay)
 *
 * Fails on any problem that isn't in known.json. An entry there that no longer happens has to be removed, so the
 * list only gets shorter.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, preview } from 'vite';
import { openBrowser } from './browser';
import { animations, arenaPuzzles, arranged, arrangedPuzzles, buildLadder, checksAndShare, itemDetails, ladderResults, buildWindows, fightResult, firstVisit, gearList, look, columnBorder, buildList, manyBuilds, puzzle, raidResult, touchBuild, tryOuts, returning, type Screen, SCREENS, tour, zoomed } from './flows';
import { FIX, type Problem } from './rules';

const here = fileURLToPath(new URL('.', import.meta.url));
const args = process.argv.slice(2);
const opt = (name: string) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined);

const repo = resolve(opt('repo') ?? join(here, '..', '..'));
const out = join(here, '..', '..', 'ui-shots', opt('out') ?? 'now');
const only = opt('screen');
const flowOnly = opt('flow');
const screens = SCREENS.filter((s) => !only || s.name === only);
if (!screens.length) {
  console.error(`No screen "${only}". There are: ${SCREENS.map((s) => s.name).join(', ')}`);
  process.exit(2);
}
const knownFile = join(here, 'known.json');
const known = JSON.parse(readFileSync(knownFile, 'utf8')) as Record<string, string[]>;

const browser = await openBrowser();
if (!browser) {
  console.error('No Chrome, Edge or Chromium found. Install Chrome; the check can not be skipped for a UI change.');
  process.exit(2);
}

const dist = mkdtempSync(join(tmpdir(), 'ui-check-'));
// The root too: the config's own is relative to the folder this was started from, not to the checkout.
const site = { configFile: join(repo, 'vite.config.ts'), root: join(repo, 'src', 'ui') };
await build({ ...site, logLevel: 'error', build: { outDir: dist, emptyOutDir: true } });
const server = await preview({ ...site, logLevel: 'error', build: { outDir: dist }, preview: { port: 0 } });
const url = server.resolvedUrls!.local[0]!;

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

/** "screen/shot" → its problems. */
const found = new Map<string, Problem[]>();

/** The longest part (the puzzle, waiting for Optimize) takes about three minutes. Longer than this, and the browser itself stands still. */
const PART_LIMIT = 6 * 60_000;

/** One part in a page of its own. A browser that stands still (seen once in about 300 parts) gets one more try; twice is a problem. */
async function visit(screen: Screen, storage: Record<string, string>, flow: typeof tour, again = false): Promise<void> {
  const context = await browser!.newContext({ viewport: { width: screen.width, height: screen.height }, hasTouch: screen.phone });
  // tsx names the functions it compiles with a helper that isn't there in the page.
  await context.addInitScript({ content: 'globalThis.__name = (f) => f;' });
  await context.addInitScript((s) => {
    if (sessionStorage.getItem('ui-check')) return;
    sessionStorage.setItem('ui-check', '1');
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
  }, storage);
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let last = 'start';
  const take: Parameters<typeof tour>[2] = async (name, { locked = false, extra = [] } = {}) => {
    last = name;
    const began = Date.now();
    const problems = [...extra, ...(await look(page, locked)), ...errors.splice(0).map((m): Problem => ({ rule: 'page-error', what: m.slice(0, 80), detail: 'in the console' }))];
    found.set(`${screen.name}/${name}`, problems);
    if (process.env.UI_CHECK_TIMES) console.log(`${screen.name}/${name}: measured in ${Date.now() - began} ms`);
    // The 15 s above are for what a player does; on a busy computer the picture itself can take longer (2027-01-02).
    await page.screenshot({ path: join(out, `${screen.name}-${name}.png`), timeout: 60_000 });
  };
  let stopped = false;
  let clock: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_, fail) => {
    clock = setTimeout(() => fail(new Error((stopped = true) && `nothing happened for ${PART_LIMIT / 60_000} minutes`)), PART_LIMIT);
  });
  const work = (async () => {
    await page.goto(url);
    await flow(page, screen, take);
  })();
  try {
    await Promise.race([work, limit]);
  } catch (e) {
    if (stopped && !again) {
      console.log(`${screen.name}: the browser stood still after "${last}", trying that part once more`);
      work.catch(() => undefined); // ends by itself when its page closes
      await context.close();
      return visit(screen, storage, flow, true);
    }
    // A step a player could do and the check couldn't: that is a finding too.
    await page.screenshot({ path: join(out, `${screen.name}-stopped-after-${last}.png`), timeout: 10_000 }).catch(() => undefined);
    found.set(`${screen.name}/stopped after ${last}`, [{ rule: 'page-error', what: 'the check could not go on', detail: [...errors, (e as Error).message.split('\n').slice(0, 4).join(' ')].join(' | ') }]);
  } finally {
    clearTimeout(clock);
  }
  await context.close();
}

/** Every part on every size. The long waits (Optimize's own work) start first, and a few run at once. */
const jobs = screens.flatMap((screen) => {
  const flows: [string, Record<string, string>, typeof tour][] = [
    ['puzzle', returning('compact'), puzzle],
    ['tour', returning('compact'), tour],
    // With a fixed number of pictures per row in Settings, as the owner has: that's for the Build page's wide box.
    ['arena', returning('compact', { compactCols: 14 }), arenaPuzzles],
    ['gearList', returning('list'), gearList],
    ['zoomed', returning('compact'), zoomed],
    ['raidResult', returning('compact'), raidResult],
    ['buildWindows', returning('compact'), buildWindows],
    ['fightResult', returning('compact'), fightResult],
    ['animations', returning('compact'), animations],
    ['columnBorder', returning('compact'), columnBorder],
    ['buildList', { ...returning('compact'), ...manyBuilds }, buildList],
    ['firstVisit', {}, firstVisit],
    ['tryOuts', returning('compact'), tryOuts],
    ['touchBuild', returning('compact'), touchBuild],
    ['checks', returning('compact'), checksAndShare],
    ['itemDetails', returning('compact'), itemDetails],
    ['ladder', returning('compact'), buildLadder],
    ['ladderResults', returning('compact'), ladderResults],
    ['arranged', returning('compact'), arranged],
    ['arrangedPuzzles', returning('compact'), arrangedPuzzles],
  ];
  return flows.filter(([name]) => !flowOnly || flowOnly.split(',').includes(name)).map(([name, storage, flow]) => ({ name, run: () => visit(screen, storage, flow) }));
});
if (!jobs.length) {
  console.error(`No part "${flowOnly}".`);
  process.exit(2);
}
const order = (j: { name: string }) => ['puzzle', 'arena', 'tour'].indexOf(j.name) >>> 0;
jobs.sort((a, b) => order(a) - order(b));
await Promise.all(
  Array.from({ length: Math.max(2, Math.min(6, availableParallelism() + 1)) }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) await job.run();
  }),
);
await browser.close();
await server.close();
rmSync(dist, { recursive: true, force: true });

const key = (p: Problem) => `${p.rule}: ${p.what}`;
/** Screen → problem → where it was first seen. The same button is on every picture; it's one problem. */
const bySize = new Map(screens.map((s) => [s.name, new Map<string, { p: Problem; shot: string }>()]));
for (const [shot, ps] of found) {
  const size = bySize.get(shot.slice(0, shot.indexOf('/')))!;
  for (const p of ps) if (!size.has(key(p))) size.set(key(p), { p, shot });
}

if (args.includes('--accept')) {
  for (const [size, ps] of bySize) known[size] = [...ps.keys()].sort();
  writeFileSync(knownFile, `${JSON.stringify(known, null, 2)}\n`);
  console.log(`known.json: ${Object.values(known).flat().length} problems.`);
  process.exit(0);
}

const folder = `ui-shots/${opt('out') ?? 'now'}`;
const file = (shot: string) => `${folder}/${shot.replace('/', '-').replace(/ /g, '-')}.png`;
let fresh = 0;
let old = 0;
const gone: string[] = [];
for (const [size, ps] of bySize) {
  const news = [...ps].filter(([k]) => !known[size]?.includes(k)).map(([, v]) => v);
  old += ps.size - news.length;
  fresh += news.length;
  // Another checkout can't say that a known problem of this one is gone.
  if (!opt('repo') && !flowOnly) gone.push(...(known[size] ?? []).filter((k) => !ps.has(k)).map((k) => `${size}  ${k}`));
  if (news.length) console.log(`\n${size.toUpperCase()}`);
  for (const rule of new Set(news.map((v) => v.p.rule))) {
    for (const { p, shot } of news.filter((v) => v.p.rule === rule)) console.log(`  ✗ ${key(p)} (${p.detail})  ${file(shot)}`);
    console.log(`    → ${FIX[rule]}`);
  }
}
if (gone.length) console.log(`\nFixed since known.json was written. Delete these lines from it:\n${gone.map((g) => `  ${g}`).join('\n')}`);
console.log(`\n${found.size} pictures in ${folder}. ${fresh} new problems, ${old} known.`);
console.log(fresh || gone.length ? 'NOT OK' : 'Measurements OK. They can not tell whether it looks good: open the pictures.');
process.exit(fresh || gone.length ? 1 : 0);
