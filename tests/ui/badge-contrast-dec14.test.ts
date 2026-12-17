/** Stars and +level on pictures read on any picture (tester Tocorn, 2026-12-14): a dark see-through pill behind the text. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(__dirname, '..', '..', 'src', 'ui', 'styles.css'), 'utf8');
/** Every declaration that applies to `cls` (rules whose selector list names it exactly), in file order. */
const decls = (cls: string) => {
  const out: Record<string, string> = {};
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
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
  for (const cls of ['.slot-badge', '.pic-badge', '.gear-pic-s']) {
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
  it('stars and +level are white, the S rank mark stays gold', () => {
    expect(decls('.slot-badge').color).toBe('#fff');
    expect(decls('.pic-badge').color).toBe('#fff');
    expect(decls('.gear-pic-s').color).toBe('#ffd34d');
  });
});
