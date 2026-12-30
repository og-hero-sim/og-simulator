/** The build ladder's ratings and its published file (the owner, 2026-12-30). */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { encodeLeagueBuild } from '../../src/engine/arena/code';
import { groupWeights, lossesOf, ratingsOf } from '../../src/engine/arena/groups';
import { type LadderFile, ladderBuilds, rankTable, readLadder } from '../../src/engine/arena/ladder';
import { fromArenaBuild } from '../../src/engine/arena/league';
import { loadGameDataFromDir } from '../../src/engine/loader-node';

const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
const builds = data.arena_builds.filter((b) => b.league === 'master').slice(0, 3);
const file = (over: object = {}): LadderFile => ({
  v: 1, updated: '2026-12-30T10:00:00.000Z', fights: 100,
  leagues: [{ league: 'master', waiting: 0, left: 0, builds: builds.map((b, i) => ({ code: encodeLeagueBuild('master', fromArenaBuild(b)), name: b.name, rating: 500 - i, wins: [50, 60 + i, 70 + i], ...over })) }],
});

describe('the ladder', () => {
  it('rates a rock-paper-scissors circle the same, and a counter to the best moves everyone', () => {
    const circle = [[0.5, 1, 0], [0, 0.5, 1], [1, 0, 0.5]];
    expect(new Set(rankTable(circle).ratings).size).toBe(1);
    const before = rankTable([[0.5, 0.9, 0.9], [0.1, 0.5, 0.6], [0.1, 0.4, 0.5]]);
    expect(before.order).toEqual([0, 1, 2]);
    const after = rankTable([[0.5, 0.9, 0.9, 0], [0.1, 0.5, 0.6, 0.9], [0.1, 0.4, 0.5, 0.9], [1, 0.1, 0.1, 0.5]]);
    expect(after.ratings[0]).toBeLessThan(before.ratings[0]!);
    expect(after.ratings[1]).toBeGreaterThan(before.ratings[1]!);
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
    expect(ladderBuilds(data, f.leagues[0]!).map((b) => b.wins)).toEqual([[50, 60, 70], [50, 61, 71], [50, 62, 72]]);
    for (const bad of [null, 'x', {}, { ...file(), v: 2 }, { ...file(), leagues: 'x' }]) expect(readLadder(bad)).toBeNull();
    const odd = file();
    odd.leagues[0]!.builds[1]!.code = 'OGL1.master.zz0';
    const shown = ladderBuilds(data, readLadder(odd)!.leagues[0]!);
    expect(shown.map((b) => b.wins)).toEqual([[50, 70], [50, 72]]);
    odd.leagues[0]!.builds[0]!.wins = [1];
    expect(readLadder(odd)!.leagues[0]!.builds).toHaveLength(2);
  });
});
