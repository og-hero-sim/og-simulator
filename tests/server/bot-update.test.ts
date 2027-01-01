/** The bot server's updater (bot/deploy/update.sh), run in a temp folder with pretend git, npm, npx and systemctl. */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SCRIPT = 'bot/deploy/update.sh';

/** A server whose checkout is on commit "old". `main` and `broken` can change between runs. */
function server() {
  const dir = mkdtempSync(join(tmpdir(), 'og-bot-update-'));
  for (const d of ['bin', 'repo', 'data', 'tmp']) mkdirSync(join(dir, d));
  const file = (name: string, text: string) => writeFileSync(join(dir, name), text);
  const program = (name: string, text: string) => {
    file(`bin/${name}`, `#!/usr/bin/env bash\necho "${name} $*" >> "${dir}/calls"\n${text}\n`);
    chmodSync(join(dir, 'bin', name), 0o755);
  };
  file('head', 'old');
  program('runuser', 'shift 3; exec "$@"');
  program('ffmpeg', '');
  program('sleep', '');
  program('npm', `[ ! -e "${dir}/npm-down" ]`);
  program('npx', `! grep -qx "$(cat "${dir}/head")" "${dir}/broken"`);
  program('git', `case "$1" in rev-parse) if [ "$2" = HEAD ]; then cat "${dir}/head"; else cat "${dir}/main"; fi;; checkout) printf %s "\${@: -1}" > "${dir}/head";; esac`);
  // A bot that starts writes a fresh heartbeat; "silent" commits never do.
  program('systemctl', `if [ "$1" = restart ] && ! grep -qx "$(cat "${dir}/head")" "${dir}/silent"; then echo 99999999999999 > "${dir}/data/heartbeat"; fi`);
  const script = readFileSync(SCRIPT, 'utf8').replace('REPO=/opt/og-bot/repo', `REPO=${dir}/repo`).replace('DATA=/var/lib/og-bot', `DATA=${dir}/data`);
  file('update.sh', script);
  return {
    dir,
    run(o: { main: string; broken?: string; silent?: string; npmDown?: boolean }) {
      for (const k of ['main', 'broken', 'silent'] as const) file(k, `${o[k] ?? ''}\n`);
      if (o.npmDown) file('npm-down', '');
      else rmSync(join(dir, 'npm-down'), { force: true });
      file('calls', '');
      file('data/heartbeat', '0');
      const { OGB_COPY: _, ...env } = process.env;
      const r = spawnSync('bash', [join(dir, 'update.sh')], { encoding: 'utf8', env: { ...env, PATH: `${dir}/bin:${process.env.PATH}`, TMPDIR: join(dir, 'tmp') } });
      const calls = readFileSync(join(dir, 'calls'), 'utf8');
      return { status: r.status, out: r.stdout + r.stderr, head: readFileSync(join(dir, 'head'), 'utf8'), installs: calls.match(/^npm ci --no/gm)?.length ?? 0, restarts: calls.match(/^systemctl restart/gm)?.length ?? 0 };
    },
  };
}

describe.skipIf(process.platform === 'win32')('the bot updater', () => {
  it('goes to a good commit, and leaves the bot alone when there is nothing new', () => {
    const s = server();
    expect(s.run({ main: 'good' })).toMatchObject({ status: 0, head: 'good', installs: 1, restarts: 1 });
    expect(s.run({ main: 'good' })).toMatchObject({ status: 0, head: 'good', installs: 0, restarts: 0 });
  });

  it('tries a commit with failing tests once, then again after 6 hours or when main moves', () => {
    const s = server();
    expect(s.run({ main: 'bad', broken: 'bad' })).toMatchObject({ status: 1, head: 'old', installs: 2, restarts: 1 });
    expect(s.run({ main: 'bad', broken: 'bad' })).toMatchObject({ status: 0, head: 'old', installs: 0, restarts: 0 });
    const longAgo = new Date(Date.now() - 7 * 3600_000);
    utimesSync(join(s.dir, 'data', 'update-failed'), longAgo, longAgo);
    expect(s.run({ main: 'bad', broken: 'bad' })).toMatchObject({ status: 1, head: 'old', installs: 2 });
    expect(s.run({ main: 'fixed', broken: 'bad' })).toMatchObject({ status: 0, head: 'fixed', restarts: 1 });
  });

  it('tries a commit that does not come up once too', () => {
    const s = server();
    expect(s.run({ main: 'mute', silent: 'mute' })).toMatchObject({ status: 1, head: 'old', restarts: 2 });
    expect(s.run({ main: 'mute', silent: 'mute' })).toMatchObject({ status: 0, head: 'old', installs: 0, restarts: 0 });
  });

  it('leaves the running bot alone when going back fails too, and installs again on the next run', () => {
    const s = server();
    // npm ci empties node_modules before it fails: a restart now would find nothing to run.
    expect(s.run({ main: 'good', npmDown: true })).toMatchObject({ status: 1, head: 'old', restarts: 0 });
    expect(s.run({ main: 'good', npmDown: true })).toMatchObject({ status: 1, head: 'old', installs: 2, restarts: 0 });
    expect(s.run({ main: 'good' })).toMatchObject({ status: 0, head: 'good', installs: 1, restarts: 1 });
    expect(s.run({ main: 'good' })).toMatchObject({ status: 0, installs: 0, restarts: 0 });
  });

  it('installs again after a failed way back, also when main is the running commit again', () => {
    const s = server();
    s.run({ main: 'bad', broken: 'bad', npmDown: true });
    expect(s.run({ main: 'old' })).toMatchObject({ status: 0, head: 'old', installs: 1, restarts: 1 });
    expect(s.run({ main: 'old' })).toMatchObject({ status: 0, installs: 0, restarts: 0 });
  });

  it('runs from a copy with a name nobody can guess, and cleans it up', () => {
    const s = server();
    const before = existsSync('/tmp/og-bot-update.sh');
    s.run({ main: 'good' });
    expect(existsSync('/tmp/og-bot-update.sh')).toBe(before);
    expect(readFileSync(SCRIPT, 'utf8')).not.toContain('/tmp/og-bot-update.sh');
    expect(readdirSync(join(s.dir, 'tmp'))).toEqual([]);
  });
});
