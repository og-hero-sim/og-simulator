/** The build ladder (owner, 2026-12-30: "each build fights each other some 50 to 100 times on the server", "only let me or other admins input builds"). */
import { join } from 'node:path';
import { parse, stringify } from 'yaml';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { describe, expect, it, vi } from 'vitest';
import { encodeEntry, encodeLeagueBuild } from '../../src/engine/arena/code';
import { decodeOwnBuild } from '../../src/engine/arena/account';
import { askFirst, realismOf, tooDear } from '../../src/engine/arena/realism';
import { kindsOf } from '../../src/engine/arena/kinds';
import { ladderBuilds, readLadder } from '../../src/engine/arena/ladder';
import { fromArenaBuild, leagueList, limitsOf, sideOf } from '../../src/engine/arena/league';
import { winShare } from '../../src/engine/arena/puzzle';
import { loadoutOf } from '../../src/engine/arena/league';
import { HARDLY_EVER, TOO_DEAR } from '../../tests/arena-price-codes';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { puzzleBuildCode } from '../../src/ui/state/puzzleCodes';
import { COMMANDS } from '../src/commands';
import { loadConfig } from '../src/config';
import { Bot } from '../src/discord';
import { GitHub } from '../src/github';
import { Ladder, pairSeed } from '../src/ladder';
import { readBuildCode } from '../../src/ui/state/puzzleCodes';
import { ladderCommand, ownList, suggestLadder } from '../src/ladder-discord';
import { type LadderAnswer, type LadderJob, runLadderJob } from '../src/ladder-job';
import { ladderRules } from '../src/ladder-rules';
import { ladderRunner } from '../src/ladder-runner';
import { Store } from '../src/store';

const DATA = join(__dirname, '../../data');
const { data: real } = loadGameDataFromDir(DATA);
/** Any price can join: only the test about prices uses the real rules. */
const data = { ...real, arena: { ...real.arena!, rules: { ...real.arena!.rules, coins_most: { without: 999, by_stars: [999] }, ask_below_pct: 0 } } };
const cfg = { ...loadConfig().ladder, fights_min: 2, fights: 4, cpu_pct: 100 };
const master = data.arena_builds.filter((b) => b.league === 'master');
const written = master.map((b) => encodeLeagueBuild('master', fromArenaBuild(b)));
/** The way the ladder writes them. */
const codes = written.map((c) => (readBuildCode(data, c) as { code: string }).code);
const ENTRY = fromArenaBuild(master[0]!);

const FACTS: LadderAnswer = { facts: { damage: ['Spike', 'Burn'], kinds: ['spike', 'stall'], cost: 100, max: 80, achievable: 80 } };

/** A ladder whose fights are made up: `strength` by code, the stronger wins 3 of 4. */
const MORNING = Date.parse('2027-01-10T09:00:00Z');
function setup(o: { now?: () => number; store?: Store; rules?: string; run?: (job: LadderJob) => Promise<LadderAnswer>; github?: boolean } = {}) {
  const store = o.store ?? new Store();
  const told: string[] = [];
  const pings: string[][] = [];
  const problems: string[] = [];
  const jobs: LadderJob[] = [];
  const files: { branch: string; path: string; text: string }[] = [];
  const strength = (c: string) => codes.length - codes.indexOf(c);
  const run = async (job: LadderJob): Promise<LadderAnswer> => {
    jobs.push(job);
    if (o.run) return o.run(job);
    if (job.kind === 'facts') return FACTS;
    if (job.kind === 'check') return { fine: true };
    return { won: strength(job.a) > strength(job.b) ? 3 : 1, fights: 4 };
  };
  const stop = vi.fn();
  const ladder = new Ladder({
    cfg, data, store, now: o.now ?? (() => MORNING), rules: { fights: o.rules ?? 'r1', facts: 'p1' },
    runner: { run, stop },
    github: o.github === false ? null : { publishFile: async (branch, path, text) => void files.push({ branch, path, text }) },
    tell: async (t, ping) => (pings.push(ping ?? []), told.push(t)),
    problem: (w, e) => void problems.push(`${w}: ${(e as Error).message}`),
  });
  const add = (n: number, from = 0) => ladder.add(codes.slice(from, from + n).map((code) => ({ league: 'master', code })), 'boss');
  return { ladder, store, told, pings, problems, jobs, files, stop, add };
}
/** 4 Frost Spirits ("On Inflicting 35 Freeze: Attack"), each among Ice Gloves. */
const FROST = 'OGC1.master.8z-505050505050-11-454-01-55555.0b3-05x03j-00r00r-07u07u--0c90bd0em-09h018-07e00007e40007e03207e43209102109142109122109152109112109162105x30007u10007u50003j72000r71000r700091330091340-0b50b609r09r09r-0ea0b4';
const pairs = (jobs: LadderJob[]) => jobs.filter((j) => j.kind === 'pair').length;

describe('the build ladder', () => {
  it('fights every pair once, ranks them, says so once and publishes one file the site can read', async () => {
    const s = setup();
    s.add(5);
    await s.ladder.work();
    expect(pairs(s.jobs)).toBe(10);
    const m = s.ladder.standing();
    expect(m).toMatchObject({ waiting: [], left: 0 });
    expect(m.ranked.map((x) => x.row.code)).toEqual(codes.slice(0, 5));
    expect(m.ranked[0]!.wins).toEqual([50, 75, 75, 75, 75]);
    expect(s.told).toHaveLength(1);
    expect(s.told[0]).toContain('number 1 of 5');
    await s.ladder.publish();
    await s.ladder.publish();
    expect(s.files).toHaveLength(1);
    expect(s.files[0]).toMatchObject({ branch: 'ladder-data', path: 'ladder.json' });
    expect(s.files[0]!.text).not.toContain('boss');
    const file = readLadder(JSON.parse(s.files[0]!.text))!;
    expect(ladderBuilds(data, file).map((b) => b.code)).toEqual(codes.slice(0, 5));
    expect(s.stop).toHaveBeenCalled();
    expect(s.problems).toEqual([]);
  });

  it("doesn't work out the ratings again to publish when nothing happened", async () => {
    const s = setup();
    s.add(3);
    await s.ladder.work();
    await s.ladder.publish();
    const standing = vi.spyOn(s.ladder, 'standing');
    await s.ladder.publish();
    expect(standing).not.toHaveBeenCalled();
    s.add(1, 3);
    await s.ladder.publish();
    expect(s.files).toHaveLength(2);
  });

  it("a new build only fights the new matchups, waits until it has fought everyone, and then moves everyone's rating", async () => {
    let hold = false;
    const s = setup({ run: async (job) => (job.kind === 'facts' ? { facts: { damage: ['Spike'], kinds: [], cost: 1, max: 1, achievable: 1 } } : hold && job.kind === 'pair' && job.b === codes[3] && job.a === codes[2] ? { error: 'not now' } : { won: job.kind === 'pair' && job.a === codes[0] ? 4 : 1, fights: 4 }) });
    s.add(3);
    await s.ladder.work();
    const before = s.ladder.standing().ranked.map((x) => x.rating);
    s.jobs.length = 0;
    hold = true;
    s.add(1, 3);
    await s.ladder.work();
    // Two matchups done, the third given up after 3 tries: the others stay as they were.
    expect(pairs(s.jobs)).toBe(5);
    expect(s.problems).toHaveLength(3);
    const m = s.ladder.standing();
    expect(m).toMatchObject({ left: 1 });
    expect(m.waiting).toHaveLength(1);
    expect(m.ranked.map((x) => x.rating)).toEqual(before);
    // The bot starts again: it goes on with the missing matchup alone.
    const again = setup({ store: s.store });
    await again.ladder.work();
    expect(pairs(again.jobs)).toBe(1);
    expect(again.ladder.standing().ranked).toHaveLength(4);
    expect(again.ladder.standing().ranked.map((x) => x.rating)).not.toEqual(before);
  });

  it('after an update that changes fights it fights everything again and shows the old results meanwhile', async () => {
    const s = setup();
    s.add(4);
    await s.ladder.work();
    const next = setup({ store: s.store, rules: 'r2' });
    expect(next.ladder.standing()).toMatchObject({ left: 6, waiting: [] });
    expect(next.ladder.standing().ranked).toHaveLength(4);
    next.add(1, 4);
    await next.ladder.work();
    // The new build goes first.
    const order = next.jobs.filter((j) => j.kind === 'pair').map((j) => j.b === codes[4]);
    expect(order).toEqual([...Array(4).fill(true), ...Array(6).fill(false)]);
    expect(next.told.filter((t) => t.includes('the new builds have fought'))).toHaveLength(1); // only about the new one
  });

  it('tells Discord and the site when everything is calculated again after an update, and when it\'s done (the owner, 2027-01-01)', async () => {
    const s = setup();
    s.add(4);
    await s.ladder.work();
    expect(s.told.join()).not.toContain('calculating');
    // The update turns the order around; the bot stops in the middle and starts again.
    let fought = 0;
    const turned = async (job: LadderJob): Promise<LadderAnswer> => {
      if (job.kind !== 'pair') return FACTS;
      if (++fought > 2) return { error: 'the bot stops' };
      return { won: codes.indexOf(job.a) < codes.indexOf(job.b) ? 1 : 3, fights: 4 };
    };
    const half = setup({ store: s.store, rules: 'r2', run: turned });
    await half.ladder.publish();
    expect(readLadder(JSON.parse(half.files[0]!.text))).toMatchObject({ left: 6, again: 6, waiting: 0 });
    await half.ladder.work();
    expect(half.told).toHaveLength(1);
    expect(half.told[0]).toMatch(/calculating again, because an update changed the fights\. 6 matchups/);
    fought = -99;
    const rest = setup({ store: s.store, rules: 'r2', run: turned });
    await rest.ladder.work();
    expect(rest.told).toHaveLength(1);
    expect(rest.told[0]).toMatch(/done calculating, all 4 builds have fought again[^]*\n1\. \*\*[^\n]*was 4\)[^]*\n4\. [^\n]*was 1\)/);
    // The site stops saying it at the same time.
    const last = JSON.parse(rest.files.at(-1)!.text);
    expect(last).toMatchObject({ left: 0 });
    expect(last).not.toHaveProperty('again');
    await rest.ladder.work();
    expect(rest.told).toHaveLength(1);
    // Another update, and one that is taken back before anything is fought: nothing is left to say.
    const third = setup({ store: s.store, rules: 'r3', run: async () => ({ error: 'the bot stops' }) });
    await third.ladder.work();
    const back = setup({ store: s.store, rules: 'r2' });
    await back.ladder.work();
    expect(back.told).toEqual([]);
  });

  it('gives two builds of a hero different names, and never saves a fight of a build that was taken out', async () => {
    const s = setup();
    s.add(master.length);
    await s.ladder.work();
    const names = s.ladder.list().map((r) => s.ladder.title(r));
    expect(new Set(names).size).toBe(names.length);
    const [a, b] = s.ladder.list();
    s.ladder.remove(a!.id);
    s.store.saveLadderPair({ a: a!.id, b: b!.id, won: 1, fights: 2, rules: 'r1' });
    expect(s.store.ladderPairs().some((p) => p.a === a!.id || p.b === a!.id)).toBe(false);
    expect(s.ladder.standing()).toMatchObject({ left: 0 });
  });

  describe('a glitchy build (owner, 2026-12-31: "just stop, remove, and report to the submitting")', () => {
    const [good, bad, other] = codes as [string, string, string];
    const with3 = (run: (job: LadderJob) => LadderAnswer | Promise<LadderAnswer>) => {
      const s = setup({ run: async (job) => run(job) });
      s.ladder.add([{ league: 'master', code: good }], '111');
      s.ladder.add([{ league: 'master', code: bad }], '222');
      s.ladder.add([{ league: 'master', code: other }], '333');
      return s;
    };
    const has = (job: LadderJob, code: string) => (job.kind === 'pair' ? job.a === code || job.b === code : job.code === code);
    const even: LadderAnswer = { won: 2, fights: 4 };
    const left = (s: ReturnType<typeof setup>) => s.ladder.list().map((r) => r.code);

    it('whose items loop goes at once, its adder is pinged with the reason, and the rest is fought', async () => {
      const s = with3((job) => (job.kind === 'facts' ? FACTS : has(job, bad) ? { glitch: { code: bad, items: ['Frost Spirit', 'Ice Gloves'] } } : even));
      await s.ladder.work();
      expect(left(s)).toEqual([good, other]);
      expect(s.ladder.standing()).toMatchObject({ waiting: [], left: 0 });
      expect(pairs(s.jobs)).toBe(2);
      expect(s.told[0]).toMatch(/^\*\*Build ladder\*\*: <@222>, I took out .*Frost Spirit and Ice Gloves set each other off without end/);
      expect(s.told[0]).toContain(`/ladder add codes:${bad}`);
      expect(s.pings[0]).toEqual(['222']);
      expect(s.problems).toEqual([]);
    });

    it('that crashes or gets stuck is found by trying each one on its own, without fighting the matchup again', async () => {
      const s = with3((job) => {
        if (job.kind === 'facts') return FACTS;
        if (has(job, bad)) throw new Error('no battle finished in 60 seconds');
        return job.kind === 'check' ? { fine: true } : even;
      });
      await s.ladder.work();
      expect(left(s)).toEqual([good, other]);
      expect(pairs(s.jobs)).toBe(2);
      expect(s.told[0]).toMatch(/<@222>.*its fights don't work \(no battle finished in 60 seconds\)/);
    });

    it('in a matchup that only fails together: tried twice, then the newer one goes', async () => {
      const s = with3((job) => (job.kind === 'facts' ? FACTS : job.kind === 'check' ? { fine: true } : has(job, good) && has(job, bad) ? { error: 'crash' } : even));
      await s.ladder.work();
      expect(left(s)).toEqual([good, other]);
      expect(pairs(s.jobs)).toBe(3);
    });

    it("isn't blamed when nothing can fight: then it's the server", async () => {
      const s = with3(() => ({ error: 'out of memory' }));
      await s.ladder.work();
      expect(left(s)).toEqual([good, bad, other]);
      expect(s.problems.length).toBeGreaterThan(0);
      expect(s.told).toEqual([]);
    });
  });

  it('a failed upload is tried again', async () => {
    const s = setup();
    s.add(2);
    let broken = true;
    const github = { publishFile: vi.fn(async () => { if (broken) throw new Error('GitHub is down'); }) };
    const l = new Ladder({ cfg, data, store: s.store, rules: { fights: 'r1', facts: 'p1' }, runner: { run: async () => ({ error: '' }), stop: () => {} }, github, tell: async () => {}, problem: () => {} });
    await l.publish();
    broken = false;
    await l.publish();
    await l.publish();
    expect(github.publishFile).toHaveBeenCalledTimes(2);
  });
});

describe('the fights', () => {
  it('are the regular arena fights, half from each side, and stop early only when every one had the same winner', async () => {
    const limits = limitsOf(data, 'master')!;
    const [a, b] = [0, 1].map((i) => sideOf(data, limits, fromArenaBuild(master[i]!)));
    const r = (await runLadderJob(data, { kind: 'pair', a: codes[0]!, b: codes[1]!, seed: 77, fightsMin: 12, fights: 12 })) as { won: number; fights: number };
    expect(r).toEqual({ won: Math.round(12 * winShare(data, loadoutOf(data, a!), a!, b!, 12, 77)), fights: 12 });
    const seen: number[] = [];
    for (let j = 1; j < 6; j++) {
      const x = (await runLadderJob(data, { kind: 'pair', a: codes[0]!, b: codes[j]!, seed: 5, fightsMin: 4, fights: 8 })) as { won: number; fights: number };
      expect(x.fights < 8 ? x.won === 0 || x.won === x.fights : x.fights === 8).toBe(true);
      seen.push(x.fights);
    }
    expect(Math.min(...seen)).toBeGreaterThanOrEqual(4);
    // Written the ladder's way it's still the same build.
    const i = written.findIndex((c, k) => c !== codes[k]);
    const j = i ? 0 : 1;
    expect(i).toBeGreaterThanOrEqual(0);
    const fight = (a: string) => runLadderJob(data, { kind: 'pair', a, b: codes[j]!, seed: 9, fightsMin: 16, fights: 16 });
    expect(await fight(written[i]!)).toEqual(await fight(codes[i]!));
    expect(pairSeed('a', 'b')).not.toBe(pairSeed('a', 'c'));
  }, 60000);

  it('run in a program of their own, which goes away afterwards', async () => {
    const runner = ladderRunner(DATA, 100, { execArgv: ['--import', 'tsx'] });
    const facts = await runner.run({ kind: 'facts', code: codes[0]! });
    expect(facts).toMatchObject({ facts: { cost: expect.any(Number), achievable: expect.any(Number) } });
    expect(await runner.run({ kind: 'pair', a: codes[0]!, b: codes[1]!, seed: 1, fightsMin: 2, fights: 2 })).toMatchObject({ fights: 2 });
    expect(await runner.run({ kind: 'check', code: codes[0]! })).toEqual({ fine: true });
    expect(await runner.run({ kind: 'pair', a: 'OGL1.master.nonsense', b: codes[1]!, seed: 1, fightsMin: 2, fights: 2 })).toHaveProperty('error');
    runner.stop();
  }, 60000);

  it('are stopped when no battle finishes for too long', async () => {
    const slow = ladderRunner(DATA, 100, { stuckMs: 1, execArgv: ['--import', 'tsx'] });
    await expect(slow.run({ kind: 'pair', a: codes[0]!, b: codes[1]!, seed: 1, fightsMin: 2, fights: 2 })).rejects.toThrow(/no battle finished/);
  });

  it('of a real endless loop say whose it is: the Frost Spirit build that crashed the ladder on 2026-12-31', async () => {
    const sick = await runLadderJob(data, { kind: 'check', code: FROST });
    expect(sick).toMatchObject({ glitch: { code: FROST, items: expect.arrayContaining(['Frost Spirit']) } });
    // Against another build it's blamed too, whichever of the two sides it's on.
    const own = ownList(data).find((b) => b.name === 'Meow Mage: Blizzard')!.code;
    for (const [a, b] of [[FROST, own], [own, FROST]] as const) expect(await runLadderJob(data, { kind: 'pair', a, b, seed: 1, fightsMin: 100, fights: 100 })).toMatchObject({ glitch: { code: FROST } });
  }, 60000);

  it('tell what kind of build it is: what deals its damage, what holds the enemy back, and how it wins', () => {
    const kinds = (name: string) => {
      const { league, limits, entry } = decodeOwnBuild(data, ownList(data).find((b) => b.name === name)!.code)!;
      return kindsOf(data, limits, entry, data.arena_builds.filter((b) => b.league === league).slice(0, 5).map(fromArenaBuild));
    };
    expect(kinds('Rose: Execute (Maxed)')).toEqual(['burn', 'spike', 'execute']);
    expect(kinds('Raven: Burn (Maxed)')).toEqual(['burn']);
    expect(kinds('Rebecca: Broom Stall (Maxed)')).toEqual(['spike', 'weapon', 'stall']);
    expect(kinds('Spark: Stun Chain (Maxed)')).toEqual(expect.arrayContaining(['spell', 'stun']));
    expect(kinds('Lua: Fairy Fountain (Maxed)')).toEqual(expect.arrayContaining(['creature', 'stall']));
    // Bleed is how the enemy takes damage, not what a build deals it with.
    expect(kinds('Rose: Spiral Spear + Spike')).not.toContain('bleed');
  }, 60000);

  it('count as new only when the data or code behind them changes', () => {
    const now = ladderRules(DATA);
    const dir = mkdtempSync(join(tmpdir(), 'ladder-'));
    cpSync(DATA, dir, { recursive: true, filter: (f) => !/data\/(images|assets)/.test(f) });
    expect(ladderRules(dir)).toEqual(now);
    writeFileSync(join(dir, 'arena_builds.yaml'), 'builds: []');
    expect(ladderRules(dir)).toEqual(now);
    writeFileSync(join(dir, 'statuses.yaml'), stringify([]));
    expect(ladderRules(dir).fights).not.toBe(now.fights);
    // Names, kinds and prices come out of fights too.
    expect(ladderRules(dir).facts).not.toBe(now.facts);
  });
});

describe('/ladder', () => {
  const run = (s: ReturnType<typeof setup>, sub: string, opts: Record<string, string> = {}) => ladderCommand({ name: 'ladder', sub, opts }, { ladder: s.ladder, data, who: 'boss', published: true }).join('\n');

  it("takes the Puzzle page's codes and links and normal build codes, several at once, and says what's wrong with the rest", () => {
    const s = setup();
    const limits = limitsOf(data, 'master')!;
    const { profile, layout } = sideOf(data, limits, fromArenaBuild(master[2]!));
    const parts = { build: true, gear: true, pets: true, skins: true, battle: false } as never;
    const regular = puzzleBuildCode('mine', profile, layout, parts, true);
    const text = run(s, 'add', { codes: [`https://example.org/#puzzle=${codes[0]}`, `OGA1.arena-master-2026-12-30.abc.${encodeEntry(fromArenaBuild(master[1]!))}`, regular, codes[0]!, 'hello'].join(' '), player: '@everyone *X*' });
    expect(text).toContain('Added 3 builds');
    expect(text).toContain("Code 5 didn't work");
    expect(text).not.toMatch(/@everyone|\*X\*/);
    expect(s.ladder.list().map((r) => r.code)).toEqual(codes.slice(0, 3));
    expect(run(s, 'add', { codes: codes[0]! })).toContain('Already there');
    expect(readBuildCode(data, puzzleBuildCode('mine', profile, layout, parts, false))).toMatchObject({ ok: false, why: expect.stringContaining('profile') });
    expect(readBuildCode(data, encodeLeagueBuild('random', ENTRY)).ok).toBe(false);
    // Nothing in a code gives a build more than its league has.
    const all = [...ENTRY.gear.rings, ...ENTRY.gear.gloves, ENTRY.gear.weapon!, ENTRY.gear.shield!];
    expect(readBuildCode(data, encodeLeagueBuild('platinum', { ...ENTRY, mythic: all })).ok).toBe(false);
  });

  // The owner, 2026-12-30: "if its below 5% add a confirm before adding and if the coin cost is impossible ... block that shit. we just allowed a 211 coin mage build".
  it('refuses builds no run can pay for, asks about ones hardly any run gets, and says the price of the others', () => {
    const s = setup();
    const add = (opts: Record<string, string>) => ladderCommand({ name: 'ladder', sub: 'add', opts }, { ladder: s.ladder, data: real, who: 'boss', published: true }).join('\n');
    const all = real.arena_builds.filter((x) => !x.gone).map((x) => decodeOwnBuild(real, (readBuildCode(real, encodeLeagueBuild(x.league, fromArenaBuild(x))) as { code: string }).code)!);
    const dear = decodeOwnBuild(real, TOO_DEAR)!;
    const low = decodeOwnBuild(real, HARDLY_EVER)!;
    const fine = all.find((x) => !askFirst(real, realismOf(real, x.limits, x.entry)))!;
    expect(add({ codes: dear.code, sure: 'yes' })).toMatch(/Nothing was added\.\n- The code isn't added: it costs \d+ coins/);
    const asked = add({ codes: low.code, name: 'Mine' });
    expect(asked).toMatch(/Nothing was added[^]*Are you sure\?[^]*realistic score [0-4]%/);
    expect(asked).toContain(`/ladder add codes:${low.code} sure:yes name:Mine`);
    expect(s.ladder.list()).toEqual([]);
    expect(add({ codes: low.code, name: 'Mine', sure: 'yes' })).toContain('Added 1 build');
    expect(add({ codes: `${fine.code} ${dear.code}` })).toMatch(/Added 1 build[^]*% achievable, realistic score \d+%[^]*Code 2 isn't added/);
    // The leagues' own builds can all be paid for; with half the coins some can't.
    const { coins_most: most } = real.arena!.rules;
    const poor = { ...real, arena: { ...real.arena!, rules: { ...real.arena!.rules, coins_most: { without: 60, by_stars: most.by_stars.map((c) => Math.round(c / 2)) } } } };
    const left = all.filter((x) => tooDear(poor, x.limits, x.entry)).length;
    expect(left).toBeGreaterThan(0);
    const text = ladderCommand({ name: 'ladder', sub: 'puzzle-builds', opts: {} }, { ladder: s.ladder, data: poor, who: 'boss', published: true }).join('\n');
    expect(text).toContain(`Left out ${left} that cost more coins`);
  });

  it('names one build, adds a whole league, takes one out with the way back, and shows the ranking', async () => {
    const s = setup();
    run(s, 'add', { codes: codes[0]!, name: 'My Rose', player: 'Yara' });
    expect(run(s, 'puzzle-builds', { league: 'master' })).toContain(`Added ${codes.length - 1} puzzle builds. 1 were there already.`);
    await s.ladder.work();
    expect(run(s, 'status')).toMatch(/: \d+ ranked\n1\. .*My Rose \(6 Mythic\), by Yara: \d+/);
    const [pick] = suggestLadder(s.ladder, 'my rose');
    expect(run(s, 'remove', { build: pick!.value })).toContain(`codes:${codes[0]}`);
    expect(suggestLadder(s.ladder, 'yara')).toEqual([]);
    expect(suggestLadder(s.ladder, '').length).toBeLessThanOrEqual(25);
  });

  it('finds every build to take out, also past the 25 Discord shows (owner, 2027-01-02)', async () => {
    const s = setup();
    const many = data.arena_builds.filter((b) => !b.gone).slice(0, 40).map((b) => (readBuildCode(data, encodeLeagueBuild(b.league, fromArenaBuild(b))) as { code: string }).code);
    const { added } = s.ladder.add([...new Set(many)].map((code) => ({ league: 'master', code })), 'boss');
    expect(added.length).toBeGreaterThan(30);
    await s.ladder.work();
    // One that hasn't fought yet, and one whose code doesn't fit the rules any more.
    s.ladder.add([{ league: 'master', code: FROST, name: 'Fresh one' }], 'boss');
    s.store.addLadderBuild({ league: 'master', code: 'OGC1.x', name: 'Old one', player: null, added_by: 'boss' }, 1);
    const all = s.ladder.list();
    const first = suggestLadder(s.ladder, '');
    expect(first).toHaveLength(25);
    expect(first.every((x) => x.name.length <= 100 && x.value.length <= 100)).toBe(true);
    expect(first[24]!.name).toContain(`${all.length - 24} more`);
    // Each place finds its one build, and those without a place are found by name.
    const ranked = s.ladder.standing().ranked.map((x) => x.row.id);
    const only = (typed: string) => {
      const hits = suggestLadder(s.ladder, typed);
      expect(hits, typed).toHaveLength(1);
      return hits[0]!;
    };
    ranked.forEach((id, i) => expect(only(`#${i + 1}`).value).toBe(`build:${id}`));
    expect(only('fresh one').name).toMatch(/^New: /);
    const old = only('old one');
    expect(old.name).toMatch(/^Off the site: /);
    expect(ranked).toHaveLength(all.length - 2);
    // The last line, and text that wasn't picked, take nothing out and show the builds.
    const list = run(s, 'remove', { build: first[24]!.value });
    expect(list.match(/^- /gm)).toHaveLength(all.length);
    expect(run(s, 'remove', { build: '#3' })).toMatch(/Nothing was taken out[^]*\n- #3 [^\n]*$/);
    expect(run(s, 'remove', { build: String(all[0]!.id) })).toContain('Nothing was taken out');
    expect(s.ladder.list()).toHaveLength(all.length);
    expect(run(s, 'remove', { build: old.value })).toContain('Took out');
    expect(s.ladder.list()).toHaveLength(all.length - 1);
  });

  it('renames a build that was picked, and without a name gives back the one it would have got by itself (owner, 2027-01-02: "Yes allow that")', async () => {
    const s = setup();
    s.ladder.add([{ league: 'master', code: codes[0]!, name: 'First', player: 'Yara' }, { league: 'master', code: codes[1]! }], 'boss');
    await s.ladder.work();
    const [pick] = suggestLadder(s.ladder, 'first');
    const name = () => s.ladder.list()[0]!.name;
    expect(run(s, 'rename', { build: 'first', name: 'Other' })).toMatch(/^Nothing was renamed\. These fit "first"/);
    expect(run(s, 'rename', { build: 'build:999', name: 'Other' })).toContain('Nothing was renamed');
    expect(name()).toBe('First');
    const said = run(s, 'rename', { build: pick!.value, name: ' *Execute* Rose ' });
    expect(said).toMatch(/^Renamed .*First \(.* to \*\*.*Execute Rose \(.*, by Yara\*\*/);
    expect(said).toContain('with the name `First`');
    expect(name()).toBe('Execute Rose');
    // The site gets it with the next results, and nothing is fought again.
    expect(s.ladder.next()).toBeNull();
    await s.ladder.publish();
    expect(JSON.parse(s.files.at(-1)!.text).builds.map((b: { name: string }) => b.name)).toContain('Execute Rose');
    run(s, 'rename', { build: pick!.value });
    expect(name()).toMatch(/^Spike/);
  });

  it('gets the builds that come with the bot once each: one that was taken out stays out', async () => {
    const own = ownList(data);
    // Every one can still be built, under its own name, and none is written in two ways.
    const file = parse(readFileSync(join(__dirname, '../ladder-builds.yaml'), 'utf8')) as { name: string; code: string }[];
    expect(own.map((b) => [b.name, b.code])).toEqual(file.map((b) => [b.name, b.code]));
    expect(new Set(own.map((b) => b.code)).size).toBe(own.length);
    for (const b of own) {
      expect(b.name.length).toBeLessThanOrEqual(40);
      // The owner, 2026-12-30: "you need mimic ALWAYS".
      expect(decodeOwnBuild(data, b.code)!.entry.pets).toContain('mimic');
    }
    const s = setup();
    await s.ladder.addOwn(own);
    expect(s.ladder.list().map((r) => r.name)).toEqual(own.map((b) => b.name));
    expect(s.told).toHaveLength(1);
    s.ladder.remove(s.ladder.list()[0]!.id);
    await s.ladder.addOwn(own);
    expect(s.ladder.list()).toHaveLength(own.length - 1);
    expect(s.told).toHaveLength(1);
  });

  it('swaps a build that comes with the bot when its code changes in the file, and leaves everything else', async () => {
    const s = setup();
    const own = (c: string, name: string) => ({ league: 'master', code: c, name });
    s.ladder.add([{ league: 'master', code: codes[3]! }], '111');
    await s.ladder.addOwn([own(codes[0]!, 'Old'), own(codes[1]!, 'Same')]);
    await s.ladder.work();
    s.told.length = 0;
    await s.ladder.addOwn([own(codes[2]!, 'New'), own(codes[1]!, 'Same')]);
    expect(s.ladder.list().map((r) => r.code)).toEqual([codes[3], codes[1], codes[2]]);
    expect(s.told).toHaveLength(1);
    expect(s.told[0]).toMatch(/new builds\.[^]*New[^]*takes these out[^]*Old/);
    // One that doesn't fit today's rules is still in the file, so it stays for when it fits again.
    await s.ladder.addOwn([own(codes[1]!, 'Same')], [codes[1]!, codes[2]!]);
    expect(s.ladder.list()).toHaveLength(3);
    expect(s.told).toHaveLength(1);
  });

  it('is for admins in #mod-channel only', async () => {
    const s = setup();
    const said: string[] = [];
    const mod = { id: 'mod', send: async (m: { content: string }) => void said.push(m.content) };
    const bot = new Bot({ cfg: loadConfig(), data, store: s.store, ladder: s.ladder, client: {}, modChannelId: 'mod', listingChannelId: 'l', log: () => {} } as never);
    const go = async (channelId: string, admin: boolean) => {
      const no: string[] = [];
      await bot.onCommand({
        commandName: 'ladder', channelId, channel: mod, user: { id: 'u', username: 'u' }, memberPermissions: { has: () => admin },
        options: { getSubcommand: () => 'add', data: [{ options: [{ name: 'codes', value: codes[0] }] }] },
        deferReply: async () => {}, editReply: mod.send, reply: async (m: { content: string }) => void no.push(m.content),
      } as never);
      return no;
    };
    expect(await go('mod', false)).toEqual(['Only server admins can use this.']);
    expect(await go('other', true)).toEqual(['Use this in <#mod>.']);
    expect(s.ladder.list()).toEqual([]);
    await go('mod', true);
    expect(s.ladder.list()).toHaveLength(1);
    expect(said[0]).toContain('Added 1 build');
  });

  it("keeps a normal code's own stars, rarities and weapon level, and fights with them", async () => {
    const s = setup();
    const { profile, layout } = sideOf(data, limitsOf(data, 'master')!, ENTRY);
    // Somebody between the leagues: a 6 star hero, a Mythic +4 weapon, one Mythic ring of two of the same, pets of different stars.
    const ring = profile.gear.rings[0]!;
    const mine = {
      ...profile,
      basic_stats: { hp: '9M', atk: '9M', initial_block: '9M' },
      heroes: profile.heroes.map((h) => (h.id === ENTRY.hero ? { ...h, stars: 8 } : { ...h, stars: 7 })),
      gear: { ...profile.gear, weapon: { ...profile.gear.weapon!, tier: 4 }, rings: [{ ...ring, tier: 2 }, { ...ring, rarity: 'legendary' as const }] },
      pets: profile.pets.map((p, i) => ({ ...p, stars: i + 3 })),
      artifacts: profile.artifacts.map((a) => ({ ...a, stars: 7 })),
    };
    const bag = { ...layout, placements: layout.placements.map((p) => (p.item === profile.gear.rings[1]!.id ? { ...p, item: ring.id } : p)) };
    const parts = { build: true, gear: true, pets: true, skins: true, battle: false } as never;
    const r = readBuildCode(data, puzzleBuildCode('mine', mine, bag, parts, true));
    expect(r).toMatchObject({ ok: true, left: [] });
    const { code } = r as { code: string };
    const own = decodeOwnBuild(data, code)!;
    expect(own.exact).toBe(false);
    expect(own.account).toMatchObject({ hero: 8, artifact: data.gear.get(ENTRY.gear.weapon!)!.artifact ? 7 : null, pets: Object.fromEntries(profile.pets.map((p, i) => [p.id, i + 3])) });
    const side = sideOf(data, own.limits, own.entry);
    expect(side.profile.gear.weapon).toMatchObject({ rarity: 'mythic', tier: 4 });
    expect(side.profile.gear.rings.map((x) => [x.rarity, x.tier])).toEqual([['mythic', 0], ['legendary', 0]]);
    // Its HP, ATK and Block are everyone's.
    // Its HP, ATK and Block are those of its gear, not the ones typed in the profile.
    expect(side.profile.basic_stats).toMatchObject({ atk: own.limits.stats!.atk, initial_block: own.limits.stats!.initial_block });
    expect(readBuildCode(data, code)).toMatchObject({ ok: true, code });
    expect(await runLadderJob(data, { kind: 'pair', a: code, b: codes[1]!, seed: 1, fightsMin: 2, fights: 2 })).toMatchObject({ fights: 2 });
    run(s, 'add', { codes: code });
    await s.ladder.work();
    expect(s.ladder.title(s.ladder.list()[0]!)).toContain('5 Mythic, weapon +4');
  }, 60000);

  it('puts weapons at a +x with `plus`, as builds of their own, and refuses one the rarity cannot have', () => {
    const s = setup();
    run(s, 'add', { codes: codes[0]! });
    expect(run(s, 'add', { codes: codes[0]!, plus: '4' })).toContain('Added 1 build');
    expect(s.ladder.list()).toHaveLength(2);
    expect(run(s, 'add', { codes: codes[0]!, plus: '0' })).toContain('Already there');
    const platinum = encodeLeagueBuild('platinum', { ...fromArenaBuild(data.arena_builds.find((b) => b.league === 'platinum')!), mythic: [] });
    expect(run(s, 'add', { codes: platinum, plus: '4' })).toContain("can't be +4");
    expect(run(s, 'add', { codes: platinum, plus: '3' })).toContain('Added 1 build');
  });

  it('fights all leagues in one list', async () => {
    const s = setup();
    const all = data.arena_builds.filter((b) => !b.gone).length;
    expect(run(s, 'puzzle-builds')).toContain(`Added ${all} puzzle builds`);
    expect(s.ladder.standing().left).toBe((all * (all - 1)) / 2);
    await s.ladder.work();
    expect(s.ladder.standing().ranked).toHaveLength(all);
    await s.ladder.publish();
    expect(ladderBuilds(data, readLadder(JSON.parse(s.files[0]!.text))!)).toHaveLength(all);
  }, 60000);

  it('offers the leagues there are, and every +', () => {
    const sub = (COMMANDS.find((c) => c.name === 'ladder')!.options as { name: string; options?: { name: string; choices?: { name: string; value: string }[] }[] }[]).find((x) => x.name === 'puzzle-builds')!;
    expect(sub.options!.find((x) => x.name === 'league')!.choices).toEqual(leagueList(data).filter((l) => l.id !== 'random').map((l) => ({ name: l.name, value: l.id })));
    expect(sub.options!.find((x) => x.name === 'plus')).toMatchObject({ min_value: 0, max_value: Math.max(...Object.values(data.config!.gear.max_tier)) });
  });
});

describe('publishing', () => {
  it('replaces the branch with one commit, and makes it the first time', async () => {
    const calls: string[] = [];
    const answer = (there: boolean) => (async (url: string, o: { method: string; body?: string }) => {
      calls.push(`${o.method} ${url.split('/repos/a/b')[1]}`);
      if (o.method === 'PATCH' && !there) return { ok: false, status: 422, text: async () => 'Reference does not exist' };
      return { ok: true, json: async () => ({ sha: 's' }) };
    }) as never;
    const who = { name: 'n', email: 'e' };
    await new GitHub({ token: 't', repo: 'a/b', base: 'main', fetch: answer(true) }).publishFile('ladder-data', 'ladder.json', '{}', 'm', who);
    expect(calls).toEqual(['POST /git/trees', 'POST /git/commits', 'PATCH /git/refs/heads/ladder-data']);
    calls.length = 0;
    await new GitHub({ token: 't', repo: 'a/b', base: 'main', fetch: answer(false) }).publishFile('ladder-data', 'ladder.json', '{}', 'm', who);
    expect(calls.at(-1)).toBe('POST /git/refs');
  });
});
