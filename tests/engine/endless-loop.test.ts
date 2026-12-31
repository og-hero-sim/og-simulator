/** Effects that set each other off without end in one moment stop the battle instead of crashing it (the build ladder, 2026-12-31). */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeOwnBuild } from '../../src/engine/arena/account';
import { fromArenaBuild, limitsOf, loadoutOf, type Side, sideOf } from '../../src/engine/arena/league';
import { arenaFight, winShare } from '../../src/engine/arena/puzzle';
import { loadGameDataFromDir } from '../../src/engine/loader-node';

const { data } = loadGameDataFromDir(join(__dirname, '../../data'));
/** 4 Frost Spirits ("On Inflicting 35 Freeze: Attack") among Ice Gloves: each attack brings enough Freeze for the next ones. */
const own = decodeOwnBuild(data, 'OGC1.master.8z-505050505050-11-454-01-55555.0b3-05x03j-00r00r-07u07u--0c90bd0em-09h018-07e00007e40007e03207e43209102109142109122109152109112109162105x30007u10007u50003j72000r71000r700091330091340-0b50b609r09r09r-0ea0b4')!;
const frost: Side = sideOf(data, own.limits, own.entry);
const rose: Side = sideOf(data, limitsOf(data, 'master')!, fromArenaBuild(data.arena_builds.find((b) => b.league === 'master' && b.hero === 'rose')!));
const seeds = Array.from({ length: 40 }, (_, seed) => seed);

describe('an endless loop of effects', () => {
  it('stops the battle, names whose items loop, and that side loses it, from either side', () => {
    for (const turned of [false, true]) {
      const all = seeds.map((seed) => arenaFight(data, frost, frost, { seed, turned }));
      const loops = all.filter((r) => r.endless);
      expect(loops.length).toBeGreaterThan(0);
      for (const r of loops) {
        expect(r.endless!.items).toContain('Frost Spirit');
        expect(r.endless!.side).not.toBeNull();
        expect(r.winner).not.toBe(r.endless!.side);
        expect(r.warnings.some((w) => /Simulator bug: an endless loop \(.*Frost Spirit.*counts as lost for/.test(w))).toBe(true);
      }
      expect(new Set(loops.map((r) => r.endless!.side)).size).toBe(2);
    }
  });

  it("isn't seen in ordinary fights, and a search or score with a looping build just goes on", () => {
    for (const seed of seeds.slice(0, 10)) expect(arenaFight(data, rose, rose, { seed, turned: false }).endless).toBeUndefined();
    expect(winShare(data, loadoutOf(data, frost), frost, frost, 40, 1)).toBeGreaterThanOrEqual(0);
  });
});
