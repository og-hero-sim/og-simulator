/** Compact Gear box in three columns, as wide as the boxes above it (user, 2026-12-14). */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(__dirname, '..', '..', 'src', 'ui', 'styles.css'), 'utf8');
const lines = (sel: string) => css.split('\n').filter((l) => l.trim().startsWith(sel));

describe('compact Gear box', () => {
  it('lays the 6 slots out as 3 columns of 2: weapon over shield, rings, gloves', () => {
    const grid = lines('.slot-tiles.gear-grid {');
    expect(grid).toHaveLength(1);
    expect(grid[0]).toMatch(/grid-template-columns: repeat\(3, var\(--slot, 52px\)\)/);
    expect(grid[0]).toMatch(/grid-template-rows: repeat\(2, var\(--slot, 52px\)\)/);
    expect(grid[0]).toMatch(/grid-auto-flow: column/);
    // No other rule puts the gear back in two columns.
    expect(css).not.toMatch(/\.slot-tiles\.gear-grid[^{]*\{[^}]*grid-template-columns: repeat\(2/);
  });
  it('spaces its slots like the Pets row (52px slots, 6px apart, centred)', () => {
    expect(lines('.slot-tile {')[0]).toMatch(/width: var\(--slot, 52px\); height: var\(--slot, 52px\)/);
    expect(lines('.slot-tiles {')[0]).toMatch(/gap: 6px/);
    expect(lines('.slot-tiles.gear-grid {')[0]).toMatch(/gap: 6px/);
    expect(lines('.slot-tiles.gear-grid {')[0]).toMatch(/justify-content: center/);
    expect(lines('.slot-tiles.pet-slots {')[0]).toMatch(/justify-content: center/);
  });
  it('fills the left column on the wide Build page, so it is exactly as wide as Hero / Pets / Skins / Skill links', () => {
    const box = lines('.main.build.slim-left > .build-gear.compact {').join('\n');
    expect(box).toMatch(/grid-column: 1;/);
    expect(box).toMatch(/justify-self: stretch/);
    expect(lines('.main.build.slim-left > .build-gear.compact > .setup-gear > .panel > .panel-body {')[0]).toMatch(/justify-content: center/);
  });
  it('opens its picker beside the box, with a hover bridge from the slots', () => {
    expect(lines('.main.build.slim-left > .build-gear.compact > .setup-gear > .panel {')[0]).toMatch(/position: relative/);
    expect(lines('.main.build.slim-left > .build-gear.compact .gear-host {')[0]).toMatch(/position: static/);
    expect(lines('.main.build.slim-left > .build-gear.compact .gear-host .slot-popout::before {')[0]).toMatch(/width: 64px/);
  });
});
