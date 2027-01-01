/** What the running bot does on its timers (main.ts): an error there must never stop it. */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('reports an error of every timer instead of stopping', () => {
  const timers = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8').match(/^.*\(\) => void .*$/gm)!;
  expect(timers.length).toBeGreaterThan(5);
  // updateLeaderboard reports its own errors.
  expect(timers.filter((l) => !l.includes('.catch((e) => bot.error(') && !l.includes('bot.updateLeaderboard()'))).toEqual([]);
});
