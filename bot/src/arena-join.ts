/**
 * Each day's top arena builds join their league as opponents (owner, 2026-12-29: "we need to add top user builds from each day
 * as some of the new meta competitors"): one pull request to data/arena_builds.yaml, kept up to date every day until it's merged.
 */
import { type GitHub, notThere } from './github';
import type { RunPuzzle } from './puzzle-runner';
import type { Store } from './store';

const FILE = 'data/arena_builds.yaml';
const WAITING = 'puzzle:arena-waiting';
const PR = 'puzzle:arena-pr';

/** A top build that isn't in the simulator yet. */
interface TopBuild {
  code: string;
  by: string;
  user_id: string;
}
interface OpenPull {
  number: number;
  branch: string;
  /** The file on main when the branch was made. */
  sha: string | null;
}

type JoinResult = { state: 'nothing' | 'later' } | { state: 'open'; count: number };

const read = <T>(store: Store, key: string): T | null => {
  const v = store.get(key);
  return v ? (JSON.parse(v) as T) : null;
};

/** `add`: yesterday's top builds. 'later' = this server doesn't have main's newest data yet. */
export async function joinTopBuilds(d: { store: Store; gh: GitHub; run: RunPuzzle; base: string }, add: readonly TopBuild[], today: string, now: number): Promise<JoinResult> {
  const { store, gh } = d;
  let open = read<OpenPull>(store, PR);
  if (open) {
    // Merged = they're in; closed without merging = the owner doesn't want them.
    const pr = await gh.pull(open.number).catch((e) => {
      if (notThere(e)) return null;
      throw e;
    });
    // Gone from GitHub says nothing about what the owner wants: the builds go into a new one.
    if (!pr) open = null;
    else if (pr.state !== 'open') {
      open = null;
      store.set(PR, '');
      store.set(WAITING, '');
    }
  }
  const known = read<TopBuild[]>(store, WAITING) ?? [];
  const waiting = [...known, ...add.filter((b) => !known.some((k) => k.code === b.code))];
  if (!waiting.length) return { state: 'nothing' };
  store.set(WAITING, JSON.stringify(waiting));

  const main = await gh.readFile(FILE, d.base);
  const from = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const r = await d.run({ arenaJoin: { today, from, players: waiting.map(({ code, by }) => ({ code, by })) }, seedBase: 0, fights: 0 });
  const joined = r.ok ? r.joined : undefined;
  if (!joined) throw new Error('the new league table could not be worked out');
  if (joined.before !== main?.text) return { state: 'later' };
  if (!joined.builds.length) {
    // None was strong or new enough. An open pull request can't get here: its builds are among them.
    store.set(WAITING, '');
    return { state: 'nothing' };
  }
  const title = 'Arena: top player builds join their league';
  const body = [
    '## What',
    `The best builds players sent in for the daily arena puzzles, as new opponents from ${from} on. The bot updates this every day until it's merged; closing it drops these builds.`,
    '',
    ...joined.builds.map((b) => `- **${b.league}**: ${b.name}, by ${b.by.replace(/[\\`*_[\]<>@#|~]/g, '')} (rating ${b.rating})`),
    '',
    '## Patch notes',
    '```text',
    '```',
  ].join('\n');
  // Main's file changed since: a new pull request in place of the old one, so the two never clash.
  const old = open && open.sha !== main.sha ? open : null;
  if (old) open = null;
  if (!open) {
    const branch = `bot/arena-builds-${today}-${now % 100000}`;
    await gh.createBranch(branch, await gh.headSha());
    await gh.writeFile(FILE, branch, joined.after, main.sha, title);
    const pr = await gh.openPull(branch, title, body);
    store.set(PR, JSON.stringify({ number: pr.number, branch, sha: main.sha } satisfies OpenPull));
    if (old) await gh.closePull(old.number);
    return { state: 'open', count: joined.builds.length };
  }
  const there = await gh.readFile(FILE, open.branch);
  if (there?.text !== joined.after) await gh.writeFile(FILE, open.branch, joined.after, there?.sha ?? null, title);
  await gh.updatePullBody(open.number, body);
  return { state: 'open', count: joined.builds.length };
}
