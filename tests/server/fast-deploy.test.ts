/** Fast deploys (owner, 2027-01-01: "I want to make deploy times faster"): tests in even parts, and not twice for the same files. */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { PARTS, allPassed, alreadyTested, sameFiles } from '../../tools/already-tested';
import { SCREENS } from '../../tools/ui-check/flows';
import { SLOW, inParts, secondsOf } from '../by-length';

const workflow = (name: string) => parse(readFileSync(`.github/workflows/${name}.yml`, 'utf8'));
const files = ['tests', 'bot/tests'].flatMap((d) => readdirSync(d, { recursive: true, encoding: 'utf8' }).filter((f) => /\.test\.tsx?$/.test(f)).map((f) => join(d, f).replaceAll('\\', '/')));

describe('the tests in parts', () => {
  const parts = inParts(files, workflow('tests').jobs.part.strategy.matrix.part.length);

  it('run every file exactly once, whatever order the files are found in', () => {
    expect(files.length).toBeGreaterThan(200);
    expect(parts.flat().sort()).toEqual([...files].sort());
    expect(inParts([...files].reverse(), parts.length)).toEqual(parts);
  });

  it('take about the same time', () => {
    const seconds = parts.map((p) => p.reduce((t, f) => t + secondsOf(f), 0));
    expect(Math.max(...seconds) - Math.min(...seconds)).toBeLessThanOrEqual(10);
  });

  it('know only slow files that exist (renamed or split one? change tests/by-length.ts too)', () => {
    expect(Object.keys(SLOW).filter((f) => !existsSync(f))).toEqual([]);
  });
});

describe('not testing the same files twice', () => {
  const ok = (name: string) => ({ name, conclusion: 'success' });
  const green = [ok('changes'), ...Array.from({ length: PARTS }, (_, i) => ok(`tests / part (${i + 1})`)), ok('tests / rust'), { name: 'ui (wide)', conclusion: 'failure' }];
  /** GitHub's answers: a run with these jobs for commit "branch". */
  const github = (jobs: object[]) => async (path: string) =>
    path.includes('/jobs') ? { jobs } : { workflow_runs: path.includes('head_sha=branch') ? [{ id: 7 }] : [] };
  const merge = (tree: string) => [{ sha: 'merge', tree: 'T' }, { sha: 'main', tree: 'M' }, { sha: 'branch', tree }];

  it('only a commit with the same files counts', async () => {
    expect(sameFiles(merge('T'))).toEqual(['merge', 'branch']);
    expect(await alreadyTested(merge('T'), github(green))).toBe(true);
    expect(await alreadyTested(merge('other'), github(green))).toBe(false);
  });

  it('only when every test part and the Rust tests passed', () => {
    expect(allPassed(green)).toBe(true);
    expect(allPassed([])).toBe(false);
    expect(allPassed([ok('changes'), ok('bot'), { name: 'tests', conclusion: 'skipped' }])).toBe(false); // a bot-only branch
    for (const conclusion of ['failure', 'cancelled', 'skipped', null]) expect(allPassed(green.map((j) => (j.name === 'tests / part (3)' ? { ...j, conclusion } : j))), String(conclusion)).toBe(false);
    for (const missing of ['tests / rust', 'tests / part (8)']) expect(allPassed(green.filter((j) => j.name !== missing)), missing).toBe(false);
  });

  it('looks for the names the workflows really use', () => {
    expect(Object.keys(workflow('tests').jobs)).toEqual(['part', 'rust']);
    expect(workflow('tests').jobs.part.strategy.matrix.part).toHaveLength(PARTS);
    for (const name of ['check', 'deploy']) expect(workflow(name).jobs.tests.uses).toBe('./.github/workflows/tests.yml');
  });

  it('never publishes unless the tests passed', () => {
    const { deploy, tests } = workflow('deploy').jobs;
    expect(deploy.needs).toEqual(['tested', 'tests', 'build']);
    expect(deploy.if).toBe("!cancelled() && needs.build.result == 'success' && (needs.tests.result == 'success' || (needs.tests.result == 'skipped' && needs.tested.outputs.already == 'true'))");
    // A newer push that fails must not have cancelled an older one that passed.
    expect(workflow('deploy').concurrency['cancel-in-progress']).toBe(false);
    expect(tests.if).toBe("needs.tested.outputs.already != 'true'");
  });
});

it('the browser check covers every screen size', () => {
  expect(workflow('check').jobs.ui.strategy.matrix.screen).toEqual(SCREENS.map((s) => s.name));
});
