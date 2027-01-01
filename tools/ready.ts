/**
 * Everything a change has to pass before anyone sees it, in one command: `npm run ready`.
 *
 *   npm run ready              types, the site's build, the name check, all tests, then the UI check at every size
 *   npm run ready -- --only tests,ui   only some of them
 *
 * Prints one line per step and keeps each step's output in node_modules/.cache/ready/. A step that passed isn't run again while
 * the files are exactly the same (git's own hash of the whole folder), so asking twice costs nothing.
 */
import { execFileSync, spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = join('node_modules', '.cache', 'ready');
mkdirSync(OUT, { recursive: true });
const PASSED = join(OUT, 'passed.json');
const passed: Record<string, string> = existsSync(PASSED) ? JSON.parse(readFileSync(PASSED, 'utf8')) : {};

/** One hash for every file git would commit now, saved or not. Uses an index of its own, so what's staged stays as it is. */
function tree(): string {
  const index = join(process.cwd(), OUT, 'index');
  rmSync(index, { force: true });
  const env = { ...process.env, GIT_INDEX_FILE: index };
  execFileSync('git', ['add', '-A'], { env });
  return execFileSync('git', ['write-tree'], { env, encoding: 'utf8' }).trim();
}

interface Step { id: string; name: string; command: string }
/** The ones in a group run at the same time; the tests and the UI check each want the whole computer. */
const GROUPS: Step[][] = [
  [
    { id: 'types', name: 'Types', command: 'npm run -s typecheck' },
    { id: 'build', name: 'Site build', command: 'npm run -s build' },
    { id: 'privacy', name: 'Name check', command: 'npm run -s privacy' },
  ],
  [{ id: 'tests', name: 'Tests', command: 'npm run -s test' }],
  [{ id: 'ui', name: 'UI check', command: 'npm run -s ui-check -- --out ready' }],
];

const at = process.argv.indexOf('--only');
const only = at > 0 ? process.argv[at + 1]?.split(',') : undefined;
const unknown = only?.filter((id) => !GROUPS.flat().some((s) => s.id === id)) ?? [];
if (unknown.length) {
  console.error(`No step "${unknown.join(', ')}". There are: ${GROUPS.flat().map((s) => s.id).join(', ')}`);
  process.exit(2);
}

const files = tree();
let failed = 0;
const run = (step: Step) =>
  new Promise<void>((done) => {
    if (passed[step.id] === files) {
      console.log(`✓ ${step.name} (passed before, nothing changed since)`);
      return done();
    }
    const log = join(OUT, `${step.id}.log`);
    const out = createWriteStream(log);
    const from = Date.now();
    const child = spawn(step.command, { shell: true });
    child.stdout.pipe(out, { end: false });
    child.stderr.pipe(out, { end: false });
    child.on('close', (code) => {
      out.end();
      const took = `${Math.round((Date.now() - from) / 1000)} s`;
      if (code === 0) passed[step.id] = files;
      else {
        failed++;
        delete passed[step.id];
      }
      writeFileSync(PASSED, JSON.stringify(passed));
      console.log(`${code === 0 ? '✓' : '✗'} ${step.name} (${took})${code === 0 ? '' : `: see ${log}`}`);
      done();
    });
  });
for (const group of GROUPS) await Promise.all(group.filter((s) => !only || only.includes(s.id)).map(run));

if (failed) {
  console.log('\nNOT READY. Fix what failed; only run the failed part again while you do (the whole command once at the end).');
  process.exit(1);
}
console.log(only ? '\nThese parts pass. Run the whole command once before it goes out.' : '\nREADY. Now open the pictures in ui-shots/ready of every page you changed, at every size: a program can not see whether it looks good.');
