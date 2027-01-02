/** Marks read on any picture: stars and +level as in the game, outlined in black (the owner, 2027-01-02); the others on a dark see-through pill (tester Tocorn, 2026-12-14). */
import { describe, expect, it } from 'vitest';
import { stylesheet } from '../css';

/** Every declaration that applies to `cls` (rules whose selector list names it exactly), in file order. */
const decls = (cls: string) => {
  const out: Record<string, string> = {};
  for (const m of stylesheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sels = m[1]!.split(',').map((s) => s.trim().split('\n').pop()!.trim());
    if (!sels.includes(cls)) continue;
    for (const d of m[2]!.split(';')) {
      const i = d.indexOf(':');
      if (i > 0) out[d.slice(0, i).trim()] = d.slice(i + 1).trim();
    }
  }
  return out;
};
const alpha = (bg: string | undefined) => Number(/rgba\(\s*\d+,\s*\d+,\s*\d+,\s*([\d.]+)\)/.exec(bg ?? '')?.[1] ?? NaN);

describe('badges on pictures', () => {
  for (const cls of ['.slot-badge', '.gear-pic-s']) {
    it(`${cls} sits on a dark, mostly opaque, rounded pill`, () => {
      const d = decls(cls);
      expect(d.position).toBe('absolute');
      expect(d.background).toMatch(/^rgba\(\s*([0-3]?\d),\s*([0-3]?\d),\s*([0-3]?\d),/);
      expect(alpha(d.background)).toBeGreaterThanOrEqual(0.7);
      expect(alpha(d.background)).toBeLessThan(1);
      expect(d['border-radius']).toBe('999px');
      expect(d.padding).toMatch(/px/);
      expect(d['text-shadow']).toBe('none');
    });
  }
  it('stars stand at the top middle, +level at the bottom middle, outlined in black and without a pill', () => {
    for (const cls of ['.pic-stars', '.pic-plus']) {
      const d = decls(cls);
      expect([d.left, d.transform, d.color, d.background]).toEqual(['50%', 'translateX(-50%)', '#fff', undefined]);
      expect(d['text-shadow']!.match(/#000/g)!.length).toBeGreaterThanOrEqual(8);
    }
    expect(decls('.pic-stars').top).toBeDefined();
    expect(decls('.pic-plus').bottom).toBeDefined();
    expect(decls('.pic-stars b').color).toBe('#ffd34d');
  });
  it('the S rank mark stays gold', () => {
    expect(decls('.slot-badge').color).toBe('#fff');
    expect(decls('.gear-pic-s').color).toBe('#ffd34d');
  });
});
