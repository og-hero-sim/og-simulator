import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import {
  allChapterWaves,
  checkDuplicate,
  compactRanges,
  gauntletSlot,
  isBossWave,
  isGauntlet,
  kindOf,
  missingList,
  parseChapterWave,
  twins,
  validChapterWave,
  wavesIn,
} from '../src/chapters';

const r = loadConfig().chapters;

describe('chapter rules (config.yaml)', () => {
  it('boss waves: 4, 8 and 12, every boss rush wave, the intro chapter\'s own list', () => {
    const boss = (chapter: number, wave: number) => isBossWave(r, { chapter, wave });
    expect([1, 2, 3, 4, 5, 8, 11, 12].map((w) => boss(66, w))).toEqual([false, false, false, true, false, true, false, true]);
    expect([1, 2, 3, 4, 5].every((w) => boss(10, w))).toBe(true);
    expect([1, 3, 4, 6].map((w) => boss(1, w))).toEqual([false, true, false, true]);
  });

  it('waves: ch 1 has 6, boss rush 5 (ch 6 and multiples of 5 from 10), the rest 12', () => {
    expect(wavesIn(r, 1)).toBe(6);
    expect(wavesIn(r, 5)).toBe(12);
    expect(wavesIn(r, 6)).toBe(5);
    expect(wavesIn(r, 10)).toBe(5);
    expect(wavesIn(r, 225)).toBe(5);
    expect(wavesIn(r, 66)).toBe(12);
    expect(kindOf(r, 1)).toBe('tutorial');
    expect(kindOf(r, 15)).toBe('boss_rush');
    expect(kindOf(r, 66)).toBe('normal');
  });
  it('counts every chapter-wave: 6 + 45 × 5 + 179 × 12', () => {
    expect(allChapterWaves(r)).toHaveLength(6 + 45 * 5 + 179 * 12);
  });
  it('checks titles and parses chapter-wave text', () => {
    expect(parseChapterWave('66-1')).toEqual({ chapter: 66, wave: 1 });
    expect(parseChapterWave(' ch 12 w 3 ')).toEqual({ chapter: 12, wave: 3 });
    expect(parseChapterWave('66/12')).toEqual({ chapter: 66, wave: 12 });
    expect(parseChapterWave('hello')).toBeNull();
    expect(validChapterWave(r, { chapter: 66, wave: 12 })).toBeNull();
    expect(validChapterWave(r, { chapter: 10, wave: 6 })).toMatch(/10-6 does not exist.*1 to 5/);
    expect(validChapterWave(r, { chapter: 226, wave: 1 })).toMatch(/226 does not exist.*1 to 225/);
  });
  it('twins repeat every 25 inside 10-150 and 151-225, never across', () => {
    expect(twins(r, 66)).toEqual([16, 41, 91, 116, 141]);
    expect(twins(r, 9)).toEqual([]);
    expect(twins(r, 160)).toEqual([185, 210]);
    expect(twins(r, 150)).toEqual([25, 50, 75, 100, 125]);
  });
  it('an exact duplicate is refused, a twin only warned', () => {
    const doc = new Set(['41-3', '66-1']);
    expect(checkDuplicate(r, { chapter: 66, wave: 1 }, doc).exact).toBe(true);
    const d = checkDuplicate(r, { chapter: 66, wave: 3 }, doc);
    expect(d.exact).toBe(false);
    expect(d.twins).toEqual([{ chapter: 41, wave: 3 }]);
  });
  it('the missing list skips documented waves and their twins', () => {
    const doc = new Set(['1-1', '1-2', '1-3', '41-3']);
    const list = missingList(r, doc);
    expect(list[0]).toEqual({ chapter: 1, waves: [4, 5, 6] });
    expect(list.find((x) => x.chapter === 66)!.waves).not.toContain(3);
    expect(missingList(r, doc, { countTwins: false }).find((x) => x.chapter === 66)!.waves).toContain(3);
    expect(compactRanges([1, 2, 3, 5, 7, 8])).toBe('1-3, 5, 7-8');
  });
  it('gauntlets are learned (with twins) and split into bursts of 4', () => {
    expect(isGauntlet(r, 38)).toBe(false);
    expect(isGauntlet(r, 34, [9])).toBe(false); // 9 is outside the repeating block
    expect(isGauntlet(r, 38, [13])).toBe(true);
    expect(isGauntlet(r, 63, [38])).toBe(true);
    expect(gauntletSlot(r, 8)).toEqual({ burst: 2, position: 4, isLast: true });
    expect(gauntletSlot(r, 9)).toEqual({ burst: 3, position: 1, isLast: false });
  });
});
