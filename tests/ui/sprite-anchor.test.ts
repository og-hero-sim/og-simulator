/** Sprites lean to the solid side of their shape (user, 2026-12-12: Candlestick's bar drooped below the T's top row). */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFootprint } from '../../src/engine/bag';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { SIZE } from '../../src/ui/components/BagGrid';
import { anchorOf, spriteNudge, spriteOf, spriteScale } from '../../src/ui/components/Sprite';

const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;

describe('sprite anchor', () => {
  it('a T leans up, an upside-down T down, an L to its full row and column, a rectangle stays centred', () => {
    expect(anchorOf(parseFootprint('### / .#. / .#.').cells)).toEqual({ x: 0, y: -1 });
    expect(anchorOf(parseFootprint('.#. / .#. / ###').cells)).toEqual({ x: 0, y: 1 });
    expect(anchorOf(parseFootprint('#. / ##').cells)).toEqual({ x: -1, y: 1 });
    expect(anchorOf(parseFootprint('## / ##').cells)).toEqual({ x: 0, y: 0 });
  });

  it('the lean turns with the item', () => {
    const up = { x: 0, y: -1 } as const;
    expect(spriteNudge(up, 120, 120, 100, 100, 0, 2)).toEqual({ x: 0, y: -8 });
    expect(spriteNudge(up, 120, 120, 100, 100, 90, 2)).toEqual({ x: 8, y: 0 });
    expect(spriteNudge(up, 120, 120, 100, 100, 180, 2)).toEqual({ x: 0, y: 8 });
    expect(spriteNudge(up, 120, 120, 100, 100, 270, 2)).toEqual({ x: -8, y: 0 });
  });

  it("Candlestick's candle bar (sprite rows 0-14 of 45) stays inside the T's top row, at the same size as before", () => {
    const s = spriteOf(data.items.get('candlestick')! as Parameters<typeof spriteOf>[0])!;
    const scale = spriteScale(s, SIZE);
    const n = spriteNudge(s.anchor, s.cellsW * SIZE, s.cellsH * SIZE, s.w * scale, s.h * scale, 0, SIZE * 0.05);
    const top = (s.cellsH * SIZE - s.h * scale) / 2 + n.y;
    expect(top).toBeGreaterThanOrEqual(0);
    expect(top + 15 * scale).toBeLessThanOrEqual(SIZE);
  });
});
