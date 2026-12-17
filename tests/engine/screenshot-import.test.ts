/**
 * Screenshot import: find the bag in cropped and whole-screen pictures of any size, then read
 * its items (shape, turn, place) against every item and gear sprite.
 */
import { describe, expect, it } from 'vitest';
import { type Rotation, footprintOf } from '../../src/engine/bag';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { catalogFrom, findGrid, readBag, recognizeItems, recognizeItemsAsync, rotateImage } from '../../src/engine/screenshot';
import { type UiLayout, importedBag } from '../../src/ui/state/layoutOps';
import { DATA, type FakeItem, drawBag, gridAt, noise, screen, spriteLoader } from '../screenshot-helpers';
import { scaleNearest } from '../../src/engine/screenshot/image';

const data = loadGameDataFromDir(DATA).data;
const sprite = spriteLoader();
const catalog = catalogFrom([...data.items.values(), ...data.gear.values()], sprite);

function fake(id: string, x: number, y: number, rotation: Rotation): FakeItem {
  const def = data.items.get(id) ?? data.gear.get(id)!;
  return { footprint: footprintOf(def)!, sprite: sprite(def.image!), x, y, rotation };
}

/** A busy bag: long, L-shaped, square and 1-cell items, turned every way. */
const BAG: [string, number, number, Rotation][] = [
  ['spear', 0, 0, 0],
  ['greatsword', 1, 0, 90],
  ['stone_hammer', 1, 1, 0],
  ['crossbow', 3, 1, 270],
  ['dragon', 6, 1, 0],
  ['friendly_dog', 6, 3, 180],
  ['whip', 0, 4, 90],
];
const items = BAG.map(([id, x, y, r]) => fake(id, x, y, r));
const expected = BAG.map(([id, x, y, r]) => ({ itemId: id, x, y, rotation: r })).sort((a, b) => a.y - b.y || a.x - b.x);
const essentials = (rs: { itemId: string; x: number; y: number; rotation: Rotation }[]) => rs.map(({ itemId, x, y, rotation }) => ({ itemId, x, y, rotation }));

describe('screenshot import: test bag is valid', () => {
  it('has a sprite for every item and gear piece with an image', () => {
    expect(catalog.length).toBeGreaterThan(250);
  });
  it('turns pictures like bag rotation (clockwise)', () => {
    const img = { width: 2, height: 1, data: new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 255]) };
    const r = rotateImage(img, 1);
    expect([r.width, r.height]).toEqual([1, 2]);
    expect([...r.data.slice(0, 4)]).toEqual([255, 0, 0, 255]); // left pixel goes to the top
  });
});

describe('screenshot import: reading items on a known grid', () => {
  it('reads every item, its turn and its place, against the full catalogue', () => {
    const scale = 3;
    const img = scaleNearest(drawBag(8, 6, items), scale);
    noise(img, 5);
    const got = recognizeItems(img, gridAt(0, 0, scale, 8, 6), catalog);
    expect(essentials(got)).toEqual(expected);
    expect(got.every((r) => r.score > 0.9)).toBe(true);
  });

  it('reads greyed-out items (pre-battle gear) in every turn', () => {
    const grey: [string, number, number, Rotation][] = [
      ['celestial_shield', 0, 0, 0],
      ['primal_flame', 2, 0, 90],
      ['spiked_armor', 5, 0, 180],
      ['lance', 0, 3, 270],
    ];
    const img = scaleNearest(drawBag(8, 6, grey.map(([id, x, y, r], i) => ({ ...fake(id, x, y, r), grey: i % 2 ? 0.8 : 1.1 }))), 3);
    noise(img, 5);
    const got = recognizeItems(img, gridAt(0, 0, 3, 8, 6), catalog);
    expect(essentials(got)).toEqual(grey.map(([itemId, x, y, rotation]) => ({ itemId, x, y, rotation })).sort((a, b) => a.y - b.y || a.x - b.x));
  });

  it("reads an item the game draws its own way when turned (potions: the liquid falls down)", () => {
    // Stand-in for the game's turned drawing: the sprite turned, then flipped top to bottom (liquid on the other side).
    const def = data.items.get('large_hp_potion')!;
    const upright = sprite(def.image!);
    const turned = rotateImage(upright, 1);
    const drawn = { width: turned.width, height: turned.height, data: new Uint8ClampedArray(turned.data.length) };
    for (let y = 0; y < turned.height; y++) drawn.data.set(turned.data.subarray((turned.height - 1 - y) * turned.width * 4, (turned.height - y) * turned.width * 4), y * turned.width * 4);
    const img = scaleNearest(drawBag(8, 6, [{ ...fake('large_hp_potion', 2, 2, 90), drawn }]), 3);
    noise(img, 4);
    // catalogFrom takes the drawing from the data's turned_images.
    const withTurned = catalogFrom([{ ...def, turned_images: { 90: 'turned.png' } } as never], (p) => (p === 'turned.png' ? drawn : sprite(p)));
    expect(withTurned[0]!.turned?.[90]).toBe(drawn);
    const others = catalog.filter((c) => c.id !== 'large_hp_potion');
    expect(essentials(recognizeItems(img, gridAt(0, 0, 3, 8, 6), [...others, ...withTurned]))).toEqual([{ itemId: 'large_hp_potion', x: 2, y: 2, rotation: 90 }]);
  });

  it('still reads such an item drawn simply rotated (older sims and other sites have no gravity)', () => {
    const def = data.items.get('large_hp_potion')!;
    const img = scaleNearest(drawBag(8, 6, [fake('large_hp_potion', 2, 2, 270)]), 3);
    noise(img, 4);
    const withTurned = catalogFrom([def], sprite);
    expect(withTurned[0]!.turned?.[270]).toBeDefined(); // the data has the game's drawing too
    const others = catalog.filter((c) => c.id !== 'large_hp_potion');
    expect(essentials(recognizeItems(img, gridAt(0, 0, 3, 8, 6), [...others, ...withTurned]))).toEqual([{ itemId: 'large_hp_potion', x: 2, y: 2, rotation: 270 }]);
  });

  it('reads a little at a time with progress, finding the same as in one go (progress bar)', async () => {
    const img = scaleNearest(drawBag(8, 6, items), 2);
    const seen: number[] = [];
    const got = await recognizeItemsAsync(img, gridAt(0, 0, 2, 8, 6), catalog, {}, (p) => seen.push(p));
    expect(got).toEqual(recognizeItems(img, gridAt(0, 0, 2, 8, 6), catalog));
    expect(seen.at(-1)).toBe(1);
    expect(seen.every((p, i) => p >= 0 && p <= 1 && (i === 0 || p >= seen[i - 1]!))).toBe(true);
  });

  it('leaves an empty bag empty', () => {
    const img = scaleNearest(drawBag(8, 6, []), 2);
    expect(recognizeItems(img, gridAt(0, 0, 2, 8, 6), catalog)).toEqual([]);
  });

  it('replaces the bag (storage stays), centring a narrow bag', () => {
    const before = { placements: [{ id: 'rock#1', item: 'rock', x: 0, y: 0, rotation: 0 as const, supply: false }], storage: [{ id: 'spear#1', item: 'spear', x: 0.1, y: 0.1, rotation: 0 as const }] } as unknown as UiLayout;
    const after = importedBag(before, [{ itemId: 'spear', x: 0, y: 1, rotation: 90 }], 6);
    expect(after.placements).toEqual([{ id: 'spear#2', item: 'spear', x: 1, y: 1, rotation: 90, supply: false }]);
    expect(after.storage).toEqual(before.storage);
  });
});

describe('screenshot import: finding the bag', () => {
  const near = (a: number, b: number, tol: number) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol);

  const cases: { name: string; scale: number; w: number; h: number; x: number; y: number }[] = [
    { name: 'cropped to the bag', scale: 3.3, w: 0, h: 0, x: 0, y: 0 },
    { name: 'PC full screen', scale: 4.37, w: 1920, h: 1080, x: 650, y: 380 },
    { name: 'phone portrait', scale: 7.6, w: 1080, h: 2340, x: 40, y: 1350 },
    { name: 'small window', scale: 1.6, w: 800, h: 600, x: 300, y: 330 },
  ];
  for (const c of cases) {
    it(`finds the grid and reads the items: ${c.name}`, () => {
      const bag = drawBag(8, 6, items);
      const w = c.w || Math.round(bag.width * c.scale) + 20;
      const h = c.h || Math.round(bag.height * c.scale) + 20;
      const x = c.w ? c.x : 10;
      const y = c.w ? c.y : 10;
      const img = screen(bag, c.scale, w, h, x, y);
      const want = gridAt(x, y, c.scale, 8, 6);
      const r = readBag(img, catalog);
      expect(r.grid).not.toBeNull();
      const g = r.grid!;
      expect([g.cols, g.rows]).toEqual([8, 6]);
      near(g.pitch, want.pitch, want.pitch * 0.02);
      near(g.x, want.x, want.pitch * 0.1);
      near(g.y, want.y, want.pitch * 0.1);
      expect(essentials(r.items)).toEqual(expected);
    });
  }

  it('finds a smaller bag and which cells it has', () => {
    const hidden = [{ x: 0, y: 0 }, { x: 5, y: 0 }];
    const bag = drawBag(6, 5, [fake('spear', 1, 1, 90)], hidden);
    const img = screen(bag, 4, 1200, 900, 300, 250);
    const g = findGrid(img)!;
    expect([g.cols, g.rows]).toEqual([6, 5]);
    expect(g.seen[0]).toBe(false);
    expect(g.seen[1]).toBe(true);
  });

  it('uses the box the player drew round the bag', () => {
    const bag = drawBag(8, 6, items);
    const img = screen(bag, 3, 1400, 900, 500, 300);
    const g = findGrid(img, {}, { x: 480, y: 280, w: bag.width * 3 + 40, h: bag.height * 3 + 40 })!;
    expect([g.cols, g.rows]).toEqual([8, 6]);
    near(g.pitch, 48, 1);
  });

  it('finds nothing in a picture with no bag', () => {
    const img = screen(drawBag(1, 1, []), 0.01, 600, 400, 0, 0);
    expect(readBag(img, catalog).grid).toBeNull();
  });
});
