/**
 * Export → Picture of the bag (user, 2026-12-12). The PNG below was made by the app's Download PNG (a build
 * with Hunter's Bow, Rock, Black Bow turned and Arbalest); the screenshot importer must read it back exactly.
 */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { buildLoadout } from '../../src/engine/loadout';
import { loadProfile } from '../../src/engine/loader';
import { LayoutSchema } from '../../src/engine/model';
import { catalogFrom, findBags, recognizeItems } from '../../src/engine/screenshot';
import { RARITY_INDEX, layoutBagPicture, tileColour } from '../../src/ui/bagImage';
import { SIM_RARITY } from '../../src/engine/screenshot/grid';
import { readFileSync } from 'node:fs';
import { DATA, readPng, spriteLoader } from '../screenshot-helpers';

const data = loadGameDataFromDir(DATA).data;
const catalog = catalogFrom([...data.items.values(), ...data.gear.values()], spriteLoader());
const PLACEMENTS = [
  { id: 'b1', item: 'hunters_bow', x: 0, y: 0 },
  { id: 'r1', item: 'rock', x: 3, y: 0 },
  { id: 'r2', item: 'black_bow', x: 5, y: 1, rotation: 90 },
  { id: 'a1', item: 'arbalest', x: 1, y: 3 },
];

describe('bag picture', () => {
  it('the exported PNG reads back into the same bag', () => {
    const img = readPng(join(import.meta.dirname, '..', 'fixtures', 'screenshots', 'exported-bag.png'));
    const g = findBags(img)[0]!;
    expect(`${g.cols}x${g.rows}`).toBe('8x6');
    expect(g.spriteScale).toBe('fit');
    const got = recognizeItems(img, g, catalog, { spriteScale: g.spriteScale }).map((r) => `${r.itemId} ${r.x},${r.y} ${r.rotation}`);
    expect(got.sort()).toEqual(['arbalest 1,3 0', 'black_bow 5,1 90', 'hunters_bow 0,0 0', 'rock 3,0 0'].sort());
  });

  it('lays out every bag cell, item tiles in their rarity colour over the cell colour, and one sprite per item', () => {
    const profile = loadProfile({ path: 'p', text: 'basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\nheroes: [{ id: erwen, stars: 9 }]\nactive_hero: erwen' }, data).profile!;
    const lo = buildLoadout(data, profile, LayoutSchema.parse({ placements: PLACEMENTS }));
    const pic = layoutBagPicture(lo, 48);
    expect(pic.cells).toHaveLength(48);
    expect(pic.sprites).toHaveLength(4);
    expect(pic.width).toBe(8 * 48 + 48);
    const rare = `rgb(${tileColour(2).map(Math.round).join(', ')})`;
    expect(pic.cells.filter((c) => c.colour === rare).length).toBeGreaterThan(0);
  });

  it('shows the rarity colour the way Settings does: a ring, or nothing (tester, 2026-12-28)', () => {
    const profile = loadProfile({ path: 'p', text: 'basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\nheroes: [{ id: erwen, stars: 9 }]\nactive_hero: erwen' }, data).profile!;
    const lo = buildLoadout(data, profile, LayoutSchema.parse({ placements: PLACEMENTS }));
    const look = (itemLook: 'full' | 'ring' | 'none', itemOpacity = 55) => layoutBagPicture(lo, 48, { itemLook, itemOpacity, gearLook: 'full', gearOpacity: 55 });
    const empty = `rgb(${tileColour(0, 0).join(', ')})`;
    expect(look('none').cells.every((c) => c.colour === empty)).toBe(true);
    expect(look('none').bars).toEqual([]);
    expect(look('ring').cells).toEqual(look('none').cells);
    // One bar per outer side of each item's cells, none between two cells of the same item.
    const sides = [...lo.layout.items.values()].reduce((n, it) => {
      const own = new Set(it.cells.map((c) => `${c.x},${c.y}`));
      return n + it.cells.flatMap((c) => [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([x, y]) => !own.has(`${c.x + x!},${c.y + y!}`))).length;
    }, 0);
    expect(look('ring').bars).toHaveLength(sides);
    expect(look('full').bars).toEqual([]);
    expect(look('full', 100).cells).not.toEqual(look('full').cells);
    expect(look('full')).toEqual(layoutBagPicture(lo, 48));
  });

  describe('every rarity has the colour the bag shows (user, 2026-12-12: legendary came out green)', () => {
    const profile = loadProfile({ path: 'p', text: 'basic_stats: { hp: 1M, atk: 100K, initial_block: 0 }\nheroes: [{ id: erwen, stars: 9 }]\nactive_hero: erwen' }, data).profile!;
    const css = readFileSync(join(import.meta.dirname, '..', '..', 'src', 'ui', 'styles.css'), 'utf8');
    const hex = (v: readonly number[]) => '#' + v.map((n) => n.toString(16).padStart(2, '0')).join('');
    const colourOf = (lo: ReturnType<typeof buildLoadout>, x: number, y: number) => layoutBagPicture(lo, 32).cells[y * lo.bag.width + x]!.colour;
    const want = (r: string) => `rgb(${tileColour(RARITY_INDEX[r]!).map(Math.round).join(', ')})`;

    it("the picture's palette is the bag's own rarity colours", () => {
      for (const [r, i] of Object.entries(RARITY_INDEX)) expect(css).toContain(`--r-${r}: ${hex(SIM_RARITY[i]!)};`);
      expect(css).toContain(`--r-gear: ${hex(SIM_RARITY[6]!)};`);
    });

    for (const r of data.config!.rarities.item) {
      it(`a ${r} item is ${r}`, () => {
        const item = [...data.items.values()].find((i) => i.rarity === r && i.shape?.some((c) => c.x === 0 && c.y === 0))!;
        const lo = buildLoadout(data, profile, LayoutSchema.parse({ placements: [{ id: 'i1', item: item.id, x: 0, y: 0 }] }));
        expect(colourOf(lo, 0, 0)).toBe(want(r));
      });
    }

    for (const r of data.config!.rarities.gear) {
      it(`gear equipped at ${r} is ${r} (not the plain gear colour)`, () => {
        const p = structuredClone(profile);
        p.gear.weapon = { id: 'elderwood_bow', rarity: r as never, tier: 0 } as never;
        const fp = data.gear.get('elderwood_bow')!.shape!;
        const lo = buildLoadout(data, p, LayoutSchema.parse({ placements: [{ id: 'g1', item: 'elderwood_bow', x: 0, y: 0 }] }));
        expect(colourOf(lo, fp[0]!.x, fp[0]!.y)).toBe(want(r));
      });
    }
  });
});
