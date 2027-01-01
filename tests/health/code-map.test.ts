import { describe, expect, it } from 'vitest';
import { codeMap, whoUses } from '../../tools/code-map';

/** Files that may be longer than the limit: one machine whose parts share their state. Don't add one without a reason like that. */
const LONG: Record<string, number> = { 'src/engine/combat/battle.ts': 2900 };
const LIMIT = 700;

const files = codeMap().filter((e) => !e.file.startsWith('tools/ui-check/'));

describe('files stay easy to find and read', () => {
  it('every code file says what it is for in its first comment', () => {
    expect(files.filter((e) => !e.about && !e.file.endsWith('.d.ts')).map((e) => e.file)).toEqual([]);
  });

  it(`no file is longer than ${LIMIT} lines (split it along a seam; npm run map shows the neighbours)`, () => {
    expect(files.filter((e) => e.lines > (LONG[e.file] ?? LIMIT)).map((e) => `${e.file}: ${e.lines}`)).toEqual([]);
  });
});

describe('npm run map', () => {
  it('knows what a file exports, and on which line', () => {
    const battle = files.find((e) => e.file === 'src/engine/combat/battle.ts')!;
    expect(battle.exports.find((x) => x.name === 'runBattle')?.line).toBeGreaterThan(1);
  });

  it('finds who uses a function, in the site and the bot', { timeout: 60_000 }, () => {
    const { declared, uses } = whoUses('runBattle');
    expect(declared).toHaveLength(1);
    expect(declared[0]).toMatch(/^src\/engine\/combat\/battle\.ts:\d+$/);
    expect(uses.some((u) => u.startsWith('bot/src/ladder-job.ts:'))).toBe(true);
    expect(uses.some((u) => u.startsWith('src/engine/combat/montecarlo.ts:'))).toBe(true);
  });
});
