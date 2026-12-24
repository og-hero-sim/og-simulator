/** Turns on the git hooks in this folder. `npm install` and `npm ci` run it (package.json "prepare"). */
import { execFileSync } from 'node:child_process';
import { chmodSync } from 'node:fs';

try {
  execFileSync('git', ['config', 'core.hooksPath', 'tools/hooks'], { stdio: 'ignore' });
  for (const h of ['pre-commit', 'commit-msg', 'pre-push']) chmodSync(new URL(h, import.meta.url), 0o755);
} catch {
  console.warn('Not a git folder: privacy hooks not installed.');
}
