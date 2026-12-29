/** The pets over the bag in the owner's and players' own game screenshots (Discord suggestion, 2026-12-28), checked by eye. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import jpeg from 'jpeg-js';
import { describe, expect, it } from 'vitest';
import { loadGameDataFromDir } from '../../src/engine/loader-node';
import { fewestStars, findBags, petsOnScreen, readPets } from '../../src/engine/screenshot';
import { DATA, readPng } from '../screenshot-helpers';

const { pets: all } = loadGameDataFromDir(DATA).data;
const pictures = [...all.values()].filter((p) => p.icon?.startsWith('02_Pet/')).map((p) => ({ id: p.id, sprite: readPng(join(DATA, 'assets', p.icon!)) }));
const DIR = join(import.meta.dirname, '..', 'fixtures', 'screenshots');

function load(file: string) {
  if (file.endsWith('.png')) return readPng(join(DIR, file));
  const d = jpeg.decode(readFileSync(join(DIR, file)), { useTArray: true });
  return { width: d.width, height: d.height, data: new Uint8ClampedArray(d.data) };
}

describe('pets over the bag', () => {
  const read = (file: string, bag = 0) => {
    const img = load(file);
    return readPets(img, findBags(img)[bag]!, pictures).map((p) => `${p.id} ${p.cost}`);
  };
  it('reads the arena bag', () => expect(read('arena-pets.jpg')).toEqual(['mimic 1', 'venomous_spider 2', 'ice_reaper 1']));
  it('reads both bags of the backpack choice', () => {
    for (const bag of [0, 1]) expect(read('backpack-choice.jpg', bag)).toEqual(['mimic 1', 'jellyfish_princess 2', 'ice_reaper 1']);
  });
  it('reads a battle, greyed pets too, with no gems to go by', () => expect(read('battle-my-bag.jpg')).toEqual(['mimic null', 'seiren null', 'flora null']));
  it('reads the shop, all greyed', () => expect(read('shop.jpg')).toEqual(['mimic 1', 'venomous_spider 2', 'geezer 2']));
  for (const f of ['battle-turned-potions.png', 'pre-battle-gear.png', 'turned-hp-potion-180.jpg', 'exported-bag.png', 'sim-jpeg.jpg', 'old-sim.jpg', 'roguebag.png'])
    it(`finds none where the picture shows none (${f})`, () => expect(read(f)).toEqual([]));
});

describe('the fewest stars a pet can have (owner, 2026-12-28)', () => {
  const pet = (id: string) => all.get(id)!;
  const has = (counts: Record<string, number>) => (id: string) => counts[id] ?? 0;
  it('by its cost', () => {
    // The Ice Reaper costs 2, and 1 from 1★.
    expect(fewestStars(pet('ice_reaper'), 1, has({}))).toBe(1);
    expect(fewestStars(pet('ice_reaper'), 2, has({}))).toBe(0);
    expect(fewestStars(pet('geezer'), 1, has({}))).toBe(5);
    // A cost it can't have says nothing.
    expect(fewestStars(pet('geezer'), 3, has({}))).toBe(0);
  });
  it('by what it put in the bag', () => {
    const spider = pet('venomous_spider');
    expect(fewestStars(spider, 2, has({ venomous_spider_egg_sack: 12 }))).toBe(0);
    expect(fewestStars(spider, 2, has({ venomous_spider_egg_sack: 9, hefty_egg_sack: 1 }))).toBe(1);
    expect(fewestStars(spider, 2, has({ large_venomous_spider: 2 }))).toBe(1);
    expect(fewestStars(spider, null, has({ venomous_spider_egg_sack: 16 }))).toBe(4);
  });
  it('a pet that fills the bag is on when its items are there, and is found by them alone', () => {
    const sacks = Array<string>(12).fill('venomous_spider_egg_sack');
    const seen = [{ id: 'mimic', score: 1, cost: 1 }, { id: 'venomous_spider', score: 1, cost: 2 }];
    expect(petsOnScreen(seen, sacks, all)).toEqual([{ id: 'mimic', stars: 0, active: true }, { id: 'venomous_spider', stars: 0, active: true }]);
    expect(petsOnScreen(seen, ['steak'], all)[1]).toEqual({ id: 'venomous_spider', stars: 0, active: false });
    expect(petsOnScreen([], [...sacks, 'large_venomous_spider'], all)).toEqual([{ id: 'venomous_spider', stars: 1, active: true, kept: 1 }]);
    expect(petsOnScreen([], ['steak'], all)).toEqual([]);
  });
});
