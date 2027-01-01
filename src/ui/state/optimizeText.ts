/** Optimize's numbers as text. */
import type { OptimizeSetup } from './optimizeSetup';
import { formatShown } from '../../engine/numbers';
import type { Candidate } from '../../engine/optimize';

export const pct = (x: number) => `${(x * 100).toFixed(0)}%`;
export const num = (x: number, d = 1) => x.toFixed(d);
export const fmt = (n: number) => formatShown(n);

/** "+8.4%", against the starting build's damage. */
export const gain = (x: number) => `${x >= 0 ? '+' : ''}${num(x)}%`;
export const dealtBy = (c: Candidate) => c.opponents.reduce((a, o) => a + o.dealt, 0) / Math.max(1, c.opponents.length);
/** A build's result in the mode's own terms. */
export const scoreText = (m: OptimizeSetup, c: Candidate) =>
  m.goal === 'damage' ? `${fmt(dealtBy(c))} damage (${gain(c.meanScore)})` : m.against === 'builds' ? `score ${num(c.meanScore)} (balanced ${num(c.objective)}) · ${pct(c.winRate)} wins` : `score ${num(c.meanScore)} · ${pct(c.winRate)} wins`;
