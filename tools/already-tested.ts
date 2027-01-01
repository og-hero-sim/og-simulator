/**
 * Did every test already pass on exactly these files? Then the deploy doesn't run them a second time.
 *
 * A merge into main often has the same files as the branch that was merged (main had nothing newer), and check.yml
 * tested those when the branch was pushed. Same files = the same git tree. Anything unclear counts as "no": the deploy
 * then runs the tests itself.
 *
 *   node tools/already-tested.ts     prints true or false (needs GITHUB_REPOSITORY, GITHUB_TOKEN and the git history)
 */
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

interface Commit { sha: string; tree: string }
interface Job { name: string; conclusion: string | null }
/** Reads a path of the repository's GitHub API. */
type Get = (path: string) => Promise<any>;

/** Of the commits, those with the same files as the first one (itself included). */
export const sameFiles = (commits: readonly Commit[]): string[] => commits.filter((c) => c.tree === commits[0]!.tree).map((c) => c.sha);

/** The machines the tests are split over (matrix.part in .github/workflows/tests.yml). */
export const PARTS = 8;

/** Whether the jobs of a check.yml run say that all tests passed: both kinds ran, and each of them succeeded. */
export function allPassed(jobs: readonly Job[]): boolean {
  const tests = jobs.filter((j) => j.name.startsWith('tests / '));
  const ran = (kind: string) => tests.filter((j) => j.name.startsWith(`tests / ${kind}`)).length;
  return ran('part') === PARTS && ran('rust') === 1 && tests.every((j) => j.conclusion === 'success');
}

/** Only runs of pushes count: a fork can't make those. */
export async function alreadyTested(commits: readonly Commit[], get: Get): Promise<boolean> {
  for (const sha of sameFiles(commits)) {
    const { workflow_runs: runs } = await get(`actions/workflows/check.yml/runs?event=push&head_sha=${sha}`);
    for (const run of runs) if (allPassed((await get(`actions/runs/${run.id}/jobs?per_page=100`)).jobs)) return true;
  }
  return false;
}

/** HEAD and its parents. */
const headAndParents = (): Commit[] => {
  const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  return git('log', '-1', '--format=%H %P').split(' ').map((sha) => ({ sha, tree: git('rev-parse', `${sha}^{tree}`) }));
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const get: Get = async (path) => {
    const r = await fetch(`https://api.github.com/repos/${process.env.GITHUB_REPOSITORY}/${path}`, {
      headers: { authorization: `Bearer ${process.env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json' },
    });
    if (!r.ok) throw new Error(`GitHub answered ${r.status} for ${path}`);
    return r.json();
  };
  console.log(
    await alreadyTested(headAndParents(), get).catch((e: Error) => {
      console.error(`Can't tell, so the tests run again: ${e.message}`);
      return false;
    }),
  );
}
