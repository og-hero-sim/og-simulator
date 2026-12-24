#!/usr/bin/env node
/**
 * Stops private words (names, logins, emails) from being published. The words themselves are never in this repo:
 * they come from the PRIVATE_WORDS variable (an Actions secret on GitHub), an ignored `.private-words` file in the
 * project folder, or the project's shared folder in cloud sessions. One word per line or comma-separated.
 * With no list the check FAILS, so it can't be skipped by accident. It never prints a private word.
 *
 *   node tools/privacy-check.mjs --files             every tracked file (npm test runs this)
 *   node tools/privacy-check.mjs --history           every commit reachable from HEAD: people, messages, files
 *   node tools/privacy-check.mjs --staged            what is about to be committed, and by whom (pre-commit hook)
 *   node tools/privacy-check.mjs --message <file>    a commit message (commit-msg hook)
 *   node tools/privacy-check.mjs --push <remote>     the commits being pushed, refs on stdin (pre-push hook)
 *   node tools/privacy-check.mjs --dir <folder>      a built folder, e.g. dist
 *   node tools/privacy-check.mjs --pr <json>         a pull request's title, description and branch name
 *
 * It can't read text inside pictures: look at screenshots before adding them.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const SHARED = '/mnt/project-files/privacy-move/private-words.txt';
const git = (args, input) => execFileSync('git', args, { input, maxBuffer: 2 ** 31 - 1, stdio: ['pipe', 'pipe', 'inherit'] });
const lines = (b) => b.toString('utf8').split('\n').filter(Boolean);
const paths = (b) => b.toString('utf8').split('\0').filter(Boolean);

function loadWords() {
  const local = join(root, '.private-words');
  const file = process.env.PRIVATE_WORDS_FILE;
  const text =
    process.env.PRIVATE_WORDS?.trim() ||
    (file ? existsSync(file) && readFileSync(file, 'utf8') : [local, SHARED].filter((f) => existsSync(f)).map((f) => readFileSync(f, 'utf8'))[0]) ||
    '';
  const words = text.split(/[\r\n,]+/).map((w) => w.trim().toLowerCase()).filter((w) => w && !w.startsWith('#'));
  if (!words.length) {
    console.error(
      'Privacy check: no list of private words, so nothing can be checked. Failing on purpose.\n' +
        'Put the list in .private-words in the project folder (git ignores it), or in the PRIVATE_WORDS secret on GitHub. Ask the owner for it.',
    );
    process.exit(2);
  }
  if (words.some((w) => w.length < 4)) {
    console.error('Privacy check: every private word needs at least 4 characters.');
    process.exit(2);
  }
  return words;
}

const root = lines(git(['rev-parse', '--show-toplevel']))[0];
const words = loadWords();
const allowed = JSON.parse(readFileSync(new URL('./privacy-allowed.json', import.meta.url), 'utf8'));
const problems = new Set();

/** The text with private words blanked, safe for a public log. */
function hide(s) {
  let out = s;
  for (const w of words) {
    for (let i = out.toLowerCase().indexOf(w); i >= 0; i = out.toLowerCase().indexOf(w)) out = `${out.slice(0, i)}***${out.slice(i + w.length)}`;
  }
  return out;
}
function checkText(text, where) {
  const low = text.toLowerCase();
  words.forEach((w, n) => {
    const at = low.indexOf(w);
    if (at >= 0) problems.add(`${hide(where)}, line ${low.slice(0, at).split('\n').length}: private word no. ${n + 1} on the list`);
  });
}
/** File contents. Binary files are searched as raw bytes, also as UTF-16 (photo metadata is often stored that way). */
function checkBytes(buf, where) {
  if (!buf.includes(0)) return checkText(buf.toString('utf8'), where);
  const low = buf.toString('latin1').toLowerCase();
  words.forEach((w, n) => {
    if (low.includes(Buffer.from(w).toString('latin1')) || low.includes([...w].join('\0'))) problems.add(`${hide(where)}: private word no. ${n + 1} on the list`);
  });
}
function checkPerson(name, email, where) {
  if (!allowed.names.some((r) => new RegExp(r).test(name)) || !allowed.emails.some((r) => new RegExp(r).test(email)))
    problems.add(`${where}: the author or committer isn't on the allowed list (tools/privacy-allowed.json). Commit as ogsimulator with its GitHub noreply email.`);
}
/** Reads many git objects in one go: [{id, path}] → contents. */
function checkBlobs(list, where) {
  if (!list.length) return;
  const out = git(['cat-file', '--batch'], list.map((b) => b.id).join('\n') + '\n');
  let i = 0;
  for (const { path } of list) {
    const end = out.indexOf(10, i);
    const [, type, size] = out.toString('utf8', i, end).split(' ');
    const body = out.subarray(end + 1, end + 1 + Number(size));
    if (type === 'blob') checkBytes(body, `${path}${where}`);
    i = end + 1 + Number(size) + 1;
  }
}
function checkCommits(range) {
  const log = git(['log', '--no-show-signature', '--format=%H%x00%an%x00%ae%x00%cn%x00%ce%x00%B%x01', ...range]).toString('utf8');
  for (const rec of log.split('\x01')) {
    const [id, an, ae, cn, ce, body] = rec.replace(/^\n/, '').split('\0');
    if (!id) continue;
    const at = `commit ${id.slice(0, 8)}`;
    checkPerson(an, ae, at);
    checkPerson(cn, ce, at);
    checkText(body, `${at} message`);
  }
  const blobs = lines(git(['rev-list', '--objects', ...range])).filter((l) => l.includes(' ')).map((l) => ({ id: l.slice(0, l.indexOf(' ')), path: l.slice(l.indexOf(' ') + 1) }));
  for (const b of blobs) checkText(b.path, `file name ${b.path}`);
  checkBlobs(blobs, ' (in the commits)');
}
function checkFolder(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    const full = join(e.parentPath ?? e.path, e.name);
    checkText(relative(dir, full), `file name ${relative(dir, full)}`);
    if (e.isFile()) checkBytes(readFileSync(full), full);
  }
}

const [mode, arg] = process.argv.slice(2);
if (mode === '--files') {
  for (const f of paths(git(['ls-files', '-z', '--full-name', ':/']))) {
    checkText(f, `file name ${f}`);
    const full = join(root, f);
    if (existsSync(full)) checkBytes(readFileSync(full), f);
  }
} else if (mode === '--history') checkCommits(['HEAD']);
else if (mode === '--staged') {
  for (const who of ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT']) {
    const m = /^(.*) <(.*)> /.exec(git(['var', who]).toString('utf8'));
    checkPerson(m?.[1] ?? '', m?.[2] ?? '', 'this commit');
  }
  const files = paths(git(['diff', '--cached', '--name-only', '--no-renames', '--diff-filter=d', '-z']));
  for (const f of files) checkText(f, `file name ${f}`);
  const tree = paths(git(['ls-files', '-s', '-z'])).map((l) => ({ id: l.split(' ')[1], path: l.slice(l.indexOf('\t') + 1) }));
  const staged = new Set(files);
  checkBlobs(tree.filter((b) => staged.has(b.path)), '');
} else if (mode === '--message') checkText(readFileSync(arg, 'utf8'), 'commit message');
else if (mode === '--push') {
  for (const l of lines(readFileSync(0))) {
    const [ref, sha, remoteRef] = l.split(' ');
    if (/^0+$/.test(sha)) continue; // deleting a branch
    checkText(`${ref} ${remoteRef}`, 'branch name');
    // Everything this remote doesn't have yet, whatever other remotes have.
    checkCommits([sha, '--not', `--remotes=${arg}`]);
  }
} else if (mode === '--dir') checkFolder(arg);
else if (mode === '--pr') {
  const j = JSON.parse(readFileSync(arg, 'utf8'));
  const pr = j.pull_request ?? j;
  checkText(pr.title ?? '', 'pull request title');
  checkText(pr.body ?? '', 'pull request description');
  checkText(pr.head?.ref ?? '', 'branch name');
} else {
  console.error('Privacy check: say what to check (see the top of tools/privacy-check.mjs).');
  process.exit(2);
}

if (problems.size) {
  console.error(`Privacy check FAILED (${problems.size}). Nothing may be published until this is fixed:`);
  for (const p of [...problems].slice(0, 50)) console.error(`- ${p}`);
  process.exit(1);
}
console.log(`Privacy check passed (${mode.slice(2)}).`);
