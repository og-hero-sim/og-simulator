/** The speed benchmark (tools/bench, speed-up plan step A0) runs end to end on tiny counts and reports every job. */
import { describe, expect, it } from 'vitest';
import { formatBench, runBench } from '../../tools/bench/bench';

describe('speed benchmark', () => {
  it('times battles, loadout building and the optimizer, and prints one line each', () => {
    const tiny = { monteCarloRuns: 2, loadoutBuilds: 2, optimizer: { seeds: 1, iterations: 1 }, screenshotRepeats: 1 };
    const res = runBench(tiny, new Set(['battle', 'optimize']));
    expect(res.map((r) => r.unit)).toEqual(['battles', 'battles', 'builds', 'candidates']);
    for (const r of res) {
      expect(r.ms).toBeGreaterThan(0);
      expect(r.count).toBeGreaterThan(0);
    }
    expect(formatBench(res).split('\n')).toHaveLength(4);
  }, 60_000);
});
