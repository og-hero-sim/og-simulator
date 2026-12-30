/** The build ladder's ratings and its published file (the owner, 2026-12-30). */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { computeAccountStats } from '../../src/engine/accountStats';
import { copiesNeeded, decodeOwnBuild, encodeOwnBuild, limitsOfAccount, withPlus } from '../../src/engine/arena/account';
import { encodeLeagueBuild } from '../../src/engine/arena/code';
import { groupWeights, lossesOf, ratingsOf } from '../../src/engine/arena/groups';
import { type LadderFile, ladderBuilds, rankTable, readLadder } from '../../src/engine/arena/ladder';
import { fromArenaBuild, sideOf } from '../../src/engine/arena/league';
import { loadGameDataFromDir } from '../../src/engine/loader-node';

const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
const builds = data.arena_builds.filter((b) => b.league === 'master').slice(0, 3);
const file = (over: object = {}): LadderFile => ({
  v: 2, updated: '2026-12-30T10:00:00.000Z', fights: 100, waiting: 0, left: 0,
  builds: builds.map((b, i) => ({ code: encodeLeagueBuild('master', fromArenaBuild(b)), name: b.name, rating: 500 - i, wins: [50, 60 + i, 70 + i], ...over })),
});

describe('the ladder', () => {
  it('rates a rock-paper-scissors circle the same, and a counter to the best moves everyone', () => {
    const circle = [[0.5, 1, 0], [0, 0.5, 1], [1, 0, 0.5]];
    expect(new Set(rankTable(circle).ratings).size).toBe(1);
    const before = rankTable([[0.5, 0.9, 0.9], [0.1, 0.5, 0.6], [0.1, 0.4, 0.5]]);
    expect(before.order).toEqual([0, 1, 2]);
    const after = rankTable([[0.5, 0.9, 0.9, 0], [0.1, 0.5, 0.6, 0.9], [0.1, 0.4, 0.5, 0.9], [1, 0.1, 0.1, 0.5]]);
    // The best ones are 2500 either way, so what's between them moves.
    expect(after.ratings[0]! - after.ratings[1]!).toBeLessThan(before.ratings[0]! - before.ratings[1]!);
    expect(rankTable([[0.5]]).ratings).toEqual([null]);
  });

  it('works 100 builds out quickly, with the weights a single build would get', () => {
    const n = 100;
    let x = 7;
    const next = () => (x = (x * 16807) % 2147483647) / 2147483647;
    const t = Array.from({ length: n }, () => Array<number>(n).fill(0.5));
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) t[j]![i] = 1 - (t[i]![j] = next());
    const from = performance.now();
    ratingsOf(t);
    expect(performance.now() - from).toBeLessThan(3000); // it took 9 s before, with the bot unable to answer
    // One round by hand on a small table: a rating is the average its own weights give.
    const s = t.slice(0, 5).map((r) => r.slice(0, 5));
    const at = ratingsOf(s);
    s.forEach((row, i) => {
      const js = [0, 1, 2, 3, 4].filter((j) => j !== i);
      const w = groupWeights(js.map((j) => row[j]!), js.map((j) => lossesOf(Object.fromEntries(js.filter((k) => k !== j).map((k) => [k, s[j]![k]!]))))).map((v, k) => v * at[js[k]!]!);
      expect(at[i]).toBeCloseTo(js.reduce((a, j, k) => a + row[j]! * w[k]!, 0) / w.reduce((a, b) => a + b, 0), 4);
    });
  });

  it("reads the file, refuses anything else, and leaves out a build this version doesn't know, with its column", () => {
    const f = readLadder(JSON.parse(JSON.stringify(file())))!;
    expect(ladderBuilds(data, f).map((b) => b.wins)).toEqual([[50, 60, 70], [50, 61, 71], [50, 62, 72]]);
    for (const bad of [null, 'x', {}, { ...file(), v: 1 }, { ...file(), builds: 'x' }]) expect(readLadder(bad)).toBeNull();
    const odd = file();
    odd.builds[1]!.code = 'OGL1.master.zz0';
    const shown = ladderBuilds(data, readLadder(odd)!);
    expect(shown.map((b) => b.wins)).toEqual([[50, 70], [50, 72]]);
    odd.builds[0]!.wins = [1];
    expect(readLadder(odd)!.builds).toHaveLength(2);
  });

  it('writes every build one way, whatever account it has, and reads nothing impossible', () => {
    const plain = file().builds[0]!.code;
    const b = decodeOwnBuild(data, plain)!;
    expect(b.exact).toBe(true);
    expect(encodeOwnBuild(data, b.account, b.entry)).toBe(plain);
    const four = encodeOwnBuild(data, withPlus(data, b.account, b.entry, 4)!, b.entry);
    const own = decodeOwnBuild(data, four)!;
    expect(four).toMatch(/^OGC1\.master\./);
    expect(encodeOwnBuild(data, own.account, own.entry)).toBe(four);
    expect(own.entry).toEqual(b.entry);
    // The level reaches the fight: Mythic +4 is 70, +0 is 50.
    const bonus = data.gear.get(b.entry.gear.weapon!)!.bonus!.stat;
    const stat = (x: typeof b) => computeAccountStats(data, sideOf(data, x.limits, x.entry).profile, x.entry.hero).parts.filter((p) => p.stat === bonus && p.label.includes(data.gear.get(b.entry.gear.weapon!)!.name) && p.label.includes('+')).map((p) => p.amount);
    expect(stat(own)).toContain(70);
    expect(stat(b)).toContain(50);
    expect(copiesNeeded(data, own)).toBe(4);
    expect(withPlus(data, b.account, b.entry, 5)).toBeNull();
    for (const bad of [four.replace('54', '59'), four.slice(0, 20), 'OGC1.nowhere.x.y', four.replace('OGC1.master.8', 'OGC1.master.y')]) expect(decodeOwnBuild(data, bad)).toBeNull();
  });

  it('gives every hero in every league the same fight written as an account of its own', () => {
    for (const x of data.arena_builds.filter((y) => !y.gone)) {
      const b = decodeOwnBuild(data, encodeLeagueBuild(x.league, fromArenaBuild(x)))!;
      const own = limitsOfAccount(data, b.league, b.account, b.entry);
      const [p, q] = [b.limits, own].map((l) => sideOf(data, l, b.entry).profile);
      const gear = (r: typeof p) => ({ ...r!, artifacts: r!.artifacts.filter((a) => a.id === b.entry.gear.weapon), owned_pets: [] });
      expect(gear(q)).toEqual(gear(p));
    }
  });
});
