// @vitest-environment jsdom
/** Monster builder bag (user, 2026-12-13: "You need to color code this stuff, This is illegible"): every placed item has its own colour, the same in the grid and the list, and a clear outline. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { emptyMonster, encodeMonsterCode } from '../../src/engine/saves/monsterCode';
import { MonsterMaker } from '../../src/ui/components/MonsterMaker';
import { blankCustomItem, place, placementColors, PLACEMENT_COLORS } from '../../src/ui/state/monsterOps';

const data = loadGameDataFromDir(join(__dirname, '..', '..', 'data')).data;
afterEach(cleanup);
beforeEach(() => localStorage.clear());

type M = ReturnType<typeof emptyMonster>;
/** A 3-cell blade on A1-C1 with Junk on D1, A2, B2 and C2 around it. */
function sample(): M {
  let m: M = { ...emptyMonster(), name: 'Fighter Skeleton', hp: 4367, custom_items: [{ ...blankCustomItem(1), name: 'Worn Blade', shape: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }] }] };
  const put = (ref: Parameters<typeof place>[2], x: number, y: number) => (m = place(m, data, ref, { x, y, rotation: 0 }) as M);
  put({ kind: 'custom', index: 0 }, 0, 0);
  for (const [x, y] of [[3, 0], [0, 1], [1, 1], [2, 1]] as const) put({ kind: 'game', id: 'junk' }, x, y);
  return m;
}

describe('monster bag colours', () => {
  it('gives each placed item a different colour, never the same as one it touches, even past the end of the palette', () => {
    const m = sample();
    const c = placementColors(m);
    expect(new Set(c).size).toBe(5);
    // Fill the whole bag with Junk: more items than colours, but no two touching items match.
    let full: M = emptyMonster();
    for (let y = 0; y < 5; y++) for (let x = 0; x < 6; x++) full = place(full, data, { kind: 'game', id: 'junk' }, { x, y, rotation: 0 }) as M;
    const fc = placementColors(full);
    expect(fc.length).toBe(30);
    expect(fc.every((col) => PLACEMENT_COLORS.includes(col))).toBe(true);
    for (let i = 0; i < 30; i++) {
      if (i % 6 < 5) expect(fc[i]).not.toBe(fc[i + 1]);
      if (i < 24) expect(fc[i]).not.toBe(fc[i + 6]);
    }
  });

  it('the grid and the "In the bag" list show the same colour, and outlines run only round each item', () => {
    const m = sample();
    render(<MonsterMaker data={data} linkCode={encodeMonsterCode(m)} />);
    const colors = placementColors(m);
    const swatches = [...document.querySelectorAll<HTMLElement>('.mm-in-bag .mswatch')];
    expect(swatches.map((s) => s.style.background)).toEqual(colors.map(rgb));
    const a1 = screen.getByRole('gridcell', { name: 'A1: Worn Blade' });
    const b1 = screen.getByRole('gridcell', { name: 'B1: Worn Blade' });
    expect(a1.style.background).toBe(rgb(colors[0]!));
    expect(b1.style.background).toBe(rgb(colors[0]!));
    // Inside the blade: no line between A1 and B1. Round it: a thick edge.
    expect(a1.style.borderRight).toMatch(/^0px/);
    expect(b1.style.borderLeft).toMatch(/^0px/);
    expect(a1.style.borderLeft).toMatch(/^2px solid/);
    expect(a1.style.borderBottom).toMatch(/^2px solid/);
    // Selecting an item draws its outline in the accent colour.
    fireEvent.click(b1);
    expect(screen.getByRole('gridcell', { name: 'C1: Worn Blade' }).style.borderRight).toMatch(/3px solid var\(--accent\)/);
  });

  it('the layout comes from the stylesheet, so phones get one column (no inline grid that beats the phone rule)', () => {
    render(<MonsterMaker data={data} />);
    const main = document.querySelector<HTMLElement>('.main.monster-maker')!;
    expect(main.style.gridTemplateColumns).toBe('');
    const css = readFileSync(join(__dirname, '..', '..', 'src', 'ui', 'styles.css'), 'utf8');
    expect(css).toMatch(/@media \(max-width: 820px\) \{ \.main\.monster-maker \{ grid-template-columns: minmax\(0, 1fr\); \} \}/);
    expect(css).toMatch(/\.monster-maker \.mname \{[^}]*text-overflow: ellipsis/);
  });
});

function rgb(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}
