/** The evening draw of the next day's arena puzzles (owner, 2026-12-31). */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { encodeArena } from '../../src/engine/arena/code';
import { type LadderFile, readLadder } from '../../src/engine/arena/ladder';
import { arenaRules, fromArenaBuild } from '../../src/engine/arena/league';
import { encodeLeagueBuild } from '../../src/engine/arena/code';
import { arenaPuzzle } from '../../src/engine/arena/puzzle';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { loadConfig } from '../src/config';
import { Ladder } from '../src/ladder';
import { ladderCommand } from '../src/ladder-discord';
import { type LadderJob, runLadderJob } from '../src/ladder-job';
import type { Job } from '../src/puzzle-job';
import { runJob } from '../src/puzzle-job';
import { type RunPuzzle, withDraws } from '../src/puzzle-runner';
import { Store } from '../src/store';

const DATA = join(__dirname, '../../data');
const { data: real } = loadGameDataFromDir(DATA);
const data = { ...real, arena: { ...real.arena!, rules: { ...arenaRules(real), coins_most: { without: 999, by_stars: [999] }, same_build_pct: 100 } } };
const codes = data.arena_builds.filter((b) => b.league === 'master').slice(0, 8).map((b) => encodeLeagueBuild('master', fromArenaBuild(b)));
const at = (t: string) => Date.parse(`2027-01-04T${t}:00Z`);
const DAY = '2027-01-05';

function setup(o: { store?: Store; builds?: number; github?: boolean; fail?: boolean; glitch?: string } = {}) {
  const store = o.store ?? new Store();
  const jobs: LadderJob[] = [];
  const files: LadderFile[] = [];
  const told: string[] = [];
  const clock = { now: at('09:00') };
  const ladder = new Ladder({
    cfg: { ...loadConfig().ladder, fights_min: 2, fights: 4 }, data, store, rules: { fights: 'r', facts: 'p' },
    runner: {
      stop: () => {},
      run: async (job) => {
        jobs.push(job);
        if (job.kind === 'facts') return { facts: { damage: ['Spike'], kinds: [], cost: 1, max: 1, achievable: 1 } };
        if (job.kind === 'check') return { fine: true };
        if (job.league && o.glitch && [job.a, job.b].includes(o.glitch)) return { glitch: { code: o.glitch, items: ['Frost Spirit'] } };
        return o.fail && job.league ? { error: 'no' } : { won: codes.indexOf(job.a) < codes.indexOf(job.b) ? 3 : 1, fights: 4 };
      },
    },
    github: o.github === false ? null : { publishFile: async (_b, _p, text) => void files.push(readLadder(JSON.parse(text))!) },
    tell: async (t) => void told.push(t),
    problem: () => {},
    now: () => clock.now,
  });
  if (!o.store) ladder.add(codes.slice(0, o.builds ?? 8).map((code) => ({ league: 'master', code })), 'boss');
  const drawing = () => jobs.filter((j) => j.kind === 'pair' && j.league);
  const run = async (t: string) => ((clock.now = at(t)), await ladder.work(), await ladder.publish());
  return { ladder, store, files, drawing, run, told };
}

describe("the draw of tomorrow's arena puzzles", () => {
  it('waits for the evening, fights the class once with the league account, and never changes the day after that', async () => {
    const s = setup();
    await s.run('17:30');
    expect(s.drawing()).toHaveLength(0);
    // Diamond and Platinum have no builds: more could come in until 21:00.
    await s.run('18:30');
    expect(s.drawing()).toHaveLength(0);
    await s.run('21:00');
    expect(s.drawing()).toHaveLength(28);
    expect(s.drawing().every((j) => j.kind === 'pair' && j.league === 'master')).toBe(true);
    const days = s.files.at(-1)!.days!;
    expect(Object.keys(days)).toEqual([DAY]);
    expect(Object.keys(days[DAY]!)).toEqual(['master']);
    expect(days[DAY]!.master).toHaveLength(8);
    expect(codes.slice(0, 3)).toContain(days[DAY]!.master![0]!.code);
    s.ladder.remove(s.store.ladderBuilds()[0]!.id);
    await s.run('22:00');
    expect(s.drawing()).toHaveLength(28);
    expect(s.files.at(-1)!.days).toEqual(days);
    expect(s.ladder.draws()).toEqual(days);
  });

  it('goes on after a restart, and a fight that keeps failing counts as even instead of stopping it', async () => {
    const s = setup();
    await s.run('10:00');
    let n = 0;
    const next = s.ladder.next.bind(s.ladder);
    (s.ladder as { next: () => unknown }).next = () => (n++ < 5 ? next() : null);
    await s.run('21:00');
    const again = setup({ store: s.store });
    await again.run('21:10');
    expect(s.drawing().length + again.drawing().length).toBe(28);
    expect(again.files.at(-1)!.days![DAY]!.master).toHaveLength(8);
    const bad = setup({ fail: true });
    await bad.run('10:00');
    await bad.run('21:00');
    expect(bad.files.at(-1)!.days![DAY]!.master!.every((b) => b.wins.every((w) => w === 50))).toBe(true);
  });

  it("a build that glitches with the league's account is left out of the puzzle, and stays on the ladder", async () => {
    const s = setup({ glitch: codes[2]! });
    await s.run('10:00');
    await s.run('21:00');
    const day = s.files.at(-1)!.days![DAY]!.master!;
    expect(day).toHaveLength(7);
    expect(day.map((b) => b.code)).not.toContain(codes[2]);
    // The other matchups keep their own results: the stronger one won 3 of 4.
    for (const [i, a] of day.entries()) for (const [j, b] of day.entries()) expect(a.wins[j]).toBe(i === j ? 50 : codes.indexOf(a.code) < codes.indexOf(b.code) ? 75 : 25);
    expect(s.told.filter((t) => /can't be in tomorrow's Master puzzle: Frost Spirit set/.test(t))).toHaveLength(1);
    expect(s.ladder.list()).toHaveLength(8);
  });

  it("isn't started minutes before the day, nor when nothing can be published, and a small class has no draw", async () => {
    const late = setup();
    await late.run('23:50');
    const quiet = setup({ github: false });
    await quiet.run('21:00');
    expect([late.drawing().length, quiet.drawing().length]).toEqual([0, 0]);
    const few = setup({ builds: 4 });
    await few.run('21:00');
    expect(few.files.at(-1)!.days).toEqual({ [DAY]: {} });
    expect(ladderCommand({ sub: 'status', opts: {} } as never, { ladder: few.ladder, data, who: 'boss', published: true }).join('\n')).toContain('Master 4, Diamond 0, Platinum 0');
  });

  it('the puzzle on Discord is the published one: only its day goes to the job, and the scorer plays it', async () => {
    const s = setup();
    await s.run('21:00');
    const jobs: Omit<Job, 'gameDataDir'>[] = [];
    const run: RunPuzzle = async (job) => (jobs.push(job), runJob(data, { ...job, gameDataDir: DATA }));
    const go = withDraws(run, () => ({ ...s.ladder.draws(), '2027-01-01': {} }));
    const p = arenaPuzzle(data, `arena-master-${DAY}`, s.ladder.draws())!;
    const facts = await go({ arenaDay: DAY, seedBase: 0, fights: 0 });
    expect(facts.ok && facts.leagues!.find((l) => l.league === 'master')!.target).toBe(p.target.name);
    const scored = await go({ code: `my build: ${encodeArena(p, p.target.entry)}`, seedBase: 5, fights: 0, fightsPct: 1 });
    expect(scored).toMatchObject({ ok: true, arena: { same: { league: p.target.name } } });
    expect(jobs.map((j) => Object.keys(j.draws!))).toEqual([[DAY], [DAY]]);
    await go({ seed: 'x-1', seedBase: 0, fights: 0 }).catch(() => {});
    expect(jobs.at(-1)!.draws).toBeUndefined();
  });

  it("a fight of the draw uses the league's HP and stars, not the build's own", async () => {
    const [a, b] = [codes[0]!, codes[1]!];
    const job = { kind: 'pair' as const, a, b, seed: 1, fightsMin: 40, fights: 40 };
    const inLeague = await runLadderJob(data, { ...job, league: 'master' });
    expect(inLeague).toMatchObject({ fights: 40 });
    // The same code read as a ladder build has HP and ATK from its gear; both can be asked for in one run.
    expect(await runLadderJob(data, job)).toMatchObject({ fights: 40 });
    expect(await runLadderJob(data, { ...job, league: 'master' })).toEqual(inLeague);
  });
});
