/** The private-word check: made-up words on a throwaway repo, then the real list on this repo's files. */
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const root = join(__dirname, '..', '..');
const OK = { name: 'ogsimulator', email: '1+ogsimulator@users.noreply.github.com' };
let base: string;
let n = 0;

/** Inherited git variables (set while a hook runs) would point at the real repo. */
const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_') && !k.startsWith('PRIVATE_WORDS')));
function run(cwd: string, cmd: string, args: string[], env: Record<string, string> = {}, input = '') {
  const r = spawnSync(cmd, args, { cwd, env: { ...cleanEnv, ...env }, input, encoding: 'utf8' });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}
function repo(who = OK) {
  const dir = join(base, `r${n++}`);
  mkdirSync(join(dir, 'tools'), { recursive: true });
  for (const f of ['privacy-check.mjs', 'privacy-allowed.json', 'hooks']) cpSync(join(root, 'tools', f), join(dir, 'tools', f), { recursive: true });
  const git = (...a: string[]) => run(dir, 'git', a, { PRIVATE_WORDS: 'zorblax,quibbledon' });
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', who.name);
  git('config', 'user.email', who.email);
  const check = (...a: string[]) => run(dir, 'node', ['tools/privacy-check.mjs', ...a], { PRIVATE_WORDS: 'zorblax,quibbledon' });
  const hooks = () => run(dir, 'node', ['tools/hooks/install.mjs']);
  return { dir, git, check, hooks, write: (f: string, s: string | Buffer) => writeFileSync(join(dir, f), s) };
}

beforeAll(() => void (base = mkdtempSync(join(tmpdir(), 'privacy-'))));
afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('privacy check', () => {
  it('fails loudly when the list is missing', () => {
    const r = repo();
    const out = run(r.dir, 'node', ['tools/privacy-check.mjs', '--files'], { PRIVATE_WORDS_FILE: join(base, 'none') });
    expect(out.code).toBe(2);
    expect(out.out).toMatch(/no list of private words/);
  });

  it('blocks a commit with a private word in a file, a file name or the message, without printing the word', () => {
    const r = repo();
    r.hooks();
    r.write('a.txt', 'fine\nby ZorBlax');
    r.git('add', '-A');
    const c = r.git('commit', '-m', 'x');
    expect(c.code).not.toBe(0);
    expect(c.out).toMatch(/a\.txt, line 2: private word no\. 1/);
    expect(c.out.toLowerCase()).not.toContain('zorblax');

    r.write('a.txt', 'fine');
    r.write('quibbledon.txt', 'fine');
    r.git('add', '-A');
    const named = r.git('commit', '-m', 'x');
    expect(named.code).not.toBe(0);
    expect(named.out.toLowerCase()).not.toContain('quibbledon');

    r.git('rm', '-q', '--cached', 'quibbledon.txt');
    expect(r.git('commit', '-m', 'thanks Quibbledon').code).not.toBe(0);
    expect(r.git('commit', '-m', 'fine').code).toBe(0);
  });

  it('blocks a commit by anyone not on the allowed list', () => {
    const r = repo({ name: 'Someone Else', email: 'someone@example.com' });
    r.hooks();
    r.write('a.txt', 'fine');
    r.git('add', '-A');
    const c = r.git('commit', '-m', 'x');
    expect(c.code).not.toBe(0);
    expect(c.out).toMatch(/allowed list/);
    expect(c.out).not.toContain('someone@example.com');
  });

  it('finds words in binary files, UTF-16 included', () => {
    const r = repo();
    r.write('p.png', Buffer.concat([Buffer.from([0x89, 0, 1]), Buffer.from('zorblax', 'utf16le')]));
    r.git('add', '-A');
    expect(r.check('--files').code).toBe(1);
  });

  it('blocks a push when an older commit had the word, even if it was removed later or another remote has it', () => {
    const r = repo();
    r.write('a.txt', 'zorblax');
    r.git('add', '-A');
    r.git('commit', '-m', 'one');
    r.write('a.txt', 'fine');
    r.git('add', '-A');
    r.git('commit', '-m', 'two');
    expect(r.check('--files').code).toBe(0);
    expect(r.check('--history').code).toBe(1);

    const remotes = ['old', 'new'].map((name) => {
      const dir = join(base, `${name}${n}.git`);
      run(base, 'git', ['init', '-q', '--bare', dir]);
      r.git('remote', 'add', name, dir);
      return dir;
    });
    expect(r.git('push', '-q', 'old', 'main').code).toBe(0); // hooks still off
    r.hooks();
    expect(r.git('push', '-q', 'new', 'main').code).not.toBe(0);
    expect(run(remotes[1]!, 'git', ['branch']).out.trim()).toBe('');
  });

  it('checks a pull request title, description and branch, and a built folder', () => {
    const r = repo();
    r.write('pr.json', JSON.stringify({ pull_request: { title: 'ok', body: 'Requested by Zorblax', head: { ref: 'b' } } }));
    expect(r.check('--pr', 'pr.json').out).toMatch(/pull request description/);
    r.write('pr.json', JSON.stringify({ title: 'ok', body: null, head: { ref: 'b' } }));
    expect(r.check('--pr', 'pr.json').code).toBe(0);
    mkdirSync(join(r.dir, 'dist/sub'), { recursive: true });
    r.write('dist/sub/x.js', '"quibbledon"');
    expect(r.check('--dir', 'dist').code).toBe(1);
  });
});

describe('this repo', () => {
  it('has no private word in any tracked file (needs the private list, see tools/privacy-check.mjs)', () => {
    const r = spawnSync('node', ['tools/privacy-check.mjs', '--files'], { cwd: root, encoding: 'utf8' });
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
  });
});
